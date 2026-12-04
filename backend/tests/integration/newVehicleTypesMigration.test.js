// #428: the migration that adds bicycle and tricycle to the vehicle types, on
// a database of its own with data, as on the published site: it is migrated
// up to the last migration before it, it gets zones, spots, vehicles (one of
// them deleted) and a reservation, and then the migration is done, undone and
// done again. A database of its own, because undoing it needs a database with
// no bicycles and no tricycles, and the other tests may add them.
const { Sequelize } = require('sequelize');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');

// The last migration before #428 (the terms of #376)
const BEFORE_428 = '20261202100000-add-terms-acceptance-to-users.js';
// This one. Later migrations have tests of their own, so these tests migrate
// only up to it, and "undo one" is always this one.
const THIS = '20261203100000-add-bicycle-and-tricycle-vehicle-types.js';
const UNDO_ONE = 'db:migrate:undo';

const OLD_ENUM = "enum('car','motorcycle','truck')";
const NEW_ENUM = "enum('car','motorcycle','bicycle','tricycle','truck')";
const TYPE_FK = 'CONSTRAINT `parking_spots_zone_vehicle_type_fk` FOREIGN KEY (`zone_id`, `vehicle_type`) REFERENCES `zone_vehicle_types` (`zone_id`, `vehicle_type`) ON DELETE CASCADE ON UPDATE RESTRICT';
// MySQL: a row whose (zone, type) is not a type of its zone
const FOREIGN_KEY_FAILS = 1452;

// The address of the test database, with another name that also ends in _test
function ownDatabaseUrl() {
    const url = new URL(testDatabaseUrl());
    url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_new_types_test`;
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

const tableOf = async (name) => (await schema()).find((table) => table.startsWith(`CREATE TABLE \`${name}\``));

// The data of the tables that the migration touches
const data = async () => ({
    vehicles: await rows('SELECT * FROM vehicles ORDER BY id'),
    types: await rows('SELECT * FROM zone_vehicle_types ORDER BY id'),
    spots: await rows('SELECT * FROM parking_spots ORDER BY id'),
    reservations: await rows('SELECT * FROM reservations ORDER BY id'),
});

const ZONE_A = '10000000-0000-4000-8000-00000000000a';
const ZONE_B = '10000000-0000-4000-8000-00000000000b';
const USER = '30000000-0000-4000-8000-000000000001';
let before;
let after;

beforeAll(async () => {
    for (const command of ['db:drop', 'db:create']) sequelizeCli(command, URL_);
    sequelizeCli('db:migrate', URL_, ['--to', BEFORE_428]);
    db = new Sequelize(URL_, { logging: false });

    // Laura has a car, a truck and a deleted truck. Zona A takes cars and
    // trucks, Zona B only cars, and the truck has a reservation in Zona A.
    await run("INSERT INTO roles (id, name) VALUES ('20000000-0000-4000-8000-000000000001', 'user')");
    await run(`INSERT INTO users (id, full_name, email, password, role_id, created_at, document_type)
        VALUES (:user, 'Laura Gómez', 'laura@correo.test', 'not-used', '20000000-0000-4000-8000-000000000001', UTC_TIMESTAMP(), 'CC')`, { user: USER });
    await run(`INSERT INTO vehicles (id, plate, vehicle_type, brand, model, color, user_id, created_at, deleted_at) VALUES
        ('40000000-0000-4000-8000-000000000001', 'ABC123', 'car', 'Mazda', '3', 'Rojo', :user, UTC_TIMESTAMP(), NULL),
        ('40000000-0000-4000-8000-000000000002', 'TRK456', 'truck', 'Hino', '300', 'Blanco', :user, UTC_TIMESTAMP(), NULL),
        ('40000000-0000-4000-8000-000000000003', 'OLD789', 'truck', 'Chevrolet', 'NPR', 'Azul', :user, UTC_TIMESTAMP(), UTC_TIMESTAMP())`, { user: USER });
    await run(`INSERT INTO zones (id, name, address, latitude, longitude)
        VALUES (:a, 'Zona A', 'Calle 1', 4.8133, -75.6961), (:b, 'Zona B', 'Calle 2', 4.8375, -75.6689)`, { a: ZONE_A, b: ZONE_B });
    await run(`INSERT INTO zone_vehicle_types (id, zone_id, vehicle_type, total_slots, hourly_rate) VALUES
        ('70000000-0000-4000-8000-0000000000a1', :a, 'car', 2, 2500.00),
        ('70000000-0000-4000-8000-0000000000a2', :a, 'truck', 1, 5000.00),
        ('70000000-0000-4000-8000-0000000000b1', :b, 'car', 1, 1800.00)`, { a: ZONE_A, b: ZONE_B });
    await run(`INSERT INTO parking_spots (id, zone_id, vehicle_type, spot_number, status) VALUES
        ('50000000-0000-4000-8000-0000000000a1', :a, 'car', 1, 'Available'),
        ('50000000-0000-4000-8000-0000000000a2', :a, 'car', 2, 'Disabled'),
        ('50000000-0000-4000-8000-0000000000a3', :a, 'truck', 1, 'Available'),
        ('50000000-0000-4000-8000-0000000000b1', :b, 'car', 1, 'Available')`, { a: ZONE_A, b: ZONE_B });
    await run(`INSERT INTO reservations (id, user_id, zone_id, vehicle_id, start_time, end_time, spot_number, status, parking_spot_id, open_ended, applied_hourly_rate)
        VALUES ('60000000-0000-4000-8000-000000000001', :user, :a, '40000000-0000-4000-8000-000000000002',
            UTC_TIMESTAMP() + INTERVAL 1 HOUR, UTC_TIMESTAMP() + INTERVAL 3 HOUR, 1, 'Active', '50000000-0000-4000-8000-0000000000a3', 0, 5000.00)`, { user: USER, a: ZONE_A });

    before = { schema: await schema(), data: await data() };
}, 120000);

