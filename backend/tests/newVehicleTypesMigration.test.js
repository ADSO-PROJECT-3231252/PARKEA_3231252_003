// #428: the guards and the order of the migration that adds bicycle and
// tricycle to the three columns of the vehicle type. MySQL does not change a
// column that is in a foreign key, so the foreign key of a spot to the type
// of its zone goes first and comes back last. Up and down can run again after
// a failure halfway. The real ALTERs run on MySQL in
// tests/integration/newVehicleTypesMigration.test.js.
const migration = require('../src/migrations/20261203100000-add-bicycle-and-tricycle-vehicle-types');

const BEFORE = "enum('car','motorcycle','truck')";
const AFTER = "enum('car','motorcycle','bicycle','tricycle','truck')";
const TABLES = ['vehicles', 'zone_vehicle_types', 'parking_spots'];
const TYPE_FK = 'parking_spots_zone_vehicle_type_fk';

// A queryInterface that answers as a database in a given state, and writes
// every change it is asked for in `changes`, in order:
// - types: the column type of vehicle_type in each table
// - foreignKey: whether the foreign key of the spots exists; it goes away and
//   comes back with the ALTERs, as in MySQL
// - count: the COUNT(*) of the guards, by a text of their SQL
function fakeDatabase({ types = {}, foreignKey = true, count = {} } = {}) {
    const changes = [];
    const state = { foreignKey };
    const answer = (total) => [[{ total }]];
    return {
        changes,
        sequelize: {
            query: jest.fn(async (sql) => {
                if (sql.includes('information_schema.COLUMNS')) {
                    return [TABLES.map((name) => ({ name, type: types[name] ?? BEFORE }))];
                }
                if (sql.includes("CONSTRAINT_TYPE = 'FOREIGN KEY'")) return answer(state.foreignKey ? 1 : 0);
                if (sql.trim().startsWith('SELECT COUNT')) {
                    const key = Object.keys(count).find((text) => sql.includes(text));
                    return answer(key ? count[key] : 0);
                }
                const change = sql.replace(/\s+/g, ' ').trim();
                if (change.includes(`DROP FOREIGN KEY ${TYPE_FK}`)) state.foreignKey = false;
                if (change.includes(`ADD CONSTRAINT ${TYPE_FK}`)) state.foreignKey = true;
                changes.push(change);
                return [[]];
            }),
        },
    };
}

const allTypes = (type) => Object.fromEntries(TABLES.map((table) => [table, type]));
const ADD_FOREIGN_KEY = `ALTER TABLE parking_spots ADD CONSTRAINT ${TYPE_FK} `
    + 'FOREIGN KEY (zone_id, vehicle_type) REFERENCES zone_vehicle_types (zone_id, vehicle_type) '
    + 'ON DELETE CASCADE ON UPDATE RESTRICT';
const DROP_FOREIGN_KEY = `ALTER TABLE parking_spots DROP FOREIGN KEY ${TYPE_FK}`;

