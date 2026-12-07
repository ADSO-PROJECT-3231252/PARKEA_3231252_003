const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Usuario, Rol, Reserva, sequelize } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

// #378: an unexpected error of these routes goes to the central
// handler of app.js, which answers the same 500 as every other route and
// writes the method and the path first in the log. The database is replaced
// by spies.
const RESERVATION_ID = '44444444-4444-4444-8444-444444444444';
const PASSWORD = 'Clave123*';
const ACCOUNT = { id: 'user-laura', isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, roleId: 'role-user', documentType: 'CC', role: { name: 'user' } };
const token = jwt.sign({ id: 'user-laura', email: 'laura@correo.test', rol: 'user', pv: 0 }, process.env.JWT_SECRET);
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
const CREDENTIALS = { email: 'laura@correo.test', password: PASSWORD };

// Each request comes from its own network, so no attempt limit applies
let nextIp = 1;
const from = (req) => req.set('X-Forwarded-For', `198.51.100.${nextIp++}`);
const withSession = (req) => from(req).set('Authorization', `Bearer ${token}`);

const lostConnection = () => new Error('Connection lost: The server closed the connection.');

// The session of the account works, and the transaction of a payment opens
function signedInPayment() {
    jest.spyOn(Usuario, 'findByPk').mockResolvedValue(ACCOUNT);
    jest.spyOn(sequelize, 'transaction').mockResolvedValue({ LOCK: { UPDATE: 'UPDATE' }, commit: jest.fn(), rollback: jest.fn() });
    jest.spyOn(Reserva, 'findByPk').mockRejectedValue(lostConnection());
}

let logged;

beforeEach(() => {
    logged = [];
    jest.spyOn(console, 'error').mockImplementation((...parts) => logged.push(parts.join(' ')));
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('An unexpected error goes to the central handler (#378)', () => {
    test.each([
        ['the sign-up', 'POST /api/auth/register',
            () => jest.spyOn(Usuario, 'findOne').mockRejectedValue(lostConnection()),
            () => from(request(app).post('/api/auth/register')).send(SIGN_UP)],
        ['the sign-in', 'POST /api/auth/login',
            () => jest.spyOn(Usuario, 'findOne').mockRejectedValue(lostConnection()),
            () => from(request(app).post('/api/auth/login')).send(CREDENTIALS)],
        ['the sign-in of administrators', 'POST /api/auth/login-admin',
            () => jest.spyOn(Usuario, 'findOne').mockRejectedValue(lostConnection()),
            () => from(request(app).post('/api/auth/login-admin')).send(CREDENTIALS)],
        ['a payment', `POST /api/payments/${RESERVATION_ID}`,
            signedInPayment,
            () => withSession(request(app).post(`/api/payments/${RESERVATION_ID}`)).send({ paymentMethod: 'pse' })],
        ['the payment of a balance', `POST /api/payments/${RESERVATION_ID}/balance`,
            signedInPayment,
            () => withSession(request(app).post(`/api/payments/${RESERVATION_ID}/balance`)).send({ paymentMethod: 'pse' })],
        ['the check of the session', 'GET /api/vehicles',
            () => jest.spyOn(Usuario, 'findByPk').mockRejectedValue(lostConnection()),
            () => withSession(request(app).get('/api/vehicles'))],
    ])('%s answers the same 500 as every route, and the log starts with %s', async (name, where, arrange, send) => {
        // Arrange
        arrange();

        // Act
        const res = await send();

        // Assert
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ code: 'INTERNAL_ERROR', message: 'Internal server error' });
        expect(logged).toHaveLength(1);
        expect(logged[0].split('\n').slice(0, 2)).toEqual([where, 'Error: Connection lost: The server closed the connection.']);
    });

    test('the log has the path without the query string, and nothing of the body', async () => {
        // Arrange
        jest.spyOn(Usuario, 'findOne').mockRejectedValue(lostConnection());

        // Act
        await from(request(app).post('/api/auth/login?token=secret-of-the-link')).send(CREDENTIALS);

        // Assert
        expect(logged[0].split('\n')[0]).toBe('POST /api/auth/login');
        expect(logged.join('\n')).not.toMatch(/secret-of-the-link|laura@correo\.test|Clave123/);
    });
});

describe('A 5xx with its own answer is logged too (#378)', () => {
    test('the sign-up without the role "user" keeps its 500 ROLE_NOT_CONFIGURED and logs where it happened', async () => {
        // Arrange: no account has the email or the document, and the seeders did not run
        jest.spyOn(Usuario, 'findOne').mockResolvedValue(null);
        jest.spyOn(Rol, 'findOne').mockResolvedValue(null);

        // Act
        const res = await from(request(app).post('/api/auth/register?ref=private-text')).send(SIGN_UP);

        // Assert
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ code: 'ROLE_NOT_CONFIGURED', message: 'Default role not configured. Run the roles seed.' });
        expect(logged).toEqual(['POST /api/auth/register\nThe role "user" does not exist: run the seeders (npm run db:seed)']);
    });
});
