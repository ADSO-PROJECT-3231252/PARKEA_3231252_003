const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const request = require('supertest');

// #376: the terms and the personal data policy (Ley 1581 de 2012). The
// database is replaced by spies on the models (tests/setup.js) and the
// emails by a fake.
jest.mock('../src/utils/mailer', () => ({
    enviarCorreoRecuperacion: jest.fn().mockResolvedValue(),
    enviarCorreoVerificacion: jest.fn().mockResolvedValue(),
}));
const { Usuario, Rol, EmailVerificationToken, TermsAcceptance, sequelize } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

const PASSWORD = 'Clave123*';

// Each request comes from its own IP so the attempt limits only apply in
// the tests about them
let nextIp = 1;
const send = (req) => req.set('X-Forwarded-For', `198.51.100.${nextIp++}`);
const post = (path, body) => send(request(app).post(path)).send(body);
const token = (payload = {}) => jwt.sign({ id: 'user-laura', email: 'laura@correo.test', rol: 'user', pv: 0, ...payload }, process.env.JWT_SECRET);
const withSession = (req, payload) => send(req).set('Authorization', `Bearer ${token(payload)}`);

const SIGN_UP = {
    fullName: 'Laura Gómez Ríos',
    email: 'laura@correo.test',
    password: PASSWORD,
    confirmPassword: PASSWORD,
    phone: '3001234567',
    documentType: 'CC',
    documentNumber: '1001',
    acceptTerms: true,
    termsVersion: TERMS_VERSION,
};

let passwordHash;
const TRANSACTION = { LOCK: { UPDATE: 'UPDATE' } };

beforeAll(async () => {
    passwordHash = await bcrypt.hash(PASSWORD, 4);
});

