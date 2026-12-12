// HU-33: the migrations of the requests and of the phone of a zone, on a
// database of their own migrated up to the last migration before them. They
// are done, run again without changes, undone (refused while there are
// requests) and done again, and the database keeps their rules.
const { Sequelize } = require('sequelize');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');

const BEFORE = '20261211100200-add-zone-actions-to-admin-action-logs.js';
const REQUESTS = '20261211200000-create-zone-requests.js';
const PHONE = '20261211200100-add-contact-phone-to-zones.js';
const MIGRATIONS = [REQUESTS, PHONE].map((name) => require(`../../src/migrations/${name}`));

const CHECK_VIOLATED = 3819;
const DUPLICATE = 1062;

const url = new URL(testDatabaseUrl());
url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_zone_request_test`;
const URL_ = url.toString();
let db;
const run = (sql, replacements) => db.query(sql, { replacements });
const rows = async (sql, replacements) => (await run(sql, replacements))[0];
const tables = async () => (await rows('SHOW TABLES')).map((row) => Object.values(row)[0]).sort();
const createOf = async (table) => (await rows(`SHOW CREATE TABLE ${table}`))[0]['Create Table'];
const schema = async () => {
    const all = await tables();
    const mine = all.filter((name) => name.startsWith('zone_request'));
    return { tables: all, zones: await createOf('zones'), ...Object.fromEntries(await Promise.all(mine.map(async (name) => [name, await createOf(name)]))) };
};
const migrateTo = (name) => sequelizeCli('db:migrate', URL_, ['--to', name]);
const undo = (name) => sequelizeCli('db:migrate:undo', URL_, ['--name', name]);

async function errnoOf(sql, replacements) {
    try {
        await run(sql, replacements);
        return null;
    } catch (error) {
        return error.parent?.errno ?? error.original?.errno;
    }
}

// The statements of `action` that are not a read
async function writesOf(action) {
    const statements = [];
    const query = db.query.bind(db);
    const spy = jest.spyOn(db, 'query').mockImplementation((sql, options) => {
        statements.push(String(sql));
        return query(sql, options);
    });
    try {
        await action(db.getQueryInterface(), Sequelize);
    } finally {
        spy.mockRestore();
    }
    return statements.filter((sql) => !/^\s*SELECT\b/i.test(sql));
}

const ROLE = '20000000-0000-4000-8000-000000000002';
const USER = '30000000-0000-4000-8000-000000000002';
const ZONE = '50000000-0000-4000-8000-000000000001';
const insertRequest = (fields = {}) => {
    const values = { id: 'UUID()', status: "'Pending'", reviewed_at: 'NULL', rejection_reason: 'NULL', zone_id: 'NULL', contact_phone: 'NULL', ...fields };
    return errnoOf(`INSERT INTO zone_requests (id, user_id, name, address, latitude, longitude, open_24h, description, status, reviewed_at, rejection_reason, zone_id, contact_phone)
                    VALUES (${values.id}, '${USER}', 'Parqueadero', 'Calle 1', 4.8, -75.6, 1, 'Cubierto', ${values.status}, ${values.reviewed_at}, ${values.rejection_reason}, ${values.zone_id}, ${values.contact_phone})`);
};

let before;
let after;

beforeAll(async () => {
    for (const command of ['db:drop', 'db:create']) sequelizeCli(command, URL_);
    migrateTo(BEFORE);
    db = new Sequelize(URL_, { logging: false });
    await run(`INSERT INTO roles (id, name) VALUES ('${ROLE}', 'user')`);
    await run(`INSERT INTO users (id, full_name, email, password, document_type, document_number, role_id, is_active, is_primary_admin, created_at)
               VALUES ('${USER}', 'Cuenta', 'cuenta@correo.test', 'x', 'CC', '1000000002', '${ROLE}', 1, 0, UTC_TIMESTAMP())`);
    await run(`INSERT INTO zones (id, name, address, latitude, longitude, is_active, open_24h) VALUES ('${ZONE}', 'Zona', 'Calle 1', 4.8, -75.6, 1, 1)`);
    before = await schema();
}, 180000);

afterAll(async () => {
    await db?.close();
    sequelizeCli('db:drop', URL_);
}, 60000);

describe('The migrations of the requests and of the phone of a zone, on MySQL (HU-33)', () => {
    test('they add the three tables of the requests and the phone of the zones', async () => {
        // Act
        migrateTo(PHONE);
        after = await schema();

        // Assert
        expect(after.tables).toEqual([...before.tables, 'zone_request_schedules', 'zone_request_vehicle_types', 'zone_requests'].sort());
        expect(after.zones).toMatch('`contact_phone` varchar(20) DEFAULT NULL');
        expect(after.zones).toMatch("CONSTRAINT `zones_contact_phone_format` CHECK (((`contact_phone` is null) or regexp_like(`contact_phone`,_utf8mb4'^3[0-9]{9}$')))");
        expect(after.zone_requests).toMatch("GENERATED ALWAYS AS (if((`status` = _utf8mb4'Pending'),`user_id`,NULL)) VIRTUAL");
        expect(after.zone_requests).toMatch('UNIQUE KEY `zone_requests_one_pending_per_user` (`pending_user_id`)');
        expect(after.zone_requests).toMatch('FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT');
        expect(after.zone_requests).toMatch('FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL');
        expect(after.zone_requests).toMatch('FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE RESTRICT');
        expect(after.zone_request_vehicle_types).toMatch('UNIQUE KEY `zone_request_vehicle_types_request_type_unique` (`request_id`,`vehicle_type`)');
        expect(after.zone_request_vehicle_types).toMatch('ON DELETE CASCADE');
        expect(after.zone_request_schedules).toMatch('UNIQUE KEY `zone_request_schedules_request_day_unique` (`request_id`,`day_of_week`)');
    }, 120000);

    test('up again over the migrated database only reads', async () => {
        // Act
        const writes = [];
        for (const migration of MIGRATIONS) writes.push(...await writesOf(migration.up));

        // Assert
        expect(writes).toEqual([]);
        expect(await schema()).toEqual(after);
    });

    test('the database keeps one Pending request per account and what each status needs', async () => {
        // Act
        const results = {
            pending: await insertRequest(),
            secondPending: await insertRequest(),
            rejected: await insertRequest({ status: "'Rejected'", reviewed_at: 'UTC_TIMESTAMP()', rejection_reason: `'${'r'.repeat(20)}'` }),
            secondRejected: await insertRequest({ status: "'Rejected'", reviewed_at: 'UTC_TIMESTAMP()', rejection_reason: `'${'r'.repeat(20)}'` }),
            shortReason: await insertRequest({ status: "'Rejected'", reviewed_at: 'UTC_TIMESTAMP()', rejection_reason: `'${'r'.repeat(19)}'` }),
            approvedWithoutZone: await insertRequest({ status: "'Approved'", reviewed_at: 'UTC_TIMESTAMP()' }),
            approved: await insertRequest({ status: "'Approved'", reviewed_at: 'UTC_TIMESTAMP()', zone_id: `'${ZONE}'` }),
            pendingWithAnswer: await insertRequest({ reviewed_at: 'UTC_TIMESTAMP()' }),
            landline: await insertRequest({ status: "'Approved'", reviewed_at: 'UTC_TIMESTAMP()', zone_id: `'${ZONE}'`, contact_phone: "'6012345678'" }),
            zonePhone: await errnoOf(`UPDATE zones SET contact_phone = '12345' WHERE id = '${ZONE}'`),
        };

        // Assert
        expect(results).toEqual({
            pending: null,
            secondPending: DUPLICATE,
            rejected: null,
            secondRejected: null,
            shortReason: CHECK_VIOLATED,
            approvedWithoutZone: CHECK_VIOLATED,
            approved: null,
            pendingWithAnswer: CHECK_VIOLATED,
            landline: CHECK_VIOLATED,
            zonePhone: CHECK_VIOLATED,
        });
    });

    test('undoing them is refused while a zone has a phone or there are requests, and then nothing changes', async () => {
        // Arrange: a zone with a phone stops the undo of the phone
        await run(`UPDATE zones SET contact_phone = '3001234567' WHERE id = '${ZONE}'`);
        expect(() => undo(PHONE)).toThrow(/1 zone\(s\) with contact_phone/);
        expect(await schema()).toEqual(after);
        await run(`UPDATE zones SET contact_phone = NULL WHERE id = '${ZONE}'`);
        undo(PHONE);
        const now = await schema();

        // Act and assert
        expect(() => undo(REQUESTS)).toThrow(/4 row\(s\) in zone_requests/);
        expect(await schema()).toEqual(now);
        await run('DELETE FROM zone_requests');
        undo(REQUESTS);
        expect(await schema()).toEqual(before);

        // Down again only reads
        const writes = [];
        for (const migration of [...MIGRATIONS].reverse()) writes.push(...await writesOf(migration.down));
        expect(writes).toEqual([]);
    }, 120000);

    test('up runs again after stopping halfway, and gives the same database', async () => {
        // Arrange: the tables of the requests without their rules, and the
        // phone of the zones without its check
        migrateTo(PHONE);
        await run('ALTER TABLE zone_requests DROP CHECK zone_requests_status_fields, DROP INDEX zone_requests_status_created');
        await run('ALTER TABLE zone_request_schedules DROP CHECK zone_request_schedules_whole_minutes');
        await run('ALTER TABLE zones DROP CHECK zones_contact_phone_format');
        await run('DELETE FROM SequelizeMeta WHERE name IN (?)', [[REQUESTS, PHONE]]);

        // Act
        migrateTo(PHONE);

        // Assert
        expect(await schema()).toEqual(after);
    }, 180000);
});
