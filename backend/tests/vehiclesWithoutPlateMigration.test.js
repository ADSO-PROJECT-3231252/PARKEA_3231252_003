// #428: the guards and the order of the migration that lets a bicycle have no
// plate and adds the frame serial. Each guard counts the vehicles that would
// stop it before changing anything, and up and down can run again after a
// failure halfway. The real ALTERs and checks run on MySQL in
// tests/integration/vehiclesWithoutPlateMigration.test.js.
const migration = require('../src/migrations/20261203100100-allow-vehicles-without-plate-and-add-frame-serial');

const PLATE_CHECK = 'vehicles_plate_unless_bicycle';
const SERIAL_CHECK = 'vehicles_frame_serial_only_bicycle';
const PLATE_RULE = "(vehicle_type = 'bicycle' AND plate IS NULL) OR (vehicle_type <> 'bicycle' AND plate IS NOT NULL)";
const SERIAL_RULE = "frame_serial IS NULL OR vehicle_type = 'bicycle'";

// A queryInterface that answers as a database in a given state, and writes
// every change it is asked for in `changes`, in order. The columns change
// with the ALTERs, as in MySQL:
// - plateNull: whether vehicles.plate allows NULL
// - serial / serialActive: whether frame_serial / frame_serial_active exist
// - checks: the checks of vehicles that exist
// - count: the COUNT(*) of the guards, by a text of their SQL
function fakeDatabase({ plateNull = false, serial = false, serialActive = false, checks = [], count = {} } = {}) {
    const changes = [];
    const state = { plateNull, serial, serialActive };
    const answer = (total) => [[{ total }]];
    return {
        changes,
        describeTable: jest.fn(async () => ({
            id: {},
            plate: { allowNull: state.plateNull },
            ...(state.serial ? { frame_serial: { allowNull: true } } : {}),
            ...(state.serialActive ? { frame_serial_active: { allowNull: true } } : {}),
        })),
        sequelize: {
            query: jest.fn(async (sql) => {
                if (sql.includes("CONSTRAINT_TYPE = 'CHECK'")) return [checks.map((name) => ({ name }))];
                if (sql.trim().startsWith('SELECT COUNT')) {
                    const key = Object.keys(count).find((text) => sql.includes(text));
                    return answer(key ? count[key] : 0);
                }
                const change = sql.replace(/\s+/g, ' ').trim();
                if (change.includes('MODIFY plate VARCHAR(20) NULL')) state.plateNull = true;
                if (change.includes('ADD COLUMN frame_serial VARCHAR(30)')) state.serial = true;
                if (change.includes('ADD COLUMN frame_serial_active')) state.serialActive = true;
                changes.push(change);
                return [[]];
            }),
        },
    };
}

const ALL_DONE = { plateNull: true, serial: true, serialActive: true, checks: [PLATE_CHECK, SERIAL_CHECK] };
const MAKE_PLATE_NULL = 'ALTER TABLE vehicles MODIFY plate VARCHAR(20) NULL';
const ADD_SERIAL = 'ALTER TABLE vehicles ADD COLUMN frame_serial VARCHAR(30) NULL AFTER plate';
const ADD_SERIAL_ACTIVE = 'ALTER TABLE vehicles ADD COLUMN frame_serial_active VARCHAR(30) '
    + 'GENERATED ALWAYS AS (IF(deleted_at IS NULL, frame_serial, NULL)) STORED AFTER plate_active, '
    + 'ADD UNIQUE KEY vehicles_frame_serial_active_unique (frame_serial_active)';
const ADD_PLATE_CHECK = `ALTER TABLE vehicles ADD CONSTRAINT ${PLATE_CHECK} CHECK (${PLATE_RULE})`;
const ADD_SERIAL_CHECK = `ALTER TABLE vehicles ADD CONSTRAINT ${SERIAL_CHECK} CHECK (${SERIAL_RULE})`;
const guardsOf = (db) => db.sequelize.query.mock.calls.map(([sql]) => sql.trim()).filter((sql) => sql.startsWith('SELECT COUNT'));

