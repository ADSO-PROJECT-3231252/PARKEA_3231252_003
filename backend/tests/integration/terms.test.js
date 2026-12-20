// #376: the terms and the personal data policy against a real MySQL database:
// the migration on a database of its own with an account that already exists
// (as on the published site), the check of the database, the gate of the API,
// and two acceptances at the same time.
const request = require('supertest');
const { Sequelize } = require('sequelize');
const { sequelize, Usuario } = require('../../src/models');
const { TERMS_VERSION } = require('../../src/constants/terms');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');
const { app, createUser } = require('./helpers');

const MIGRATION = '20261202100000-add-terms-acceptance-to-users.js';
const CHECK_VIOLATED = 3819;

// The error number of a statement that must fail, or null if it worked
async function errnoOf(db, sql, replacements) {
    try {
        await db.query(sql, { replacements });
        return null;
    } catch (error) {
        return error.parent?.errno ?? error.original?.errno;
    }
}

describe('The migration of the terms on a database with an account (#376)', () => {
    // A database of its own, with another name that also ends in _test
    const url = new URL(testDatabaseUrl());
    url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_terms_test`;
    const URL_ = url.toString();
    let db;
    const rows = async (sql) => (await db.query(sql))[0];
    const usersTable = async () => (await rows('SHOW CREATE TABLE users'))[0]['Create Table'];

    beforeAll(async () => {
        for (const command of ['db:drop', 'db:create', 'db:migrate', 'db:seed:all']) {
            sequelizeCli(command, URL_);
        }
        db = new Sequelize(URL_, { logging: false });
    }, 120000);

    afterAll(async () => {
        await db?.close();
        sequelizeCli('db:drop', URL_);
    }, 60000);

    test('the accounts that existed have no terms, so they must accept them', async () => {
        // Assert: the administrator and the zone administrator (HU-32) of the seeders
        expect(await rows('SELECT terms_version, terms_accepted_at FROM users')).toEqual([
            { terms_version: null, terms_accepted_at: null },
            { terms_version: null, terms_accepted_at: null },
        ]);
    });

    test('the database refuses a version without its date and a date without its version', async () => {
        expect(await errnoOf(db, "UPDATE users SET terms_version = '1.0'")).toBe(CHECK_VIOLATED);
        expect(await errnoOf(db, 'UPDATE users SET terms_accepted_at = UTC_TIMESTAMP()')).toBe(CHECK_VIOLATED);
        expect(await errnoOf(db, "UPDATE users SET terms_version = '1.0', terms_accepted_at = UTC_TIMESTAMP()")).toBeNull();
    });

    test('undoing it leaves the table as before, and doing it again gives the same table', async () => {
        // Arrange
        const migrated = await usersTable();
        const accounts = await rows('SELECT COUNT(*) AS total FROM users');

        // Act
        sequelizeCli('db:migrate:undo', URL_, ['--name', MIGRATION]);
        const undone = await usersTable();
        sequelizeCli('db:migrate', URL_);

        // Assert
        expect(undone).not.toMatch(/terms_|guardian_consent/);
        expect(await usersTable()).toBe(migrated);
        expect(await rows('SELECT COUNT(*) AS total FROM users')).toEqual(accounts);
    }, 120000);

    test('up and down can run again after stopping halfway', async () => {
        // Arrange: as if up had stopped after the columns, before the check
        const migrated = await usersTable();
        sequelizeCli('db:migrate:undo', URL_, ['--name', MIGRATION]);
        await db.query('ALTER TABLE users ADD COLUMN terms_version VARCHAR(20) NULL, ADD COLUMN terms_accepted_at DATETIME NULL, ADD COLUMN guardian_consent_at DATETIME NULL');

        // Act
        sequelizeCli('db:migrate', URL_);

        // Assert
        expect(await usersTable()).toBe(migrated);

        // Arrange: as if down had stopped after removing the check
        await db.query('ALTER TABLE users DROP CHECK users_terms_version_with_date');

        // Act
        sequelizeCli('db:migrate:undo', URL_, ['--name', MIGRATION]);

        // Assert
        expect(await usersTable()).not.toMatch(/terms_|guardian_consent/);
        sequelizeCli('db:migrate', URL_);
        expect(await usersTable()).toBe(migrated);
    }, 120000);
});

describe('The gate of the terms through the API (#376)', () => {
    let cuenta;
    const vehicles = (token) => request(app).get('/api/vehicles').set('Authorization', `Bearer ${token}`);
    const accept = (token, termsVersion = TERMS_VERSION) => request(app)
        .post('/api/users/me/terms').set('Authorization', `Bearer ${token}`).send({ termsVersion });

    beforeEach(async () => {
        // An account from before the terms
        cuenta = await createUser();
        await cuenta.usuario.update({ termsVersion: null, termsAcceptedAt: null });
    });

    test('an account without the terms gets 403 until it accepts them, then it gets through', async () => {
        // Act + Assert
        expect((await vehicles(cuenta.token)).body.code).toBe('TERMS_NOT_ACCEPTED');
        // MySQL keeps whole seconds
        const before = Math.floor(Date.now() / 1000) * 1000;
        const res = await accept(cuenta.token);
        const acceptedAt = new Date(res.body.termsAcceptedAt).getTime();
        expect(acceptedAt).toBeGreaterThanOrEqual(before);
        expect(acceptedAt).toBeLessThanOrEqual(Date.now());
        expect(res.status).toBe(200);
        expect(res.body.termsAccepted).toBe(true);
        expect((await vehicles(cuenta.token)).status).toBe(200);

        const saved = await Usuario.findByPk(cuenta.usuario.id);
        expect(saved.termsVersion).toBe(TERMS_VERSION);
        expect(saved.termsAcceptedAt).toEqual(new Date(res.body.termsAcceptedAt));
    });

    test('an account with TI saves the authorization of the legal representative with the same date', async () => {
        // Arrange
        await cuenta.usuario.update({ documentType: 'TI' });

        // Act + Assert
        expect((await accept(cuenta.token)).status).toBe(400);
        const res = await request(app).post('/api/users/me/terms').set('Authorization', `Bearer ${cuenta.token}`)
            .send({ termsVersion: TERMS_VERSION, guardianConsent: true });
        expect(res.status).toBe(200);
        const [[row]] = await sequelize.query('SELECT terms_accepted_at, guardian_consent_at FROM users WHERE id = ?', { replacements: [cuenta.usuario.id] });
        expect(row.guardian_consent_at).toEqual(row.terms_accepted_at);
        expect(res.body.guardianConsentAt).toBe(res.body.termsAcceptedAt);
    });

    test('an old version changes nothing', async () => {
        // Act
        const res = await accept(cuenta.token, '0.9');

        // Assert
        expect(res.status).toBe(409);
        const saved = await Usuario.findByPk(cuenta.usuario.id);
        expect([saved.termsVersion, saved.termsAcceptedAt]).toEqual([null, null]);
    });

    test('two acceptances at the same time both answer 200 and keep the same date', async () => {
        // Act
        const results = await Promise.all([accept(cuenta.token), accept(cuenta.token), accept(cuenta.token)]);

        // Assert
        expect(results.map((res) => res.status)).toEqual([200, 200, 200]);
        const dates = new Set(results.map((res) => res.body.termsAcceptedAt));
        expect(dates.size).toBe(1);
    });

    test('accepting again keeps the date of the first time', async () => {
        // Arrange
        const first = await accept(cuenta.token);
        await sequelize.query('DO SLEEP(1.1)');

        // Act
        const again = await accept(cuenta.token);

        // Assert
        expect(again.body.termsAcceptedAt).toBe(first.body.termsAcceptedAt);
    });
});
