// #428: the migration that lets a bicycle have no plate and adds the frame
// serial, on a database of its own with vehicles, one of them deleted: it is
// migrated up to the last migration before it, and then the migration is
// done, undone and done again. A database of its own, because undoing it
// needs a database with no bicycles, and the other tests may add them.
const { Sequelize } = require('sequelize');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');

// The last migration before this one
const BEFORE = '20261203100000-add-bicycle-and-tricycle-vehicle-types.js';
// This one. Later migrations have tests of their own, so these tests migrate
// only up to it, and "undo one" is always this one.
const THIS = '20261203100100-allow-vehicles-without-plate-and-add-frame-serial.js';
const UNDO_ONE = 'db:migrate:undo';
// MySQL: a check is broken / a unique value is repeated
const CHECK_VIOLATED = 3819;
const DUPLICATE_ENTRY = 1062;

// The address of the test database, with another name that also ends in _test
function ownDatabaseUrl() {
    const url = new URL(testDatabaseUrl());
    url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_no_plate_test`;
    return url.toString();
}

const URL_ = ownDatabaseUrl();
let db;
const run = (sql, replacements) => db.query(sql, { replacements });
const rows = async (sql) => (await run(sql))[0];

// The errno of MySQL when the statement fails, or null when it works
async function errnoOf(sql, replacements) {
    try {
        await run(sql, replacements);
        return null;
    } catch (error) {
        return error.parent?.errno ?? error.original?.errno ?? error.message;
    }
}

// Every table, as MySQL writes it, without the auto-increment counters
async function schema() {
    const tables = await rows("SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> 'SequelizeMeta' ORDER BY TABLE_NAME");
    const out = [];
    for (const { name } of tables) {
        const [[created]] = await run(`SHOW CREATE TABLE \`${name}\``);
        out.push(created['Create Table'].replace(/ AUTO_INCREMENT=\d+/, ''));
    }
    return out;
}

const vehiclesTable = async () => (await schema()).find((table) => table.startsWith('CREATE TABLE `vehicles`'));
const vehicles = () => rows('SELECT id, plate, vehicle_type, brand, model, color, user_id, deleted_at FROM vehicles ORDER BY id');

const USER = '30000000-0000-4000-8000-000000000001';
let nextId = 10;
// Writes a vehicle by SQL and gives the errno of MySQL, or null
function addVehicle({ plate = null, type = 'bicycle', serial, deleted = false } = {}) {
    nextId += 1;
    const id = `40000000-0000-4000-8000-0000000000${nextId}`;
    const columns = serial === undefined ? '' : ', frame_serial';
    const values = serial === undefined ? '' : ', :serial';
    return errnoOf(`INSERT INTO vehicles (id, plate, vehicle_type, brand, model, color, user_id, created_at, deleted_at${columns})
        VALUES (:id, :plate, :type, 'GW', 'Zeus', 'Negro', :user, UTC_TIMESTAMP(), ${deleted ? 'UTC_TIMESTAMP()' : 'NULL'}${values})`, { id, plate, type, user: USER, serial });
}

let before;
let after;

beforeAll(async () => {
    for (const command of ['db:drop', 'db:create']) sequelizeCli(command, URL_);
    sequelizeCli('db:migrate', URL_, ['--to', BEFORE]);
    db = new Sequelize(URL_, { logging: false });

    // Laura has a car, a motocarro and a deleted truck
    await run("INSERT INTO roles (id, name) VALUES ('20000000-0000-4000-8000-000000000001', 'user')");
    await run(`INSERT INTO users (id, full_name, email, password, role_id, created_at, document_type)
        VALUES (:user, 'Laura Gómez', 'laura@correo.test', 'not-used', '20000000-0000-4000-8000-000000000001', UTC_TIMESTAMP(), 'CC')`, { user: USER });
    await run(`INSERT INTO vehicles (id, plate, vehicle_type, brand, model, color, user_id, created_at, deleted_at) VALUES
        ('40000000-0000-4000-8000-000000000001', 'ABC123', 'car', 'Mazda', '3', 'Rojo', :user, UTC_TIMESTAMP(), NULL),
        ('40000000-0000-4000-8000-000000000002', '123ABC', 'tricycle', 'Bajaj', 'RE', 'Verde', :user, UTC_TIMESTAMP(), NULL),
        ('40000000-0000-4000-8000-000000000003', 'OLD789', 'truck', 'Chevrolet', 'NPR', 'Azul', :user, UTC_TIMESTAMP(), UTC_TIMESTAMP())`, { user: USER });

    before = { schema: await schema(), vehicles: await vehicles() };
}, 120000);

afterAll(async () => {
    await db?.close();
    sequelizeCli('db:drop', URL_);
});