afterAll(async () => {
    await db?.close();
    sequelizeCli('db:drop', URL_);
});

describe('The migration of bicycles and motocarros on a database with data (#428)', () => {
    test('the three columns get the five types in their order, every row keeps its type, and the foreign key of the spots is as it was', async () => {
        // Act
        sequelizeCli('db:migrate', URL_, ['--to', THIS]);
        after = { schema: await schema() };

        // Assert
        expect(await tableOf('vehicles')).toContain(`\`vehicle_type\` ${NEW_ENUM} NOT NULL DEFAULT 'car',`);
        expect(await tableOf('zone_vehicle_types')).toContain(`\`vehicle_type\` ${NEW_ENUM} NOT NULL,`);
        expect(await tableOf('parking_spots')).toContain(`\`vehicle_type\` ${NEW_ENUM} NOT NULL,`);
        expect(await tableOf('parking_spots')).toContain(TYPE_FK);
        expect(await data()).toEqual(before.data);
        // Only the three columns changed
        const changed = after.schema.map((table, index) => table.replaceAll(NEW_ENUM, OLD_ENUM) === before.schema[index]);
        expect(changed.every(Boolean)).toBe(true);
    }, 120000);

    test('a zone can take bicycles and motocarros, and the foreign key still refuses a spot of a type its zone does not have', async () => {
        // Act
        const bicycleType = await errnoOf("INSERT INTO zone_vehicle_types (id, zone_id, vehicle_type, total_slots, hourly_rate) VALUES ('70000000-0000-4000-8000-0000000000a3', :a, 'bicycle', 10, 500.00)", { a: ZONE_A });
        const bicycleSpot = await errnoOf("INSERT INTO parking_spots (id, zone_id, vehicle_type, spot_number, status) VALUES ('50000000-0000-4000-8000-0000000000a4', :a, 'bicycle', 1, 'Available')", { a: ZONE_A });
        const tricycleSpotWithoutType = await errnoOf("INSERT INTO parking_spots (id, zone_id, vehicle_type, spot_number, status) VALUES ('50000000-0000-4000-8000-0000000000b2', :b, 'tricycle', 1, 'Available')", { b: ZONE_B });
        const tricycle = await errnoOf("INSERT INTO vehicles (id, plate, vehicle_type, brand, model, color, user_id, created_at) VALUES ('40000000-0000-4000-8000-000000000004', '123ABC', 'tricycle', 'Bajaj', 'RE', 'Verde', :user, UTC_TIMESTAMP())", { user: USER });

        // Assert
        expect(bicycleType).toBeNull();
        expect(bicycleSpot).toBeNull();
        expect(tricycleSpotWithoutType).toBe(FOREIGN_KEY_FAILS);
        expect(tricycle).toBeNull();
    });

    test('undoing it refuses while a bicycle or a motocarro is used, says where, and changes nothing', async () => {
        // Arrange
        const schemaBefore = await schema();

        // Act + Assert
        expect(() => sequelizeCli(UNDO_ONE, URL_)).toThrow('bicycle or tricycle is in use: 1 row(s) of vehicles; 1 row(s) of zone_vehicle_types; 1 row(s) of parking_spots. Remove them before undoing this migration, nothing was changed');
        expect(await schema()).toEqual(schemaBefore);
    }, 120000);

    test('a deleted motocarro also stops it, because its type would be lost', async () => {
        // Arrange: only the deleted motocarro is left
        await run("DELETE FROM zone_vehicle_types WHERE vehicle_type = 'bicycle'");
        await run("UPDATE vehicles SET deleted_at = UTC_TIMESTAMP() WHERE vehicle_type = 'tricycle'");
        const schemaBefore = await schema();

        // Act + Assert
        expect(() => sequelizeCli(UNDO_ONE, URL_)).toThrow('bicycle or tricycle is in use: 1 row(s) of vehicles.');
        expect(await schema()).toEqual(schemaBefore);
        // The spot of the bicycles went with its type (ON DELETE CASCADE)
        expect(await rows("SELECT id FROM parking_spots WHERE vehicle_type = 'bicycle'")).toEqual([]);
    }, 120000);

    test('without them, undoing it leaves the schema and the data exactly as before', async () => {
        // Arrange
        await run("DELETE FROM vehicles WHERE vehicle_type = 'tricycle'");

        // Act
        sequelizeCli(UNDO_ONE, URL_);

        // Assert
        expect(await schema()).toEqual(before.schema);
        expect(await data()).toEqual(before.data);
    }, 120000);

    test('doing it again gives the same schema', async () => {
        // Act
        sequelizeCli('db:migrate', URL_, ['--to', THIS]);

        // Assert
        expect(await schema()).toEqual(after.schema);
        expect(await data()).toEqual(before.data);
    }, 120000);

    test('after a failure halfway it changes what is missing and puts the foreign key back', async () => {
        // Arrange: undone, and then stopped after the foreign key went away
        // and only vehicles got the new types
        sequelizeCli(UNDO_ONE, URL_);
        await run('ALTER TABLE parking_spots DROP FOREIGN KEY parking_spots_zone_vehicle_type_fk');
        await run(`ALTER TABLE vehicles MODIFY vehicle_type ${NEW_ENUM.replace('enum', 'ENUM')} NOT NULL DEFAULT 'car'`);

        // Act
        sequelizeCli('db:migrate', URL_, ['--to', THIS]);

        // Assert
        expect(await schema()).toEqual(after.schema);
        expect(await data()).toEqual(before.data);
    }, 120000);
});
