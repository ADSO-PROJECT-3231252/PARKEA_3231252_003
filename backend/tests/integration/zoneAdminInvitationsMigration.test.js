// HU-38 (#494): the migrations of zone_admin_invitations and of the new
// actions of the change log, against a real MySQL database. The table is
// published only when finished, undone and done again with the same schema,
// built after a run that stopped halfway, and the rules of each status are
// kept by the database. The actions are added once and undone only without
// rows that use them.
const { Sequelize } = require('sequelize');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');

const MIGRATION = '20261219100000-create-zone-admin-invitations.js';
const PREVIOUS = '20261218100000-create-terms-acceptances.js';
const CHECK_VIOLATED = 3819;
const DUPLICATE = 1062;
const NO_PARENT_ROW = 1452;
const NO_ACCOUNT = '00000000-0000-4000-8000-000000000000';

// The error number of a statement that must fail, or null if it worked
async function errnoOf(db, sql, replacements) {
    try {
        await db.query(sql, { replacements });
        return null;
    } catch (error) {
        return error.parent?.errno ?? error.original?.errno;
    }
}

describe('The migration of the zone administrator invitations (#494)', () => {
    // A database of its own, with another name that also ends in _test
    const url = new URL(testDatabaseUrl());
    url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_invitations_migration_test`;
    const URL_ = url.toString();
    let db;
    let zoneId;
    let invitedId;
    let inviterId;
    const rows = async (sql, replacements) => (await db.query(sql, { replacements }))[0];
    const stagingTables = () => rows("SHOW TABLES LIKE 'zone\\_admin\\_invitations\\_stage%'");
    const createTable = async () => (await rows('SHOW CREATE TABLE zone_admin_invitations'))[0]['Create Table'];

    // An invitation with the given columns; the rest are those of a new Pending one
    const insert = (columns = {}) => {
        const row = {
            zone_id: zoneId,
            invited_user_id: invitedId,
            invited_by: inviterId,
            requires_approval: 1,
            status: 'Pending',
            created_at: '2026-12-19 10:00:00',
            expires_at: '2026-12-26 10:00:00',
            responded_at: null,
            reviewed_at: null,
            ...columns,
        };
        const names = Object.keys(row);
        return errnoOf(db, `
            INSERT INTO zone_admin_invitations (id, ${names.join(', ')})
            VALUES (UUID(), ${names.map(() => '?').join(', ')})
        `, Object.values(row));
    };

    beforeAll(async () => {
        sequelizeCli('db:drop', URL_);
        sequelizeCli('db:create', URL_);
        sequelizeCli('db:migrate', URL_, ['--to', PREVIOUS]);
        sequelizeCli('db:seed:all', URL_);
        db = new Sequelize(URL_, { logging: false, pool: { max: 1 } });
        [{ id: zoneId }] = await rows('SELECT id FROM zones ORDER BY name LIMIT 1');
        [{ id: inviterId }] = await rows('SELECT id FROM users WHERE is_primary_admin = 1');
        [{ id: invitedId }] = await rows('SELECT id FROM users WHERE is_primary_admin = 0 ORDER BY email LIMIT 1');
        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);
    }, 180000);

    afterAll(async () => {
        await db?.close();
        sequelizeCli('db:drop', URL_);
    }, 60000);

    afterEach(async () => {
        if ((await rows("SHOW TABLES LIKE 'zone\\_admin\\_invitations'")).length > 0) {
            await db.query('DELETE FROM zone_admin_invitations');
        }
    });

    test('it builds the table with its columns, keys, indexes and checks, and leaves no staging table', async () => {
        // Act
        const table = await createTable();

        // Assert
        expect(await stagingTables()).toEqual([]);
        expect(table).toMatch(/`status` enum\('Pending','Accepted','Rejected','Expired','Approved'\) NOT NULL DEFAULT 'Pending'/);
        expect(table).toMatch(/`open_user_id` char\(36\) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin GENERATED ALWAYS AS \(if\(\(`status` in \(_utf8mb4'Pending',_utf8mb4'Accepted'\)\),`invited_user_id`,NULL\)\) VIRTUAL/);
        expect(table).toMatch(/UNIQUE KEY `zone_admin_invitations_one_open` \(`zone_id`,`open_user_id`\)/);
        expect(table).toMatch(/KEY `zone_admin_invitations_user_status` \(`invited_user_id`,`status`\)/);
        expect(table).toMatch(/KEY `zone_admin_invitations_review` \(`requires_approval`,`status`,`responded_at`\)/);
        expect(table).toMatch(/FOREIGN KEY \(`zone_id`\) REFERENCES `zones` \(`id`\) ON DELETE CASCADE/);
        expect(table).toMatch(/FOREIGN KEY \(`invited_user_id`\) REFERENCES `users` \(`id`\) ON DELETE CASCADE/);
        expect(table).toMatch(/FOREIGN KEY \(`invited_by`\) REFERENCES `users` \(`id`\) ON DELETE SET NULL/);
        expect(table).toMatch(/FOREIGN KEY \(`reviewed_by`\) REFERENCES `users` \(`id`\) ON DELETE SET NULL/);
        expect(table).not.toMatch(/_stage_/);
        const checks = await rows(`
            SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS
            WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'zone_admin_invitations' AND CONSTRAINT_TYPE = 'CHECK'
            ORDER BY CONSTRAINT_NAME
        `);
        expect(checks.map((row) => row.name)).toEqual([
            'zone_admin_invitations_expires_in_7_days',
            'zone_admin_invitations_status_fields',
        ]);
    });

    test('undoing it drops the table, and doing it again builds the same one', async () => {
        // Arrange
        const before = await createTable();

        // Act
        sequelizeCli('db:migrate:undo', URL_, ['--name', MIGRATION]);
        const undone = await rows("SHOW TABLES LIKE 'zone\\_admin\\_invitations'");
        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);

        // Assert
        expect(undone).toEqual([]);
        expect(await createTable()).toBe(before);
    }, 120000);

    test('with a table of that name already there, it stops and changes nothing', async () => {
        // Arrange
        sequelizeCli('db:migrate:undo', URL_, ['--name', MIGRATION]);
        await db.query('CREATE TABLE zone_admin_invitations (id INT PRIMARY KEY)');

        // Act + Assert
        expect(() => sequelizeCli('db:migrate', URL_, ['--to', MIGRATION])).toThrow(
            'The zone_admin_invitations table already exists. Check its schema before migrating.'
        );
        expect(await createTable()).toMatch(/`id` int NOT NULL/);
        expect(await stagingTables()).toEqual([]);

        await db.query('DROP TABLE zone_admin_invitations');
        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);
    }, 120000);

    test('if a step fails halfway, it removes the table it was building and publishes nothing', async () => {
        // Arrange: up runs against this database, and renaming the finished table fails
        sequelizeCli('db:migrate:undo', URL_, ['--name', MIGRATION]);
        const migration = require(`../../src/migrations/${MIGRATION}`);
        const queryInterface = db.getQueryInterface();
        const failing = new Proxy(queryInterface, {
            get: (target, name) => (name === 'renameTable'
                ? () => Promise.reject(new Error('rename failed'))
                : Reflect.get(target, name)),
        });

        // Act + Assert
        await expect(migration.up(failing, Sequelize)).rejects.toThrow('rename failed');
        expect(await stagingTables()).toEqual([]);
        expect(await rows("SHOW TABLES LIKE 'zone\\_admin\\_invitations'")).toEqual([]);

        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);
        expect(await stagingTables()).toEqual([]);
    }, 120000);

    test('a staging table left by a run that stopped halfway is removed, and the table is built', async () => {
        // Arrange: as if the process had died after adding a check to its staging table
        sequelizeCli('db:migrate:undo', URL_, ['--name', MIGRATION]);
        await db.query(`
            CREATE TABLE zone_admin_invitations_stage_0123456789abcdef (
                id INT PRIMARY KEY, created_at DATETIME, expires_at DATETIME,
                CONSTRAINT zone_admin_invitations_expires_in_7_days CHECK (expires_at = created_at + INTERVAL 7 DAY)
            )
        `);

        // Act
        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);

        // Assert
        expect(await stagingTables()).toEqual([]);
        expect(await createTable()).toMatch(/zone_admin_invitations_status_fields/);
    }, 120000);

    test('each status keeps only its own dates', async () => {
        const answered = '2026-12-20 10:00:00';
        const reviewed = '2026-12-21 10:00:00';
        // Act + Assert: what each status can keep
        expect(await insert()).toBeNull();
        await db.query('DELETE FROM zone_admin_invitations');
        expect(await insert({ status: 'Accepted', responded_at: answered })).toBeNull();
        await db.query('DELETE FROM zone_admin_invitations');
        expect(await insert({ status: 'Approved', responded_at: answered, reviewed_at: reviewed })).toBeNull();
        expect(await insert({ status: 'Approved', requires_approval: 0, responded_at: answered })).toBeNull();
        expect(await insert({ status: 'Rejected', responded_at: answered })).toBeNull();
        expect(await insert({ status: 'Rejected', responded_at: answered, reviewed_at: reviewed })).toBeNull();
        expect(await insert({ status: 'Expired' })).toBeNull();

        // And what it cannot
        expect(await insert({ responded_at: answered })).toBe(CHECK_VIOLATED);
        expect(await insert({ reviewed_at: reviewed })).toBe(CHECK_VIOLATED);
        expect(await insert({ status: 'Accepted' })).toBe(CHECK_VIOLATED);
        expect(await insert({ status: 'Accepted', requires_approval: 0, responded_at: answered })).toBe(CHECK_VIOLATED);
        expect(await insert({ status: 'Accepted', responded_at: answered, reviewed_at: reviewed })).toBe(CHECK_VIOLATED);
        expect(await insert({ status: 'Approved', responded_at: answered })).toBe(CHECK_VIOLATED);
        expect(await insert({ status: 'Approved', requires_approval: 0, responded_at: answered, reviewed_at: reviewed })).toBe(CHECK_VIOLATED);
        expect(await insert({ status: 'Approved', reviewed_at: reviewed })).toBe(CHECK_VIOLATED);
        expect(await insert({ status: 'Rejected' })).toBe(CHECK_VIOLATED);
        expect(await insert({ status: 'Rejected', requires_approval: 0, responded_at: answered, reviewed_at: reviewed })).toBe(CHECK_VIOLATED);
        expect(await insert({ status: 'Expired', responded_at: answered })).toBe(CHECK_VIOLATED);
        expect(await insert({ status: 'Expired', reviewed_at: reviewed })).toBe(CHECK_VIOLATED);
    });

    test('an invitation lasts exactly 7 days', async () => {
        // Act + Assert
        expect(await insert({ expires_at: '2026-12-26 10:00:01' })).toBe(CHECK_VIOLATED);
        expect(await insert({ expires_at: '2026-12-25 10:00:00' })).toBe(CHECK_VIOLATED);
        expect(await insert()).toBeNull();
    });

    test('one open invitation for each zone and account, and any number of closed ones', async () => {
        // Arrange
        expect(await insert()).toBeNull();

        // Act + Assert: Pending and Accepted are open
        expect(await insert()).toBe(DUPLICATE);
        expect(await insert({ status: 'Accepted', responded_at: '2026-12-20 10:00:00' })).toBe(DUPLICATE);
        expect(await insert({ status: 'Rejected', responded_at: '2026-12-20 10:00:00' })).toBeNull();
        expect(await insert({ status: 'Expired' })).toBeNull();
        expect(await insert({ status: 'Expired' })).toBeNull();
        // Another account of the same zone has its own
        expect(await insert({ invited_user_id: inviterId, invited_by: null })).toBeNull();
    });

    test('it refuses an invitation of no zone or no account', async () => {
        // Act + Assert
        expect(await insert({ zone_id: NO_ACCOUNT })).toBe(NO_PARENT_ROW);
        expect(await insert({ invited_user_id: NO_ACCOUNT })).toBe(NO_PARENT_ROW);
        expect(await insert({ invited_by: NO_ACCOUNT })).toBe(NO_PARENT_ROW);
    });

    test('the invitations of an account are read with their index', async () => {
        // Act
        const [plan] = await rows(`
            EXPLAIN SELECT * FROM zone_admin_invitations WHERE invited_user_id = '${NO_ACCOUNT}' AND status = 'Pending'
        `);

        // Assert
        expect(plan.key).toBe('zone_admin_invitations_user_status');
    });

    test('an account that is deleted takes the invitations it received, and leaves the ones it sent without its name', async () => {
        // Arrange: an account that receives one and sends another
        await db.query(`
            INSERT INTO users (id, full_name, email, password, document_type, document_number, role_id, created_at)
            SELECT UUID(), 'Borrada Prueba', 'borrada@correo.test', password, 'CC', '9000000123', role_id, created_at
            FROM users WHERE id = ?
        `, { replacements: [invitedId] });
        const [{ id: goneId }] = await rows("SELECT id FROM users WHERE email = 'borrada@correo.test'");
        expect(await insert({ invited_user_id: goneId })).toBeNull();
        expect(await insert({ invited_by: goneId })).toBeNull();

        // Act
        await db.query('DELETE FROM users WHERE id = ?', { replacements: [goneId] });

        // Assert
        expect(await rows('SELECT invited_user_id AS invited, invited_by AS inviter FROM zone_admin_invitations')).toEqual([
            { invited: invitedId, inviter: null },
        ]);
    });
});

describe('The migration of the invitation actions of the change log (#494)', () => {
    const ACTIONS = '20261219100100-add-invitation-actions-to-admin-action-logs.js';
    const OLD = "enum('role_changed','status_changed','request_approved','request_rejected','zone_admin_added','zone_admin_removed','zone_photo_removed','review_hidden')";
    const NEW = "enum('role_changed','status_changed','request_approved','request_rejected','zone_admin_added','zone_admin_removed','zone_photo_removed','review_hidden','zone_admin_invited','zone_admin_invitation_accepted','zone_admin_invitation_rejected','zone_admin_invitation_approved')";
    const url = new URL(testDatabaseUrl());
    url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_invitation_actions_test`;
    const URL_ = url.toString();
    let db;
    let adminId;
    const rows = async (sql, replacements) => (await db.query(sql, { replacements }))[0];
    const actionType = async () => (await rows(`
        SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'admin_action_logs' AND COLUMN_NAME = 'action'
    `))[0].type;
    const createTable = async () => (await rows('SHOW CREATE TABLE admin_action_logs'))[0]['Create Table'];
    const log = (action) => errnoOf(db, `
        INSERT INTO admin_action_logs (id, admin_id, target_user_id, action, details, created_at)
        VALUES (UUID(), ?, ?, ?, 'x', UTC_TIMESTAMP())
    `, [adminId, adminId, action]);

    beforeAll(async () => {
        sequelizeCli('db:drop', URL_);
        sequelizeCli('db:create', URL_);
        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);
        sequelizeCli('db:seed:all', URL_);
        db = new Sequelize(URL_, { logging: false, pool: { max: 1 } });
        [{ id: adminId }] = await rows('SELECT id FROM users WHERE is_primary_admin = 1');
        await log('status_changed');
        sequelizeCli('db:migrate', URL_, ['--to', ACTIONS]);
    }, 180000);

    afterAll(async () => {
        await db?.close();
        sequelizeCli('db:drop', URL_);
    }, 60000);

    test('it adds the four actions after the old ones, and keeps the rows', async () => {
        // Assert
        expect(await actionType()).toBe(NEW);
        expect(await rows('SELECT action FROM admin_action_logs')).toEqual([{ action: 'status_changed' }]);
        for (const action of ['zone_admin_invited', 'zone_admin_invitation_accepted', 'zone_admin_invitation_rejected', 'zone_admin_invitation_approved']) {
            expect(await log(action)).toBeNull();
        }
        expect(await log('zone_admin_invitation_cancelled')).not.toBeNull();
        await db.query("DELETE FROM admin_action_logs WHERE action LIKE 'zone\\_admin\\_invit%'");
    });

    test('running up again over a migrated database changes nothing', async () => {
        // Arrange
        const migration = require(`../../src/migrations/${ACTIONS}`);
        const before = await createTable();
        const statements = [];
        const query = db.query.bind(db);
        const spy = jest.spyOn(db, 'query').mockImplementation((sql, options) => {
            statements.push(String(sql));
            return query(sql, options);
        });

        // Act
        try {
            await migration.up(db.getQueryInterface());
        } finally {
            spy.mockRestore();
        }

        // Assert
        expect(statements.filter((sql) => !/^\s*SELECT\b/i.test(sql))).toEqual([]);
        expect(await createTable()).toBe(before);
    });

    test('undoing it is refused while a row has a new action, and then gives back the old list', async () => {
        // Arrange
        const migrated = await createTable();
        expect(await log('zone_admin_invited')).toBeNull();

        // Act + Assert: refused, and nothing changes
        expect(() => sequelizeCli('db:migrate:undo', URL_, ['--name', ACTIONS])).toThrow(/1 row\(s\) with an invitation action/);
        expect(await actionType()).toBe(NEW);

        // Without the row it is undone, and done again gives the same table
        await db.query("DELETE FROM admin_action_logs WHERE action = 'zone_admin_invited'");
        sequelizeCli('db:migrate:undo', URL_, ['--name', ACTIONS]);
        expect(await actionType()).toBe(OLD);
        expect(await rows('SELECT action FROM admin_action_logs')).toEqual([{ action: 'status_changed' }]);
        sequelizeCli('db:migrate', URL_, ['--to', ACTIONS]);
        expect(await createTable()).toBe(migrated);
    }, 120000);
});