describe('Vehicles without a plate and the frame serial on MySQL (#428)', () => {
    test('the plate can be NULL, the serial is there with its unique active copy and the two checks, and the vehicles are as they were', async () => {
        // Act
        sequelizeCli('db:migrate', URL_, ['--to', THIS]);
        after = { schema: await schema() };

        // Assert
        const table = await vehiclesTable();
        expect(table).toContain('`plate` varchar(20) DEFAULT NULL,\n  `frame_serial` varchar(30) DEFAULT NULL,');
        expect(table).toContain('`frame_serial_active` varchar(30) GENERATED ALWAYS AS (if((`deleted_at` is null),`frame_serial`,NULL)) STORED');
        expect(table).toContain('UNIQUE KEY `vehicles_frame_serial_active_unique` (`frame_serial_active`)');
        expect(table).toContain('CONSTRAINT `vehicles_plate_unless_bicycle` CHECK');
        expect(table).toContain('CONSTRAINT `vehicles_frame_serial_only_bicycle` CHECK');
        expect(await vehicles()).toEqual(before.vehicles);
        expect(await rows('SELECT frame_serial FROM vehicles')).toEqual(before.vehicles.map(() => ({ frame_serial: null })));
    }, 120000);

    test('a bicycle has no plate, and every other type must have one', async () => {
        // Act
        const results = {
            bicycleWithoutPlate: await addVehicle(),
            secondBicycleWithoutPlate: await addVehicle(),
            bicycleWithPlate: await addVehicle({ plate: 'BIC123' }),
            carWithoutPlate: await addVehicle({ type: 'car' }),
            tricycleWithoutPlate: await addVehicle({ type: 'tricycle' }),
        };

        // Assert: two bicycles without a plate do not repeat a plate
        expect(results).toEqual({
            bicycleWithoutPlate: null,
            secondBicycleWithoutPlate: null,
            bicycleWithPlate: CHECK_VIOLATED,
            carWithoutPlate: CHECK_VIOLATED,
            tricycleWithoutPlate: CHECK_VIOLATED,
        });
    });

    test('only a bicycle has a frame serial, and it cannot be repeated among the vehicles that are not deleted', async () => {
        // Act
        const withSerial = await addVehicle({ serial: 'WTU123-X' });
        const carWithSerial = await addVehicle({ plate: 'CAR456', type: 'car', serial: 'CAR-1' });
        const repeated = await addVehicle({ serial: 'WTU123-X' });

        // Assert
        expect(withSerial).toBeNull();
        expect(carWithSerial).toBe(CHECK_VIOLATED);
        expect(repeated).toBe(DUPLICATE_ENTRY);
    });

    test('the serial of a deleted bicycle can be used again, as the plate', async () => {
        // Arrange
        await run("UPDATE vehicles SET deleted_at = UTC_TIMESTAMP() WHERE frame_serial = 'WTU123-X'");

        // Act + Assert
        expect(await addVehicle({ serial: 'WTU123-X' })).toBeNull();
        expect(await addVehicle({ serial: 'WTU123-X', deleted: true })).toBeNull();
    });

    test('undoing it refuses while a vehicle has no plate or has a serial, the deleted ones too, and changes nothing', async () => {
        // Arrange: only the deleted bicycles are left
        await run("UPDATE vehicles SET deleted_at = UTC_TIMESTAMP() WHERE vehicle_type = 'bicycle'");
        const schemaBefore = await schema();

        // Act + Assert
        expect(() => sequelizeCli(UNDO_ONE, URL_)).toThrow('5 vehicle(s) have no plate or have a frame serial: remove them before undoing this migration, nothing was changed');
        expect(await schema()).toEqual(schemaBefore);
    }, 120000);

    test('without them, undoing it leaves the schema and the vehicles exactly as before', async () => {
        // Arrange
        await run("DELETE FROM vehicles WHERE vehicle_type = 'bicycle'");

        // Act
        sequelizeCli(UNDO_ONE, URL_);

        // Assert
        expect(await schema()).toEqual(before.schema);
        expect(await vehicles()).toEqual(before.vehicles);
    }, 120000);

    test('doing it again gives the same schema', async () => {
        // Act
        sequelizeCli('db:migrate', URL_, ['--to', THIS]);

        // Assert
        expect(await schema()).toEqual(after.schema);
        expect(await vehicles()).toEqual(before.vehicles);
    }, 120000);

    test('after a failure halfway it does what is missing', async () => {
        // Arrange: undone, and then stopped after the plate and the serial
        sequelizeCli(UNDO_ONE, URL_);
        await run('ALTER TABLE vehicles MODIFY plate VARCHAR(20) NULL');
        await run('ALTER TABLE vehicles ADD COLUMN frame_serial VARCHAR(30) NULL AFTER plate');

        // Act
        sequelizeCli('db:migrate', URL_, ['--to', THIS]);

        // Assert
        expect(await schema()).toEqual(after.schema);
        expect(await vehicles()).toEqual(before.vehicles);
    }, 120000);
});