beforeEach(() => {
    // Runs the code of each transaction without a database
    jest.spyOn(sequelize, 'transaction').mockImplementation(async (work) => work(TRANSACTION));
    // #488: the history of the acceptances; by default no row is there yet
    jest.spyOn(TermsAcceptance, 'create').mockResolvedValue({});
    jest.spyOn(TermsAcceptance, 'count').mockResolvedValue(0);
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('Signing up asks for the terms (#376)', () => {
    let createUser;

    beforeEach(() => {
        jest.spyOn(Usuario, 'findOne').mockResolvedValue(null);
        jest.spyOn(Rol, 'findOne').mockResolvedValue({ id: 'role-user' });
        createUser = jest.spyOn(Usuario, 'create').mockImplementation(async (data) => ({ id: 'user-laura', ...data }));
        jest.spyOn(EmailVerificationToken, 'create').mockResolvedValue({});
        jest.spyOn(EmailVerificationToken, 'update').mockResolvedValue([0]);
    });

    test('with the checkbox and the current version, the account saves both and the date', async () => {
        // Arrange
        const before = Date.now();

        // Act
        const res = await post('/api/auth/register', SIGN_UP);

        // Assert
        expect(res.status).toBe(201);
        const saved = createUser.mock.calls[0][0];
        expect(saved.termsVersion).toBe(TERMS_VERSION);
        expect(saved.termsAcceptedAt).toBeInstanceOf(Date);
        expect(saved.termsAcceptedAt.getTime()).toBeGreaterThanOrEqual(before);
        expect(saved.termsAcceptedAt.getTime()).toBeLessThanOrEqual(Date.now());
        // #488: and the first row of its history, in the same transaction
        expect(TermsAcceptance.create.mock.calls).toEqual([[
            { userId: 'user-laura', termsVersion: TERMS_VERSION, acceptedAt: saved.termsAcceptedAt, guardianConsentAt: null },
            { transaction: TRANSACTION },
        ]]);
    });

    test.each([
        ['without the checkbox', undefined],
        ['with the checkbox unchecked', false],
        ['with the text "true"', 'true'],
        ['with the number 1', 1],
        ['with null', null],
    ])('%s answers 400 VALIDATION_ERROR on acceptTerms and creates nothing', async (name, acceptTerms) => {
        // Act
        const res = await post('/api/auth/register', { ...SIGN_UP, acceptTerms });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((error) => error.path)).toEqual(['acceptTerms']);
        expect(createUser).not.toHaveBeenCalled();
    });

    test.each([
        ['without the version', undefined],
        ['with an empty version', ''],
        ['with a version that is not text', 1],
    ])('%s answers 400 VALIDATION_ERROR on termsVersion and creates nothing', async (name, termsVersion) => {
        // Act
        const res = await post('/api/auth/register', { ...SIGN_UP, termsVersion });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors.map((error) => error.path)).toEqual(['termsVersion']);
        expect(createUser).not.toHaveBeenCalled();
    });

    test('with a version that is not the current one answers 409 TERMS_VERSION_OUTDATED and creates nothing', async () => {
        // Act
        const res = await post('/api/auth/register', { ...SIGN_UP, termsVersion: '0.9' });

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('TERMS_VERSION_OUTDATED');
        expect(createUser).not.toHaveBeenCalled();
        expect(TermsAcceptance.create).not.toHaveBeenCalled();
    });

    // #383: a network may get 20 sign-ups rejected for a taken email or
    // document every 15 minutes. These two use one IP each, as a class does.
    test('sign-ups with an old version do not count for the limit of conflicts of the network', async () => {
        // Arrange: more than the 20 conflicts a network may have
        const oldVersion = () => request(app).post('/api/auth/register')
            .set('X-Forwarded-For', '203.0.113.90').send({ ...SIGN_UP, termsVersion: '0.9' });
        for (let i = 0; i < 20; i++) await oldVersion();

        // Act
        const res = await oldVersion();

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('TERMS_VERSION_OUTDATED');
    });

    test('a taken email still counts: after 20, the network waits, also with an old version', async () => {
        // Arrange
        jest.spyOn(Usuario, 'findOne').mockResolvedValue({ id: 'user-otra', emailVerifiedAt: new Date() });
        const signUp = (body) => request(app).post('/api/auth/register').set('X-Forwarded-For', '203.0.113.91').send(body);
        const taken = [];
        for (let i = 0; i < 20; i++) taken.push((await signUp(SIGN_UP)).body.code);

        // Act
        const res = await signUp({ ...SIGN_UP, termsVersion: '0.9' });

        // Assert
        expect(taken).toEqual(Array(20).fill('EMAIL_ALREADY_REGISTERED'));
        expect(res.status).toBe(429);
        expect(res.body.code).toBe('TOO_MANY_REQUESTS');
    });

    test('a wrong field and an old version answer 400 first, with the field', async () => {
        // Act
        const res = await post('/api/auth/register', { ...SIGN_UP, phone: '123', termsVersion: '0.9' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors.map((error) => error.path)).toEqual(['phone']);
    });

    test.each([
        ['without it', undefined],
        ['with it unchecked', false],
        ['with the text "true"', 'true'],
    ])('TI %s: the authorization of the legal representative is required (Ley 1581, article 7)', async (name, guardianConsent) => {
        // Act
        const res = await post('/api/auth/register', { ...SIGN_UP, documentType: 'TI', guardianConsent });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors.map((error) => error.path)).toEqual(['guardianConsent']);
        expect(createUser).not.toHaveBeenCalled();
    });

    test('TI with the authorization of the legal representative saves its date, the same as the terms', async () => {
        // Act
        const res = await post('/api/auth/register', { ...SIGN_UP, documentType: 'TI', guardianConsent: true });

        // Assert
        expect(res.status).toBe(201);
        const saved = createUser.mock.calls[0][0];
        expect(saved.documentType).toBe('TI');
        expect(saved.guardianConsentAt).toBeInstanceOf(Date);
        // The same moment, so MySQL keeps the same second for both
        expect(saved.guardianConsentAt).toBe(saved.termsAcceptedAt);
        expect(TermsAcceptance.create.mock.calls[0][0].guardianConsentAt).toBe(saved.termsAcceptedAt);
    });

    test.each(['CC', 'CE', 'PASSPORT'])('%s does not need the authorization and saves none, even if it comes', async (documentType) => {
        // Act
        const res = await post('/api/auth/register', { ...SIGN_UP, documentType, guardianConsent: true });

        // Assert
        expect(res.status).toBe(201);
        expect(createUser.mock.calls[0][0]).toMatchObject({ documentType, guardianConsentAt: null });
    });
});

