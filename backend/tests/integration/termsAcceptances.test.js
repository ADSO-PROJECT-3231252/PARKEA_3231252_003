// #488: the history of the acceptances of the terms (terms_acceptances)
// against a real MySQL database: the migration that copies the acceptances
// that users already has, and the rules of the table.
const { Sequelize } = require('sequelize');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');

const MIGRATION = '20261218100000-create-terms-acceptances.js';
const PREVIOUS = '20261215100000-create-pqrs.js';
const CHECK_VIOLATED = 3819;
const NO_PARENT_ROW = 1452;

// The error number of a statement that must fail, or null if it worked
async function errnoOf(db, sql, replacements) {
    try {
        await db.query(sql, { replacements });
        return null;
    } catch (error) {
        return error.parent?.errno ?? error.original?.errno;
    }
}

describe('The migration of the history on a database with accounts (#488)', () => {
    // A database of its own, with another name that also ends in _test. One
    // connection, so the temporary table of clone() is always there.
    const url = new URL(testDatabaseUrl());
    url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_terms_history_test`;
    const URL_ = url.toString();
    let db;
    const rows = async (sql, replacements) => (await db.query(sql, { replacements }))[0];
    const history = () => rows(`
        SELECT u.email, h.terms_version AS version,
            DATE_FORMAT(h.accepted_at, '%Y-%m-%d %H:%i:%s') AS acceptedAt,
            DATE_FORMAT(h.guardian_consent_at, '%Y-%m-%d %H:%i:%s') AS guardianConsentAt
        FROM terms_acceptances h JOIN users u ON u.id = h.user_id ORDER BY h.accepted_at
    `);
    const stagingTables = () => rows("SHOW TABLES LIKE 'terms\\_acceptances\\_stage%'");
    const usersTable = () => rows('SELECT * FROM users ORDER BY id');

    // Another account like the one of `email`, with its own id, email and document
    async function clone(email, newEmail, documentNumber) {
        await db.query('DROP TEMPORARY TABLE IF EXISTS account_copy');
        await db.query('CREATE TEMPORARY TABLE account_copy SELECT * FROM users WHERE email = ?', { replacements: [email] });
        await db.query('UPDATE account_copy SET id = UUID(), email = ?, document_number = ?', { replacements: [newEmail, documentNumber] });
        await db.query('INSERT INTO users SELECT * FROM account_copy');
    }

    // What each kind of account accepted with the terms of #376
    const terms = (email, version, acceptedAt, guardianConsentAt = null) => db.query(
        'UPDATE users SET terms_version = ?, terms_accepted_at = ?, guardian_consent_at = ? WHERE email = ?',
        { replacements: [version, acceptedAt, guardianConsentAt, email] }
    );

    beforeAll(async () => {
        sequelizeCli('db:drop', URL_);
        sequelizeCli('db:create', URL_);
        sequelizeCli('db:migrate', URL_, ['--to', PREVIOUS]);
        sequelizeCli('db:seed:all', URL_);
        db = new Sequelize(URL_, { logging: false, pool: { max: 1 } });
        const [{ email: seeded }] = await rows('SELECT email FROM users ORDER BY email LIMIT 1');
        await clone(seeded, 'adulta@correo.test', '9000000001');
        await clone(seeded, 'menor@correo.test', '9000000002');
        await clone(seeded, 'cumplio18@correo.test', '9000000003');
        await clone(seeded, 'sinterminos@correo.test', '9000000004');
        await terms('adulta@correo.test', '1.0', '2026-12-10 10:00:00');
        // A person with TI: the declaration of the legal representative at the same moment
        await terms('menor@correo.test', '1.0', '2026-12-11 09:30:00', '2026-12-11 09:30:00');
        // A person who turned 18 and accepted again: the declaration is older
        await terms('cumplio18@correo.test', '1.0', '2026-12-12 08:00:00', '2026-12-05 07:00:00');
        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);
    }, 180000);

    afterAll(async () => {
        await db?.close();
        sequelizeCli('db:drop', URL_);
    }, 60000);

    test('it copies one row for each account with terms, with the declaration only when it is the same moment', async () => {
        // Assert
        expect(await history()).toEqual([
            { email: 'adulta@correo.test', version: '1.0', acceptedAt: '2026-12-10 10:00:00', guardianConsentAt: null },
            { email: 'menor@correo.test', version: '1.0', acceptedAt: '2026-12-11 09:30:00', guardianConsentAt: '2026-12-11 09:30:00' },
            { email: 'cumplio18@correo.test', version: '1.0', acceptedAt: '2026-12-12 08:00:00', guardianConsentAt: null },
        ]);
        const ids = (await rows('SELECT id FROM terms_acceptances')).map((row) => row.id);
        expect(new Set(ids).size).toBe(3);
        ids.forEach((id) => expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/));
        expect(await stagingTables()).toEqual([]);
    });

    test('undoing it drops the table and leaves users as it was, and doing it again copies the same acceptances', async () => {
        // Arrange
        const table = (await rows('SHOW CREATE TABLE terms_acceptances'))[0]['Create Table'];
        const copied = await history();
        const users = await usersTable();

        // Act
        sequelizeCli('db:migrate:undo', URL_, ['--name', MIGRATION]);
        const undone = await rows("SHOW TABLES LIKE 'terms\\_acceptances'");
        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);

        // Assert
        expect(undone).toEqual([]);
        expect(await usersTable()).toEqual(users);
        expect((await rows('SHOW CREATE TABLE terms_acceptances'))[0]['Create Table']).toBe(table);
        expect(await history()).toEqual(copied);
    }, 120000);

    test('with a table of that name already there, it stops and changes nothing', async () => {
        // Arrange
        sequelizeCli('db:migrate:undo', URL_, ['--name', MIGRATION]);
        await db.query('CREATE TABLE terms_acceptances (id INT PRIMARY KEY)');

        // Act + Assert
        expect(() => sequelizeCli('db:migrate', URL_, ['--to', MIGRATION])).toThrow(
            'The terms_acceptances table already exists. Check its schema before migrating.'
        );
        expect((await rows('SHOW CREATE TABLE terms_acceptances'))[0]['Create Table']).toMatch(/`id` int NOT NULL/);
        expect(await stagingTables()).toEqual([]);

        await db.query('DROP TABLE terms_acceptances');
        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);
        expect(await history()).toHaveLength(3);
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
        expect(await rows("SHOW TABLES LIKE 'terms\\_acceptances'")).toEqual([]);

        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);
        expect(await history()).toHaveLength(3);
    }, 120000);

    test('a staging table left by a run that stopped halfway is removed, and the table is built', async () => {
        // Arrange: as if the process had died after adding the check to its staging table
        sequelizeCli('db:migrate:undo', URL_, ['--name', MIGRATION]);
        await db.query(`
            CREATE TABLE terms_acceptances_stage_0123456789abcdef0123456789abcdef (
                id INT PRIMARY KEY, accepted_at DATETIME, guardian_consent_at DATETIME,
                CONSTRAINT terms_acceptances_guardian_with_acceptance CHECK (guardian_consent_at IS NULL OR guardian_consent_at = accepted_at)
            )
        `);

        // Act
        sequelizeCli('db:migrate', URL_, ['--to', MIGRATION]);

        // Assert
        expect(await stagingTables()).toEqual([]);
        expect(await history()).toHaveLength(3);
    }, 120000);

    test('the database refuses a declaration that is not of its acceptance, and an acceptance of no account', async () => {
        // Arrange
        const [{ id: userId }] = await rows("SELECT id FROM users WHERE email = 'sinterminos@correo.test'");
        const insert = (guardianConsentAt, user = userId) => errnoOf(db, `
            INSERT INTO terms_acceptances (id, user_id, terms_version, accepted_at, guardian_consent_at)
            VALUES (UUID(), ?, '1.0', '2026-12-13 10:00:00', ?)
        `, [user, guardianConsentAt]);

        // Act + Assert
        expect(await insert('2026-12-13 09:00:00')).toBe(CHECK_VIOLATED);
        expect(await insert(null, '00000000-0000-4000-8000-000000000000')).toBe(NO_PARENT_ROW);
        expect(await insert('2026-12-13 10:00:00')).toBeNull();
        expect(await insert(null)).toBeNull();
    });

    test('the history of an account is read with its index', async () => {
        // Act
        const [plan] = await rows(`
            EXPLAIN SELECT * FROM terms_acceptances WHERE user_id = '00000000-0000-4000-8000-000000000000' ORDER BY accepted_at
        `);

        // Assert
        expect(plan.key).toBe('terms_acceptances_user_accepted');
    });

    test('an account that is deleted takes its acceptances with it', async () => {
        // Act
        await db.query("DELETE FROM users WHERE email = 'adulta@correo.test'");

        // Assert
        expect((await history()).map((row) => row.email)).not.toContain('adulta@correo.test');
    });
});
