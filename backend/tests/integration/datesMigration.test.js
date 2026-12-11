// #391: the migration that adds the dates of the reservations, the payments
// and the zones, on a database of its own: it is migrated up to the last
// migration before it, gets reservations of every kind, and then the
// migration is done, undone, done after a run that stopped halfway, and done
// again.
const { Sequelize } = require('sequelize');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');

// The last migration before this one
const BEFORE = '20261205100000-write-vehicle-brands-as-the-list.js';
// This one. Later migrations have tests of their own, so these tests migrate
// only up to it, and "undo one" is always this one.
const THIS = '20261210200000-add-dates-to-reservations-payments-and-zones.js';

// The address of the test database, with another name that also ends in _test
function ownDatabaseUrl() {
    const url = new URL(testDatabaseUrl());
    url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_dates_test`;
    return url.toString();
}

const URL_ = ownDatabaseUrl();
let db;
const run = (sql, replacements) => db.query(sql, { replacements });
const rows = async (sql) => (await run(sql))[0];
const columnsOf = async (table) => db.getQueryInterface().describeTable(table);

const ROLE = '20000000-0000-4000-8000-000000000001';
const USER = '30000000-0000-4000-8000-000000000001';
const VEHICLE = '40000000-0000-4000-8000-000000000001';
const ZONE = '50000000-0000-4000-8000-000000000001';
const reservationId = (n) => `60000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const paymentId = (n) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// The times are in UTC, as the API saves them. Each reservation: its status,
// its hold_expires_at, its start and end, and the created_at the migration
// must give it.
const RESERVATIONS = [
    // Never paid: still has its 15 minutes to pay, so created_at is exact
    [1, 'Pending', '2026-11-16 13:15:00', '2026-11-16 14:00:00', '2026-11-16 15:00:00', '2026-11-16 13:00:00'],
    [2, 'Expired', '2026-11-16 12:15:00', '2026-11-16 14:00:00', '2026-11-16 15:00:00', '2026-11-16 12:00:00'],
    [3, 'Cancelled', '2026-11-16 11:15:00', '2026-11-16 14:00:00', '2026-11-16 15:00:00', '2026-11-16 11:00:00'],
    // Paid: paying cleared hold_expires_at, so it takes its initial payment
    // (not the extension, written later)
    [4, 'Active', null, '2026-11-17 08:00:00', '2026-11-17 09:00:00', '2026-11-16 10:07:00'],
    [5, 'Finished', null, '2026-11-16 10:00:00', '2026-11-16 12:00:00', '2026-11-16 09:05:00'],
    [6, 'Cancelled', null, '2026-11-17 08:00:00', '2026-11-17 09:00:00', '2026-11-16 08:03:00'],
    // Neither, which the API never writes: its start time
    [7, 'Finished', null, '2026-11-16 07:00:00', '2026-11-16 07:30:00', '2026-11-16 07:00:00'],
];
// Each payment: its reservation, type, status and created_at
const PAYMENTS = [
    [1, 4, 'initial', 'Paid', '2026-11-16 10:07:00'],
    [2, 4, 'extension', 'Paid', '2026-11-16 10:30:00'],
    [3, 5, 'initial', 'Paid', '2026-11-16 09:05:00'],
    [4, 6, 'initial', 'Refunded', '2026-11-16 08:03:00'],
];

// What the migration must leave, as text, in the order of the ids
const EXPECTED_CREATED = RESERVATIONS.map(([, , , , , created]) => created);
// Only the finished ones get finished_at: their exit time
const EXPECTED_FINISHED = RESERVATIONS.map(([, status, , , end]) => (status === 'Finished' ? end : null));

const text = (date) => (date === null ? null : new Date(date).toISOString().slice(0, 19).replace('T', ' '));
const reservationDates = async () => (await rows('SELECT created_at, cancelled_at, finished_at FROM reservations ORDER BY id'))
    .map((row) => ({ created: text(row.created_at), cancelled: text(row.cancelled_at), finished: text(row.finished_at) }));
// The columns that were there before, which the migration must not change
const otherColumns = async () => ({
    reservations: await rows('SELECT id, status, hold_expires_at, start_time, end_time FROM reservations ORDER BY id'),
    payments: await rows('SELECT id, payment_status, created_at, paid_at FROM payments ORDER BY id'),
    zones: await rows('SELECT id, name, is_active FROM zones ORDER BY id'),
});

let before;

beforeAll(async () => {
    for (const command of ['db:drop', 'db:create']) sequelizeCli(command, URL_);
    sequelizeCli('db:migrate', URL_, ['--to', BEFORE]);
    // The connection writes and reads in UTC, like the API
    db = new Sequelize(URL_, { logging: false, timezone: '+00:00' });

    await run('INSERT INTO roles (id, name) VALUES (:role, \'user\')', { role: ROLE });
    await run(`INSERT INTO users (id, full_name, email, password, role_id, created_at, document_type)
        VALUES (:user, 'Laura Gómez', 'laura@correo.test', 'not-used', :role, UTC_TIMESTAMP(), 'CC')`, { user: USER, role: ROLE });
    await run(`INSERT INTO vehicles (id, plate, vehicle_type, brand, model, color, user_id, created_at)
        VALUES (:vehicle, 'ABC123', 'car', 'Mazda', '3', 'Rojo', :user, UTC_TIMESTAMP())`, { vehicle: VEHICLE, user: USER });
    await run(`INSERT INTO zones (id, name, address, latitude, longitude)
        VALUES (:zone, 'Centro', 'Calle 1', 4.8133, -75.6961)`, { zone: ZONE });
    for (const [n, status, hold, start, end] of RESERVATIONS) {
        await run(`INSERT INTO reservations (id, user_id, zone_id, vehicle_id, start_time, end_time, spot_number, status, hold_expires_at, applied_hourly_rate)
            VALUES (:id, :user, :zone, :vehicle, :start, :end, 1, :status, :hold, 2000)`,
        { id: reservationId(n), user: USER, zone: ZONE, vehicle: VEHICLE, start, end, status, hold });
    }
    for (const [n, reservation, type, status, created] of PAYMENTS) {
        await run(`INSERT INTO payments (id, reservation_id, amount, payment_status, payment_method, paid_at, created_at, type)
            VALUES (:id, :reservation, 2000, :status, 'pse', :created, :created, :type)`,
        { id: paymentId(n), reservation: reservationId(reservation), status, created, type });
    }

    before = await otherColumns();
}, 120000);

afterAll(async () => {
    await db?.close();
    sequelizeCli('db:drop', URL_);
});

// What the migration leaves, the same after every run
async function expectMigrated() {
    expect(await reservationDates()).toEqual(EXPECTED_CREATED.map((created, i) => ({ created, cancelled: null, finished: EXPECTED_FINISHED[i] })));
    expect((await rows('SELECT refunded_at FROM payments')).map((row) => row.refunded_at)).toEqual([null, null, null, null]);
    // The dates of the zones that already existed are not known
    expect(await rows('SELECT created_at, updated_at FROM zones')).toEqual([{ created_at: null, updated_at: null }]);
    expect(await otherColumns()).toEqual(before);

    const reservations = await columnsOf('reservations');
    expect(reservations.created_at).toMatchObject({ allowNull: false, defaultValue: 'utc_timestamp()' });
    expect(reservations.cancelled_at).toMatchObject({ allowNull: true, defaultValue: null });
    expect(reservations.finished_at).toMatchObject({ allowNull: true, defaultValue: null });
    expect((await columnsOf('payments')).refunded_at).toMatchObject({ allowNull: true, defaultValue: null });
    const zones = await columnsOf('zones');
    expect(zones.created_at).toMatchObject({ allowNull: true, defaultValue: 'utc_timestamp()' });
    expect(zones.updated_at).toMatchObject({ allowNull: true, defaultValue: 'utc_timestamp()' });
}

describe('Adding the dates of reservations, payments and zones, on MySQL (#391)', () => {
    test('every reservation gets a created_at, a finished one its exit time as finished_at, and nothing else changes', async () => {
        // Act
        sequelizeCli('db:migrate', URL_, ['--to', THIS]);

        // Assert
        await expectMigrated();
    }, 120000);

    test('undoing it removes the six columns and changes nothing else', async () => {
        // Act
        sequelizeCli('db:migrate:undo', URL_);

        // Assert
        const reservations = await columnsOf('reservations');
        expect(['created_at', 'cancelled_at', 'finished_at'].filter((column) => reservations[column])).toEqual([]);
        expect((await columnsOf('payments')).refunded_at).toBeUndefined();
        const zones = await columnsOf('zones');
        expect(zones.created_at).toBeUndefined();
        expect(zones.updated_at).toBeUndefined();
        expect(await otherColumns()).toEqual(before);
    }, 120000);

    test('a run that stopped halfway is completed: it only does what is missing', async () => {
        // Arrange: the columns were added, but the dates were not written and
        // created_at still allows NULL
        await run(`ALTER TABLE reservations
            ADD COLUMN created_at DATETIME NULL AFTER open_ended,
            ADD COLUMN cancelled_at DATETIME NULL AFTER created_at,
            ADD COLUMN finished_at DATETIME NULL AFTER cancelled_at`);
        await run('ALTER TABLE zones ADD COLUMN created_at DATETIME NULL');

        // Act
        sequelizeCli('db:migrate', URL_, ['--to', THIS]);

        // Assert
        await expectMigrated();
    }, 120000);

    test('after it, a new row written without its dates gets the moment it was written, in UTC', async () => {
        // Arrange
        const now = (await rows('SELECT UTC_TIMESTAMP() AS now'))[0].now;

        // Act: like a seeder, or a row written by hand from a MySQL client in
        // the time of Colombia (one connection, so the session keeps it)
        await db.transaction(async (transaction) => {
            await db.query("SET time_zone = '-05:00'", { transaction });
            await db.query(`INSERT INTO zones (id, name, address, latitude, longitude)
                VALUES ('50000000-0000-4000-8000-000000000002', 'Norte', 'Calle 2', 4.8133, -75.6961)`, { transaction });
            await db.query(`INSERT INTO reservations (id, user_id, zone_id, vehicle_id, start_time, end_time, spot_number, status, applied_hourly_rate)
                VALUES (:id, :user, :zone, :vehicle, '2026-11-18 08:00:00', '2026-11-18 09:00:00', 1, 'Pending', 2000)`,
            { replacements: { id: reservationId(8), user: USER, zone: ZONE, vehicle: VEHICLE }, transaction });
            await db.query("SET time_zone = '+00:00'", { transaction });
        });

        // Assert: within a few seconds of now
        const [zone] = await rows("SELECT created_at, updated_at FROM zones WHERE name = 'Norte'");
        const [reservation] = await rows(`SELECT created_at FROM reservations WHERE id = '${reservationId(8)}'`);
        for (const written of [zone.created_at, zone.updated_at, reservation.created_at]) {
            expect(Math.abs(new Date(written) - new Date(now))).toBeLessThan(5000);
        }
    }, 120000);
});