describe('Signing in says whether the account accepted the current terms (#376)', () => {
    // #481: a zone administrator, the role that both logins open a session for
    function account(changes) {
        jest.spyOn(Usuario, 'findOne').mockResolvedValue({
            id: 'user-laura', fullName: 'Laura Gómez', email: 'laura@correo.test', password: passwordHash,
            isActive: true, emailVerifiedAt: new Date(), passwordVersion: 0, role: { name: 'zone_admin' }, ...changes,
        });
    }

    test.each([
        ['/api/auth/login', 'user'],
        ['/api/auth/login-admin', 'admin'],
    ])('%s: an account with the current version gets termsAccepted true', async (path, session) => {
        // Arrange
        account({ termsVersion: TERMS_VERSION });

        // Act
        const res = await post(path, { email: 'laura@correo.test', password: PASSWORD });

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.user).toEqual({ id: 'user-laura', fullName: 'Laura Gómez', email: 'laura@correo.test', role: 'zone_admin', session, termsAccepted: true });
    });

    test.each([
        ['/api/auth/login', null],
        ['/api/auth/login-admin', null],
        ['/api/auth/login', '0.9'],
        ['/api/auth/login-admin', '0.9'],
    ])('%s: an account with version %s still signs in, with termsAccepted false', async (path, termsVersion) => {
        // Arrange
        account({ termsVersion });

        // Act
        const res = await post(path, { email: 'laura@correo.test', password: PASSWORD });

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.token).toEqual(expect.any(String));
        expect(res.body.user.termsAccepted).toBe(false);
    });
});