describe('Vehicles without a plate and the frame serial (#428)', () => {
    test('lets the plate be NULL, adds the serial with its unique active copy, and the two checks', async () => {
        // Arrange
        const db = fakeDatabase();

        // Act
        await migration.up(db);

        // Assert
        expect(db.changes).toEqual([MAKE_PLATE_NULL, ADD_SERIAL, ADD_SERIAL_ACTIVE, ADD_PLATE_CHECK, ADD_SERIAL_CHECK]);
    });

    test('before any change it counts the vehicles that break the check of the plate', async () => {
        // Arrange
        const db = fakeDatabase();

        // Act
        await migration.up(db);

        // Assert: the serial does not exist yet, so only the plate is counted
        expect(guardsOf(db)).toEqual([`SELECT COUNT(*) AS total FROM vehicles WHERE NOT (${PLATE_RULE})`]);
    });

    test('stops before any change when a bicycle written by hand has a plate, and says why', async () => {
        // Arrange: a single vehicle, the smallest number that must stop it
        const db = fakeDatabase({ count: { [`NOT (${PLATE_RULE})`]: 1 } });

        // Act + Assert
        await expect(migration.up(db)).rejects.toThrow(`Fix these vehicles before this migration, nothing was changed: ${PLATE_CHECK} (${PLATE_RULE}): 1 vehicle(s)`);
        expect(db.changes).toEqual([]);
    });

    test('after a failure halfway it also counts the serials that break their check, and stops before any change', async () => {
        // Arrange: the plate and the serial were done, and a car got a serial by hand
        const db = fakeDatabase({ plateNull: true, serial: true, count: { [`NOT (${SERIAL_RULE})`]: 1 } });

        // Act + Assert
        await expect(migration.up(db)).rejects.toThrow(`${SERIAL_CHECK} (${SERIAL_RULE}): 1 vehicle(s)`);
        expect(db.changes).toEqual([]);
    });

    test('after a failure halfway, up does only what is missing', async () => {
        // Arrange: everything but the active copy of the serial and the second check
        const db = fakeDatabase({ plateNull: true, serial: true, checks: [PLATE_CHECK] });

        // Act
        await migration.up(db);

        // Assert
        expect(db.changes).toEqual([ADD_SERIAL_ACTIVE, ADD_SERIAL_CHECK]);
    });

    test('does nothing when it is already done', async () => {
        // Arrange
        const db = fakeDatabase(ALL_DONE);

        // Act
        await migration.up(db);

        // Assert
        expect(db.changes).toEqual([]);
        expect(guardsOf(db)).toEqual([]);
    });

    test('down removes the checks, the serial and its active copy, and makes the plate required again', async () => {
        // Arrange
        const db = fakeDatabase(ALL_DONE);

        // Act
        await migration.down(db);

        // Assert
        expect(db.changes).toEqual([
            `ALTER TABLE vehicles DROP CHECK ${PLATE_CHECK}`,
            `ALTER TABLE vehicles DROP CHECK ${SERIAL_CHECK}`,
            'ALTER TABLE vehicles DROP INDEX vehicles_frame_serial_active_unique, DROP COLUMN frame_serial_active',
            'ALTER TABLE vehicles DROP COLUMN frame_serial',
            'ALTER TABLE vehicles MODIFY plate VARCHAR(20) NOT NULL',
        ]);
    });

    test('down counts every vehicle without a plate or with a serial, the deleted ones too', async () => {
        // Arrange
        const db = fakeDatabase(ALL_DONE);

        // Act
        await migration.down(db);

        // Assert
        expect(guardsOf(db)).toEqual(['SELECT COUNT(*) AS total FROM vehicles WHERE plate IS NULL OR frame_serial IS NOT NULL']);
    });

    test('down refuses while a vehicle has no plate or has a serial, and changes nothing', async () => {
        // Arrange: a single bicycle, the smallest number that must stop it
        const db = fakeDatabase({ ...ALL_DONE, count: { 'plate IS NULL': 1 } });

        // Act + Assert
        await expect(migration.down(db)).rejects.toThrow('1 vehicle(s) have no plate or have a frame serial: remove them before undoing this migration, nothing was changed');
        expect(db.changes).toEqual([]);
    });

    test('after a failure halfway, down does only what is still there', async () => {
        // Arrange: the checks and the serial were removed
        const db = fakeDatabase({ plateNull: true });

        // Act
        await migration.down(db);

        // Assert
        expect(guardsOf(db)).toEqual(['SELECT COUNT(*) AS total FROM vehicles WHERE plate IS NULL']);
        expect(db.changes).toEqual(['ALTER TABLE vehicles MODIFY plate VARCHAR(20) NOT NULL']);
    });
});