describe('Adding bicycle and tricycle to the vehicle types (#428)', () => {
    test('removes the foreign key, gives the three columns the five types in their order, and puts it back as it was', async () => {
        // Arrange
        const db = fakeDatabase();

        // Act
        await migration.up(db);

        // Assert
        expect(db.changes).toEqual([
            DROP_FOREIGN_KEY,
            "ALTER TABLE vehicles MODIFY vehicle_type ENUM('car','motorcycle','bicycle','tricycle','truck') NOT NULL DEFAULT 'car'",
            "ALTER TABLE zone_vehicle_types MODIFY vehicle_type ENUM('car','motorcycle','bicycle','tricycle','truck') NOT NULL",
            "ALTER TABLE parking_spots MODIFY vehicle_type ENUM('car','motorcycle','bicycle','tricycle','truck') NOT NULL",
            ADD_FOREIGN_KEY,
        ]);
    });

    test('does nothing when it is already done', async () => {
        // Arrange
        const db = fakeDatabase({ types: allTypes(AFTER) });

        // Act
        await migration.up(db);

        // Assert
        expect(db.changes).toEqual([]);
    });

    test('after a failure halfway, up changes only the columns that are missing and puts the foreign key back', async () => {
        // Arrange: the foreign key went away and vehicles got the new types
        const db = fakeDatabase({ types: { vehicles: AFTER }, foreignKey: false });

        // Act
        await migration.up(db);

        // Assert
        expect(db.changes).toEqual([
            "ALTER TABLE zone_vehicle_types MODIFY vehicle_type ENUM('car','motorcycle','bicycle','tricycle','truck') NOT NULL",
            "ALTER TABLE parking_spots MODIFY vehicle_type ENUM('car','motorcycle','bicycle','tricycle','truck') NOT NULL",
            ADD_FOREIGN_KEY,
        ]);
    });

    test('with the columns done and the foreign key missing, it only puts the foreign key back', async () => {
        // Arrange
        const db = fakeDatabase({ types: allTypes(AFTER), foreignKey: false });

        // Act
        await migration.up(db);

        // Assert
        expect(db.changes).toEqual([ADD_FOREIGN_KEY]);
    });

    test('does not put the foreign key back while a spot has a type that its zone does not have, and says why', async () => {
        // Arrange: a single spot, the smallest number that must stop it
        const db = fakeDatabase({ types: allTypes(AFTER), foreignKey: false, count: { 'FROM parking_spots AS s': 1 } });

        // Act + Assert
        await expect(migration.up(db)).rejects.toThrow('1 spot(s) have a vehicle type that their zone does not have in zone_vehicle_types: fix them and run this migration again');
        expect(db.changes).toEqual([]);
    });

    test('the guard of the foreign key looks for the type of the zone of each spot', async () => {
        // Arrange
        const db = fakeDatabase();

        // Act
        await migration.up(db);

        // Assert
        const guard = db.sequelize.query.mock.calls.map(([sql]) => sql.replace(/\s+/g, ' ').trim()).find((sql) => sql.includes('FROM parking_spots AS s'));
        expect(guard).toBe('SELECT COUNT(*) AS total FROM parking_spots AS s WHERE NOT EXISTS ( '
            + 'SELECT 1 FROM zone_vehicle_types AS t WHERE t.zone_id = s.zone_id AND t.vehicle_type = s.vehicle_type )');
    });

    test('down gives the three columns their three types back, with the foreign key as it was', async () => {
        // Arrange
        const db = fakeDatabase({ types: allTypes(AFTER) });

        // Act
        await migration.down(db);

        // Assert
        expect(db.changes).toEqual([
            DROP_FOREIGN_KEY,
            "ALTER TABLE vehicles MODIFY vehicle_type ENUM('car','motorcycle','truck') NOT NULL DEFAULT 'car'",
            "ALTER TABLE zone_vehicle_types MODIFY vehicle_type ENUM('car','motorcycle','truck') NOT NULL",
            "ALTER TABLE parking_spots MODIFY vehicle_type ENUM('car','motorcycle','truck') NOT NULL",
            ADD_FOREIGN_KEY,
        ]);
    });

    test.each(TABLES)('down refuses while a row of %s is a bicycle or a tricycle, and changes nothing', async (table) => {
        // Arrange: a single row, the smallest number that must stop it
        const db = fakeDatabase({ types: allTypes(AFTER), count: { [`FROM ${table} WHERE`]: 1 } });

        // Act + Assert
        await expect(migration.down(db)).rejects.toThrow(`bicycle or tricycle is in use: 1 row(s) of ${table}. Remove them before undoing this migration, nothing was changed`);
        expect(db.changes).toEqual([]);
    });

    test('down says every table that uses them', async () => {
        // Arrange
        const db = fakeDatabase({ types: allTypes(AFTER), count: { 'FROM vehicles WHERE': 2, 'FROM parking_spots WHERE': 3 } });

        // Act + Assert
        await expect(migration.down(db)).rejects.toThrow('bicycle or tricycle is in use: 2 row(s) of vehicles; 3 row(s) of parking_spots.');
        expect(db.changes).toEqual([]);
    });

    test('the guard of down counts the bicycles and the tricycles of each table, the deleted vehicles too', async () => {
        // Arrange
        const db = fakeDatabase({ types: allTypes(AFTER) });

        // Act
        await migration.down(db);

        // Assert
        const guards = db.sequelize.query.mock.calls.map(([sql]) => sql.trim()).filter((sql) => sql.includes("IN ('bicycle','tricycle')"));
        expect(guards).toEqual(TABLES.map((table) => `SELECT COUNT(*) AS total FROM ${table} WHERE vehicle_type IN ('bicycle','tricycle')`));
    });
});