describe('An account without the current terms can only read its profile and accept them (#376)', () => {
    // What auth.middleware.js reads on every request
    function account(changes) {
        const saved = {
            id: 'user-laura', fullName: 'Laura Gómez', email: 'laura@correo.test', phone: '3001234567',
            documentType: 'CC', documentNumber: '1001', isActive: true, passwordVersion: 0, roleId: 'role-user',
            termsVersion: null, termsAcceptedAt: null, role: { name: 'user' }, ...changes,
        };
        jest.spyOn(Usuario, 'findByPk').mockResolvedValue(saved);
        return saved;
    }

    test.each([
        ['GET', '/api/vehicles', 'user'],
        ['GET', '/api/reservations', 'user'],
        ['PUT', '/api/users/me', 'user'],
        ['PUT', '/api/users/me/password', 'user'],
        ['GET', '/api/admin/users', 'admin'],
        ['GET', '/api/zones/all', 'admin'],
    ])('%s %s answers 403 TERMS_NOT_ACCEPTED', async (method, path, role) => {
        // Arrange
        account({ role: { name: role } });

        // Act
        const res = await withSession(request(app)[method.toLowerCase()](path), { rol: role }).send({});

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('TERMS_NOT_ACCEPTED');
    });

    test('an account that accepted an old version answers 403 TERMS_NOT_ACCEPTED too', async () => {
        // Arrange
        account({ termsVersion: '0.9', termsAcceptedAt: new Date() });

        // Act
        const res = await withSession(request(app).get('/api/vehicles'));

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('TERMS_NOT_ACCEPTED');
    });

    test('an account with the current version gets through', async () => {
        // Arrange
        account({ termsVersion: TERMS_VERSION, termsAcceptedAt: new Date() });

        // Act
        const res = await withSession(request(app).get('/api/users/me'));

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.user.termsAccepted).toBe(true);
    });

    test('a deactivated account is told it is deactivated, not about the terms', async () => {
        // Arrange
        account({ isActive: false });

        // Act
        const res = await withSession(request(app).get('/api/vehicles'));

        // Assert
        expect(res.body.code).toBe('ACCOUNT_DEACTIVATED');
    });

    test('a token from before a password change is told it is invalid, not about the terms', async () => {
        // Arrange
        account({ passwordVersion: 1 });

        // Act
        const res = await withSession(request(app).get('/api/vehicles'), { pv: 0 });

        // Assert
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('INVALID_TOKEN');
    });

    test('without a session the terms are never mentioned', async () => {
        // Act
        const res = await send(request(app).get('/api/users/me'));

        // Assert
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('NO_TOKEN');
    });

    test('GET /users/me answers with what the account accepted', async () => {
        // Arrange
        account({});

        // Act
        const res = await withSession(request(app).get('/api/users/me'));

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.user).toMatchObject({ termsAccepted: false, termsVersion: null, termsAcceptedAt: null });
    });

    describe('POST /users/me/terms', () => {
        let accept;

        beforeEach(() => {
            accept = jest.spyOn(Usuario, 'update').mockResolvedValue([1]);
        });

        test('locks the account, saves the current version and the date, and writes them in the history', async () => {
            // Arrange
            const saved = account({});
            const acceptedAt = new Date('2026-12-06T15:00:00.000Z');
            Usuario.findByPk
                .mockResolvedValueOnce(saved)
                .mockResolvedValueOnce(saved)
                .mockResolvedValueOnce({ termsVersion: TERMS_VERSION, termsAcceptedAt: acceptedAt });
            const before = Date.now();

            // Act
            const res = await withSession(request(app).post('/api/users/me/terms')).send({ termsVersion: TERMS_VERSION });

            // Assert
            expect(res.status).toBe(200);
            expect(res.body).toEqual({ termsAccepted: true, termsVersion: TERMS_VERSION, termsAcceptedAt: acceptedAt.toISOString() });
            // The account is read again, locked, before anything changes
            expect(Usuario.findByPk.mock.calls[1]).toEqual(['user-laura', expect.objectContaining({ transaction: TRANSACTION, lock: 'UPDATE' })]);
            expect(accept).toHaveBeenCalledTimes(1);
            const [changes, options] = accept.mock.calls[0];
            expect(changes.termsVersion).toBe(TERMS_VERSION);
            expect(changes.termsAcceptedAt.getTime()).toBeGreaterThanOrEqual(before);
            expect(options).toEqual({ where: { id: 'user-laura' }, transaction: TRANSACTION });
            // #488: the same date in the history, in the same transaction
            expect(TermsAcceptance.create.mock.calls).toEqual([[
                { userId: 'user-laura', termsVersion: TERMS_VERSION, acceptedAt: changes.termsAcceptedAt, guardianConsentAt: null },
                { transaction: TRANSACTION },
            ]]);
            expect(Usuario.findByPk.mock.invocationCallOrder[1]).toBeLessThan(accept.mock.invocationCallOrder[0]);
        });

        test('an account that already accepted the current version changes nothing and writes no row', async () => {
            // Arrange: another acceptance got the lock first
            const saved = account({});
            Usuario.findByPk
                .mockResolvedValueOnce(saved)
                .mockResolvedValueOnce({ ...saved, termsVersion: TERMS_VERSION, termsAcceptedAt: new Date() });

            // Act
            const res = await withSession(request(app).post('/api/users/me/terms')).send({ termsVersion: TERMS_VERSION });

            // Assert
            expect(res.status).toBe(200);
            expect(accept).not.toHaveBeenCalled();
            expect(TermsAcceptance.create).not.toHaveBeenCalled();
        });

        // #488: an acceptance saved in users by the API of v0.4 after the
        // migration copied the history
        test.each([
            ['an adult', null, null],
            ['a person with TI, with the declaration of that moment', 'same', 'same'],
            ['a person who turned 18, with an older declaration', new Date('2026-12-01T15:00:00.000Z'), null],
        ])('the last acceptance of %s that is not in the history is copied before the new one', async (_, guardian, expected) => {
            // Arrange
            const acceptedAt = new Date('2026-12-10T15:00:00.000Z');
            const guardianConsentAt = guardian === 'same' ? new Date(acceptedAt) : guardian;
            account({ termsVersion: '0.9', termsAcceptedAt: acceptedAt, guardianConsentAt });

            // Act
            const res = await withSession(request(app).post('/api/users/me/terms')).send({ termsVersion: TERMS_VERSION });

            // Assert
            expect(res.status).toBe(200);
            expect(TermsAcceptance.count).toHaveBeenCalledWith({
                where: { userId: 'user-laura', termsVersion: '0.9', acceptedAt }, transaction: TRANSACTION,
            });
            const [[old, options], [current]] = TermsAcceptance.create.mock.calls;
            expect(old).toEqual({ userId: 'user-laura', termsVersion: '0.9', acceptedAt, guardianConsentAt: expected ? guardianConsentAt : null });
            expect(options).toEqual({ transaction: TRANSACTION });
            expect(current.termsVersion).toBe(TERMS_VERSION);
            expect(TermsAcceptance.create.mock.invocationCallOrder[0]).toBeLessThan(accept.mock.invocationCallOrder[0]);
        });

        test('the last acceptance that is already in the history is not copied again', async () => {
            // Arrange
            account({ termsVersion: '0.9', termsAcceptedAt: new Date('2026-12-10T15:00:00.000Z') });
            TermsAcceptance.count.mockResolvedValue(1);

            // Act
            await withSession(request(app).post('/api/users/me/terms')).send({ termsVersion: TERMS_VERSION });

            // Assert
            expect(TermsAcceptance.create.mock.calls.map(([row]) => row.termsVersion)).toEqual([TERMS_VERSION]);
        });

        test('an account that never accepted looks for nothing to copy', async () => {
            // Arrange
            account({});

            // Act
            await withSession(request(app).post('/api/users/me/terms')).send({ termsVersion: TERMS_VERSION });

            // Assert
            expect(TermsAcceptance.count).not.toHaveBeenCalled();
            expect(TermsAcceptance.create).toHaveBeenCalledTimes(1);
        });

        test('an account with TI must declare the authorization of the legal representative', async () => {
            // Arrange
            account({ documentType: 'TI' });

            // Act
            const res = await withSession(request(app).post('/api/users/me/terms')).send({ termsVersion: TERMS_VERSION });

            // Assert
            expect(res.status).toBe(400);
            expect(res.body.errors.map((error) => error.path)).toEqual(['guardianConsent']);
            expect(accept).not.toHaveBeenCalled();
            expect(TermsAcceptance.create).not.toHaveBeenCalled();
        });

        test('an account with TI that declares it saves the date of the authorization with the terms', async () => {
            // Arrange
            account({ documentType: 'TI' });

            // Act
            const res = await withSession(request(app).post('/api/users/me/terms')).send({ termsVersion: TERMS_VERSION, guardianConsent: true });

            // Assert
            expect(res.status).toBe(200);
            const [changes] = accept.mock.calls[0];
            expect(changes.guardianConsentAt).toBeInstanceOf(Date);
            expect(changes.guardianConsentAt).toBe(changes.termsAcceptedAt);
            expect(TermsAcceptance.create.mock.calls[0][0].guardianConsentAt).toBe(changes.termsAcceptedAt);
        });

        test('an adult account saves no authorization, even if it comes', async () => {
            // Arrange
            account({});

            // Act
            await withSession(request(app).post('/api/users/me/terms')).send({ termsVersion: TERMS_VERSION, guardianConsent: true });

            // Assert
            expect(Object.keys(accept.mock.calls[0][0]).sort()).toEqual(['termsAcceptedAt', 'termsVersion']);
            expect(TermsAcceptance.create.mock.calls[0][0].guardianConsentAt).toBeNull();
        });

        test('an old version answers 409 TERMS_VERSION_OUTDATED and changes nothing', async () => {
            // Arrange
            account({});

            // Act
            const res = await withSession(request(app).post('/api/users/me/terms')).send({ termsVersion: '0.9' });

            // Assert
            expect(res.status).toBe(409);
            expect(res.body.code).toBe('TERMS_VERSION_OUTDATED');
            expect(accept).not.toHaveBeenCalled();
            expect(TermsAcceptance.create).not.toHaveBeenCalled();
        });

        test.each([
            ['without the version', {}],
            ['with a version that is not text', { termsVersion: ['1.0'] }],
        ])('%s answers 400 VALIDATION_ERROR and changes nothing', async (name, body) => {
            // Arrange
            account({});

            // Act
            const res = await withSession(request(app).post('/api/users/me/terms')).send(body);

            // Assert
            expect(res.status).toBe(400);
            expect(res.body.errors.map((error) => error.path)).toEqual(['termsVersion']);
            expect(accept).not.toHaveBeenCalled();
            expect(TermsAcceptance.create).not.toHaveBeenCalled();
        });

        test('without a session answers 401 and changes nothing', async () => {
            // Act
            const res = await send(request(app).post('/api/users/me/terms')).send({ termsVersion: TERMS_VERSION });

            // Assert
            expect(res.status).toBe(401);
            expect(accept).not.toHaveBeenCalled();
            expect(TermsAcceptance.create).not.toHaveBeenCalled();
        });

        test('a deactivated account cannot accept', async () => {
            // Arrange
            account({ isActive: false });

            // Act
            const res = await withSession(request(app).post('/api/users/me/terms')).send({ termsVersion: TERMS_VERSION });

            // Assert
            expect(res.body.code).toBe('ACCOUNT_DEACTIVATED');
            expect(accept).not.toHaveBeenCalled();
            expect(TermsAcceptance.create).not.toHaveBeenCalled();
        });
    });
});
