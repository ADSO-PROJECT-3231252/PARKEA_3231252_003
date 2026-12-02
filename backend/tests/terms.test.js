const bcrypt = require('bcrypt');
const request = require('supertest');

// #376: the terms and the personal data policy (Ley 1581 de 2012). The
// database is replaced by spies on the models (tests/setup.js) and the
// emails by a fake.
jest.mock('../src/utils/mailer', () => ({
    enviarCorreoRecuperacion: jest.fn().mockResolvedValue(),
    enviarCorreoVerificacion: jest.fn().mockResolvedValue(),
}));
const { Usuario, Rol, EmailVerificationToken, sequelize } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

const PASSWORD = 'Clave123*';

// Each request comes from its own IP so the attempt limits only apply in
// the tests about them
let nextIp = 1;
const send = (req) => req.set('X-Forwarded-For', `198.51.100.${nextIp++}`);
const post = (path, body) => send(request(app).post(path)).send(body);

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

beforeAll(async () => {
    passwordHash = await bcrypt.hash(PASSWORD, 4);
});

beforeEach(() => {
    // Runs the code of each transaction without a database
    jest.spyOn(sequelize, 'transaction').mockImplementation(async (work) => work({ LOCK: { UPDATE: 'UPDATE' } }));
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
        expect(Math.abs(saved.guardianConsentAt - saved.termsAcceptedAt)).toBeLessThan(1000);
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
    function account(changes) {
        jest.spyOn(Usuario, 'findOne').mockResolvedValue({
            id: 'user-laura', fullName: 'Laura Gómez', email: 'laura@correo.test', password: passwordHash,
            isActive: true, emailVerifiedAt: new Date(), passwordVersion: 0, role: { name: 'admin' }, ...changes,
        });
    }

    test.each(['/api/auth/login', '/api/auth/login-admin'])('%s: an account with the current version gets termsAccepted true', async (path) => {
        // Arrange
        account({ termsVersion: TERMS_VERSION });

        // Act
        const res = await post(path, { email: 'laura@correo.test', password: PASSWORD });

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.user).toEqual({ id: 'user-laura', fullName: 'Laura Gómez', email: 'laura@correo.test', role: 'admin', termsAccepted: true });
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
