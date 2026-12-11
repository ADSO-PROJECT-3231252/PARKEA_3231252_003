// HU-32: the three migrations of the zone administrator on a database of its
// own, migrated up to the last migration before them, with an account and a
// line of the change log, as on the published site. They are done, undone
// (and refused while a row would break the old rules), done after a run
// that stopped halfway, and done again.
const { Sequelize } = require('sequelize');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');

// The last migration before these ones
const BEFORE = '20261210200000-add-dates-to-reservations-payments-and-zones.js';
const ROLE = '20261211100000-add-zone-admin-role.js';
const TABLE = '20261211100100-create-zone-admins.js';
const LOGS = '20261211100200-add-zone-actions-to-admin-action-logs.js';

const CHECK_VIOLATED = 3819;
const FOREIGN_KEY_FAILED = 1452;

const url = new URL(testDatabaseUrl());
url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_zone_admin_test`;
const URL_ = url.toString();
let db;
const run = (sql, replacements) => db.query(sql, { replacements });
const rows = async (sql, replacements) => (await run(sql, replacements))[0];
const createOf = async (table) => (await rows(`SHOW CREATE TABLE ${table}`))[0]['Create Table'];
const tables = async () => (await rows('SHOW TABLES')).map((row) => Object.values(row)[0]).sort();
const schema = async () => ({
    tables: await tables(),
    zoneAdmins: (await tables()).includes('zone_admins') ? await createOf('zone_admins') : null,
    roles: await createOf('roles'),
    logs: await createOf('admin_action_logs'),
    roleNames: (await rows('SELECT name FROM roles ORDER BY name')).map((row) => row.name),
});
const migrateTo = (name) => sequelizeCli('db:migrate', URL_, ['--to', name]);
const undo = (name) => sequelizeCli('db:migrate:undo', URL_, ['--name', name]);
// As if `name` had stopped halfway: SequelizeMeta forgets it, so db:migrate runs it again
const forget = (name) => run('DELETE FROM SequelizeMeta WHERE name = ?', [name]);

const MIGRATIONS = [ROLE, TABLE, LOGS].map((name) => require(`../../src/migrations/${name}`));

// The statements of `action` that are not a read: up over a migrated
// database, and down over an undone one, must find nothing to do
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

// The error number of a statement that must fail, or null if it worked
async function errnoOf(sql, replacements) {
    try {
        await run(sql, replacements);
        return null;
    } catch (error) {
        return error.parent?.errno ?? error.original?.errno;
    }
}

const ADMIN_ROLE = '20000000-0000-4000-8000-000000000001';
const USER_ROLE = '20000000-0000-4000-8000-000000000002';
const ADMIN = '30000000-0000-4000-8000-000000000001';
const USER = '30000000-0000-4000-8000-000000000002';
const ZONE = '50000000-0000-4000-8000-000000000001';

let before;
let after;

beforeAll(async () => {
    for (const command of ['db:drop', 'db:create']) sequelizeCli(command, URL_);
    migrateTo(BEFORE);
    db = new Sequelize(URL_, { logging: false });
    await run(`INSERT INTO roles (id, name) VALUES ('${ADMIN_ROLE}', 'admin'), ('${USER_ROLE}', 'user')`);
    for (const [id, role, n] of [[ADMIN, ADMIN_ROLE, 1], [USER, USER_ROLE, 2]]) {
        await run(`INSERT INTO users (id, full_name, email, password, document_type, document_number, role_id, is_active, is_primary_admin, created_at)
                   VALUES (?, ?, ?, 'x', 'CC', ?, ?, 1, 0, UTC_TIMESTAMP())`, [id, `Cuenta ${n}`, `cuenta${n}@correo.test`, `100000000${n}`, role]);
    }
    await run(`INSERT INTO zones (id, name, address, latitude, longitude, is_active, open_24h)
               VALUES (?, 'Zona', 'Calle 1', 4.8, -75.6, 1, 1)`, [ZONE]);
    await run(`INSERT INTO admin_action_logs (id, admin_id, target_user_id, action, details, created_at)
               VALUES (UUID(), ?, ?, 'status_changed', 'Status changed to active', UTC_TIMESTAMP())`, [ADMIN, USER]);
    before = await schema();
}, 180000);

afterAll(async () => {
    await db?.close();
    sequelizeCli('db:drop', URL_);
}, 60000);

describe('The migrations of the zone administrator, on MySQL (HU-32)', () => {
    test('they add the role, the table of the administrators and the new actions of the log', async () => {
        // Act
        migrateTo(LOGS);
        after = await schema();

        // Assert: the role, with the id that follows the roles seeder
        expect(after.roles).toMatch("`name` enum('admin','user','zone_admin') NOT NULL");
        expect(await rows("SELECT id FROM roles WHERE name = 'zone_admin'")).toEqual([{ id: 'a1b2c3d4-0000-0000-0000-000000000003' }]);
        // The table: unique by zone and account, an index by account, and
        // what happens when a zone or an account is deleted
        const table = await createOf('zone_admins');
        expect(table).toMatch('UNIQUE KEY `zone_admins_zone_user_unique` (`zone_id`,`user_id`)');
        expect(table).toMatch('KEY `zone_admins_user_id` (`user_id`)');
        expect(table).toMatch(/FOREIGN KEY \(`zone_id`\) REFERENCES `zones` \(`id`\) ON DELETE CASCADE/);
        expect(table).toMatch(/FOREIGN KEY \(`user_id`\) REFERENCES `users` \(`id`\) ON DELETE CASCADE/);
        expect(table).toMatch(/FOREIGN KEY \(`added_by`\) REFERENCES `users` \(`id`\) ON DELETE SET NULL/);
        expect(table).toMatch('`added_by` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL');
        expect(table).toMatch('`created_at` datetime NOT NULL DEFAULT (utc_timestamp())');
        // The log: the eight actions, an account that can be NULL and a zone
        expect(after.logs).toMatch("`action` enum('role_changed','status_changed','request_approved','request_rejected','zone_admin_added','zone_admin_removed','zone_photo_removed','review_hidden') NOT NULL");
        expect(after.logs).toMatch('`target_user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL');
        expect(after.logs).toMatch('`target_zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL');
        expect(after.logs).toMatch('KEY `admin_action_logs_target_zone_id` (`target_zone_id`)');
        expect(after.logs).toMatch('CONSTRAINT `admin_action_logs_target_zone_id_fk` FOREIGN KEY (`target_zone_id`) REFERENCES `zones` (`id`) ON DELETE RESTRICT');
        expect(after.logs).toMatch('CONSTRAINT `admin_action_logs_has_target` CHECK (((`target_user_id` is not null) or (`target_zone_id` is not null)))');
        // Nothing else changed
        expect(after.tables).toEqual([...before.tables, 'zone_admins'].sort());
        expect(await rows('SELECT COUNT(*) AS total FROM admin_action_logs')).toEqual([{ total: 1 }]);
    }, 120000);

    test('up again over the migrated database only reads', async () => {
        // Act
        const writes = [];
        for (const migration of MIGRATIONS) {
            writes.push(...await writesOf(migration.up));
        }

        // Assert
        expect(writes).toEqual([]);
        expect(await schema()).toEqual(after);
    });

    test('the table keeps one row for each zone and account, and its date is in UTC', async () => {
        // Act
        await run('INSERT INTO zone_admins (id, zone_id, user_id) VALUES (UUID(), ?, ?)', [ZONE, USER]);
        const repetida = await errnoOf('INSERT INTO zone_admins (id, zone_id, user_id) VALUES (UUID(), ?, ?)', [ZONE, USER]);
        const [{ off }] = await rows('SELECT ABS(TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP())) AS off FROM zone_admins');
        await run('DELETE FROM zone_admins');

        // Assert
        expect(repetida).toBe(1062);
        expect(Number(off)).toBeLessThan(60);
    });

    test('a line of the log needs an account or a zone, and its zone must exist', async () => {
        // Act
        const soloZona = await errnoOf(`INSERT INTO admin_action_logs (id, admin_id, target_zone_id, action, details, created_at)
                                         VALUES (UUID(), ?, ?, 'zone_photo_removed', 'x', UTC_TIMESTAMP())`, [ADMIN, ZONE]);
        const ninguna = await errnoOf(`INSERT INTO admin_action_logs (id, admin_id, action, details, created_at)
                                        VALUES (UUID(), ?, 'review_hidden', 'x', UTC_TIMESTAMP())`, [ADMIN]);
        const otraZona = await errnoOf(`INSERT INTO admin_action_logs (id, admin_id, target_zone_id, action, details, created_at)
                                         VALUES (UUID(), ?, UUID(), 'zone_photo_removed', 'x', UTC_TIMESTAMP())`, [ADMIN]);

        // Assert
        expect([soloZona, ninguna, otraZona]).toEqual([null, CHECK_VIOLATED, FOREIGN_KEY_FAILED]);
    });

    test('undoing them is refused while a row would break the old rules, and then nothing changes', async () => {
        // Arrange: a line of a new action, and an account with the new role
        // that administers a zone
        await run("UPDATE users SET role_id = (SELECT id FROM roles WHERE name = 'zone_admin') WHERE id = ?", [USER]);
        await run('INSERT INTO zone_admins (id, zone_id, user_id) VALUES (UUID(), ?, ?)', [ZONE, USER]);
        const now = await schema();

        // Act and assert: the log, with its line of a zone
        expect(() => undo(LOGS)).toThrow(/1 row\(s\) with a new action or without target_user_id/);
        expect(await schema()).toEqual(now);
        await run("DELETE FROM admin_action_logs WHERE action <> 'status_changed'");
        undo(LOGS);

        // The table, with the zone of the account
        const sinLog = await schema();
        expect(() => undo(TABLE)).toThrow(/1 row\(s\) in zone_admins/);
        expect(await schema()).toEqual(sinLog);
        expect(await rows('SELECT COUNT(*) AS total FROM zone_admins')).toEqual([{ total: 1 }]);
        await run('DELETE FROM zone_admins');
        undo(TABLE);

        // The role, with its account
        expect(() => undo(ROLE)).toThrow(/1 account\(s\) with the zone_admin role/);
        expect((await schema()).roles).toBe(after.roles);
        await run('UPDATE users SET role_id = ? WHERE id = ?', [USER_ROLE, USER]);
        undo(ROLE);

        // Back to the database before them, where down again only reads
        expect(await schema()).toEqual(before);
        const writes = [];
        for (const migration of [...MIGRATIONS].reverse()) {
            writes.push(...await writesOf(migration.down));
        }
        expect(writes).toEqual([]);
        expect(await schema()).toEqual(before);
    }, 120000);

    test('up and down can run again after stopping halfway', async () => {
        // Arrange: up stopped after the list of the roles, before inserting
        // the role; after creating the table, before its indexes (MySQL
        // keeps an index of its own for each foreign key); and after the
        // column of the zone, before its index, foreign key and check
        migrateTo(LOGS);
        await run("DELETE FROM roles WHERE name = 'zone_admin'");
        await run(`ALTER TABLE zone_admins ADD INDEX own_zone (zone_id), ADD INDEX own_user (user_id),
                   DROP INDEX zone_admins_zone_user_unique, DROP INDEX zone_admins_user_id`);
        await run('ALTER TABLE admin_action_logs DROP CHECK admin_action_logs_has_target');
        await run('ALTER TABLE admin_action_logs DROP FOREIGN KEY admin_action_logs_target_zone_id_fk');
        await run('ALTER TABLE admin_action_logs DROP INDEX admin_action_logs_target_zone_id');
        for (const name of [ROLE, TABLE, LOGS]) await forget(name);

        // Act
        migrateTo(LOGS);
        await run('ALTER TABLE zone_admins DROP INDEX own_zone, DROP INDEX own_user');

        // Assert: the same as a run that never stopped
        expect(await schema()).toEqual(after);

        // Arrange: down stopped after the check of the log, after dropping
        // the table, and after deleting the role
        await run('ALTER TABLE admin_action_logs DROP CHECK admin_action_logs_has_target');

        // Act
        undo(LOGS);
        await run('DROP TABLE zone_admins');
        undo(TABLE);
        await run("DELETE FROM roles WHERE name = 'zone_admin'");
        undo(ROLE);

        // Assert
        expect(await schema()).toEqual(before);

        // And up once more
        migrateTo(LOGS);
        expect(await schema()).toEqual(after);
    }, 180000);
});
