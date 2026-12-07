// #429: the migration that writes the saved brands as the lists write them,
// on a database of its own: it is migrated up to the last migration before
// it, gets vehicles with brands written in many ways, and then the migration
// is done, done again, undone and done again.
const { Sequelize } = require('sequelize');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');

// The last migration before this one
const BEFORE = '20261203100100-allow-vehicles-without-plate-and-add-frame-serial.js';
// This one. Later migrations have tests of their own, so these tests migrate
// only up to it, and "undo one" is always this one.
const THIS = '20261205100000-write-vehicle-brands-as-the-list.js';

// The address of the test database, with another name that also ends in _test
function ownDatabaseUrl() {
    const url = new URL(testDatabaseUrl());
    url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_brands_test`;
    return url.toString();
}

const URL_ = ownDatabaseUrl();
let db;
const run = (sql, replacements) => db.query(sql, { replacements });
const brands = async () => (await run('SELECT id, brand FROM vehicles ORDER BY id'))[0].map(({ brand }) => brand);
const otherColumns = async () => (await run('SELECT id, plate, vehicle_type, model, color, user_id, deleted_at FROM vehicles ORDER BY id'))[0];

const USER = '30000000-0000-4000-8000-000000000001';

// Each vehicle: its type, the brand as it was saved, and the brand after the
// migration. The plates follow the format of each type.
const VEHICLES = [
    ['car', 'ABC101', 'mazda', 'Mazda'],
    ['car', 'ABC102', 'MERCEDES BENZ', 'Mercedes-Benz'],
    ['car', 'ABC103', '  mercedes-benz ', 'Mercedes-Benz'],
    ['car', 'ABC104', 'CITROEN', 'Citroën'],
    ['car', 'ABC105', 'Land  Rover', 'Land Rover'],
    ['car', 'ABC106', 'Mazda', 'Mazda'],
    // An alias, a misspelling and a brand of another type stay as they are
    ['car', 'ABC107', 'VW', 'VW'],
    ['car', 'ABC108', 'Suzuqui', 'Suzuqui'],
    ['car', 'ABC109', 'Yamaha', 'Yamaha'],
    ['motorcycle', 'ABC11A', 'yamaha', 'Yamaha'],
    ['motorcycle', 'ABC11B', 'royal enfield', 'Royal Enfield'],
    ['motorcycle', 'ABC11', 'a.k.t', 'AKT'],
    ['bicycle', null, 'gw', 'GW'],
    ['bicycle', null, 'ensamblada sin marca', 'Ensamblada (sin marca)'],
    ['tricycle', '123ABC', 'BAJAJ', 'Bajaj'],
    ['truck', 'ABC110', 'kenworth', 'Kenworth'],
    ['truck', 'ABC111', 'mercedes benz', 'Mercedes-Benz'],
];
// A deleted vehicle is written too
const DELETED = ['car', 'OLD789', 'toyota', 'Toyota'];

let before;

beforeAll(async () => {
    for (const command of ['db:drop', 'db:create']) sequelizeCli(command, URL_);
    sequelizeCli('db:migrate', URL_, ['--to', BEFORE]);
    db = new Sequelize(URL_, { logging: false });

    await run("INSERT INTO roles (id, name) VALUES ('20000000-0000-4000-8000-000000000001', 'user')");
    await run(`INSERT INTO users (id, full_name, email, password, role_id, created_at, document_type)
        VALUES (:user, 'Laura Gómez', 'laura@correo.test', 'not-used', '20000000-0000-4000-8000-000000000001', UTC_TIMESTAMP(), 'CC')`, { user: USER });
    const all = [...VEHICLES.map((vehicle) => [...vehicle, false]), [...DELETED, true]];
    for (const [index, [type, plate, brand, , deleted]] of all.entries()) {
        const id = `40000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
        await run(`INSERT INTO vehicles (id, plate, vehicle_type, brand, model, color, user_id, created_at, deleted_at, visual_description)
            VALUES (:id, :plate, :type, :brand, 'X', 'Rojo', :user, UTC_TIMESTAMP(), ${deleted ? 'UTC_TIMESTAMP()' : 'NULL'}, 'Con canasta')`,
        { id, plate, type, brand, user: USER });
    }

    before = await otherColumns();
}, 120000);

afterAll(async () => {
    await db?.close();
    sequelizeCli('db:drop', URL_);
});

describe('Writing the saved brands as the lists write them, on MySQL (#429)', () => {
    const expected = [...VEHICLES, DELETED].map(([, , , after]) => after);

    test('a brand that is a name of the list of its type written otherwise gets the spelling of the list, and the rest stays', async () => {
        // Act
        sequelizeCli('db:migrate', URL_, ['--to', THIS]);

        // Assert: only the brand changes
        expect(await brands()).toEqual(expected);
        expect(await otherColumns()).toEqual(before);
    }, 120000);

    test('running it again changes nothing, and undoing it changes nothing either', async () => {
        // Act
        sequelizeCli('db:migrate:undo', URL_);
        const undone = await brands();
        sequelizeCli('db:migrate', URL_, ['--to', THIS]);

        // Assert
        expect(undone).toEqual(expected);
        expect(await brands()).toEqual(expected);
        expect(await otherColumns()).toEqual(before);
    }, 120000);
});
