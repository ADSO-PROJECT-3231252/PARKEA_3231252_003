// #481: each login opens its own kind of session, and each group of routes
// needs its kind, against a real MySQL database. A zone administrator has a
// user session (to reserve, pay and keep their vehicles) and an administrator
// session (for their zones) with the same account.
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Usuario, Rol, Reserva } = require('../../src/models');
const { createSessionToken } = require('../../src/utils/sessionToken');
const { app, inMinutes, unique, createUser, createZone, reserve } = require('./helpers');

const PASSWORD = 'Clave123*';
let passwordHash;
const roleId = async (name) => (await Rol.findOne({ where: { name } })).id;
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
// The tries that fail count by account and by network (rateLimit.js): each
// sign-in of these tests comes from a network of its own
const fromNewNetwork = (req) => req.set('X-Forwarded-For', `10.81.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`);

// An account of `role` (with a car, from createUser) whose password is PASSWORD
async function account(role, changes = {}) {
    const cuenta = await createUser();
    await cuenta.usuario.update({ roleId: await roleId(role), password: passwordHash, ...changes });
    return cuenta;
}

const signIn = (path, email, password = PASSWORD) => fromNewNetwork(request(app).post(path)).send({ email, password });
// A token as the API issues it, with its kind of session, or one from before
// #481 without it (session undefined)
const tokenOf = (cuenta, role, session) => (session
    ? createSessionToken(cuenta.usuario, role, session)
    : jwt.sign({ id: cuenta.usuario.id, email: cuenta.usuario.email, rol: role, pv: cuenta.usuario.passwordVersion }, process.env.JWT_SECRET));

beforeAll(async () => {
    passwordHash = await bcrypt.hash(PASSWORD, 10);
});

describe('Each login opens its own kind of session (#481, HU-32 AC-02 and AC-03)', () => {
    test.each([
        ['user', '/api/auth/login', 'user'],
        ['zone_admin', '/api/auth/login', 'user'],
        ['zone_admin', '/api/auth/login-admin', 'admin'],
        ['admin', '/api/auth/login-admin', 'admin'],
    ])('a %s on %s gets a %s session', async (role, path, session) => {
        // Arrange
        const cuenta = await account(role);

        // Act
        const res = await signIn(path, cuenta.usuario.email);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.user).toEqual({
            id: cuenta.usuario.id,
            fullName: cuenta.usuario.fullName,
            email: cuenta.usuario.email,
            role,
            session,
            termsAccepted: true,
        });
        expect(jwt.decode(res.body.token)).toMatchObject({ id: cuenta.usuario.id, rol: role, session });
    });

    test.each([
        ['admin', '/api/auth/login', 'USE_ADMIN_LOGIN', 'This account signs in on the administrator login'],
        ['user', '/api/auth/login-admin', 'NOT_ADMIN_ACCOUNT', 'This account does not have administrator privileges'],
    ])('a %s on %s gets 403 %s, and no token', async (role, path, code, message) => {
        // Arrange
        const cuenta = await account(role);

        // Act
        const res = await signIn(path, cuenta.usuario.email);

        // Assert
        expect(res.status).toBe(403);
        expect(res.body).toEqual({ code, message });
    });

    test.each([
        ['user', '/api/auth/login'], ['user', '/api/auth/login-admin'],
        ['zone_admin', '/api/auth/login'], ['zone_admin', '/api/auth/login-admin'],
        ['admin', '/api/auth/login'], ['admin', '/api/auth/login-admin'],
    ])('a %s with a wrong password on %s gets only 401 INVALID_CREDENTIALS', async (role, path) => {
        // Arrange
        const cuenta = await account(role);

        // Act
        const res = await signIn(path, cuenta.usuario.email, 'Otra123*');

        // Assert
        expect(res.status).toBe(401);
        expect(res.body).toEqual({ code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' });
    });

    test.each([
        ['deactivated', { isActive: false }, 'ACCOUNT_DEACTIVATED'],
        ['without a verified email', { emailVerifiedAt: null }, 'EMAIL_NOT_VERIFIED'],
    ])('the role is checked at the end: an admin %s gets %s on the user login', async (_, changes, code) => {
        // Arrange
        const cuenta = await account('admin', changes);

        // Act
        const res = await signIn('/api/auth/login', cuenta.usuario.email);

        // Assert
        expect([res.status, res.body.code]).toEqual([403, code]);
    });
});

describe('Each group of routes needs its kind of session (#481)', () => {
    const ROUTES = {
        reservations: ['get', '/api/reservations'],
        payments: ['post', '/api/payments/00000000-0000-4000-8000-000000000000'],
        vehicles: ['get', '/api/vehicles'],
        zones: ['get', '/api/zones/all'],
        editZone: ['put', '/api/zones/00000000-0000-4000-8000-000000000000'],
        toggleZone: ['patch', '/api/zones/00000000-0000-4000-8000-000000000000/toggle'],
        newZone: ['post', '/api/zones'],
        admin: ['get', '/api/admin/users'],
    };
    const call = (token, [method, path]) => request(app)[method](path).set(bearer(token)).send({ paymentMethod: 'pse' });
    const OK = 'OK';
    // What each group answers: OK, or the code of the 403. The payment of a
    // reservation that does not exist answers 404 once the session passes,
    // and the zone routes with an empty body answer 400.
    const PASSES = { reservations: 200, payments: 404, vehicles: 200, zones: 200, editZone: 400, toggleZone: 400, newZone: 400, admin: 200 };

    test.each([
        ['user', 'user', { reservations: OK, payments: OK, vehicles: OK, zones: 'FORBIDDEN_ROLE', newZone: 'FORBIDDEN_ROLE', admin: 'FORBIDDEN_ROLE' }],
        ['zone_admin', 'user', { reservations: OK, payments: OK, vehicles: OK, zones: 'WRONG_SESSION', newZone: 'FORBIDDEN_ROLE', admin: 'FORBIDDEN_ROLE' }],
        ['zone_admin', 'admin', { reservations: 'WRONG_SESSION', payments: 'WRONG_SESSION', vehicles: 'WRONG_SESSION', zones: OK, newZone: 'FORBIDDEN_ROLE', admin: 'FORBIDDEN_ROLE' }],
        ['admin', 'admin', { reservations: 'FORBIDDEN_ROLE', payments: 'FORBIDDEN_ROLE', vehicles: 'FORBIDDEN_ROLE', zones: OK, newZone: OK, admin: OK }],
        // A zone administrator turned into a user, with the administrator session they had
        ['user', 'admin', { reservations: 'WRONG_SESSION', payments: 'WRONG_SESSION', vehicles: 'WRONG_SESSION', zones: 'FORBIDDEN_ROLE', newZone: 'FORBIDDEN_ROLE', admin: 'FORBIDDEN_ROLE' }],
        // A user made administrator, with the user session they had
        ['admin', 'user', { reservations: 'FORBIDDEN_ROLE', payments: 'FORBIDDEN_ROLE', vehicles: 'FORBIDDEN_ROLE', zones: 'WRONG_SESSION', newZone: 'WRONG_SESSION', admin: 'WRONG_SESSION' }],
        // Tokens from before #481: the session comes from the role
        ['user', undefined, { reservations: OK, payments: OK, vehicles: OK, zones: 'FORBIDDEN_ROLE', newZone: 'FORBIDDEN_ROLE', admin: 'FORBIDDEN_ROLE' }],
        ['zone_admin', undefined, { reservations: OK, payments: OK, vehicles: OK, zones: 'WRONG_SESSION', newZone: 'FORBIDDEN_ROLE', admin: 'FORBIDDEN_ROLE' }],
        ['admin', undefined, { reservations: 'FORBIDDEN_ROLE', payments: 'FORBIDDEN_ROLE', vehicles: 'FORBIDDEN_ROLE', zones: OK, newZone: OK, admin: OK }],
    ])('a %s with a %s session', async (role, session, expected) => {
        // Arrange
        const cuenta = await account(role);
        const token = tokenOf(cuenta, role, session);

        // Act
        const answers = {};
        for (const [group, route] of Object.entries(ROUTES)) {
            const res = await call(token, route);
            answers[group] = res.status === PASSES[group] ? OK : `${res.status} ${res.body.code}`;
        }

        // Assert: editing and turning on or off a zone answer like GET /zones/all
        const all = { ...expected, editZone: expected.zones, toggleZone: expected.zones };
        const wanted = Object.fromEntries(Object.entries(all).map(([group, code]) => [group, code === OK ? OK : `403 ${code}`]));
        expect(answers).toEqual(wanted);
    });

    test.each([
        ['user', 'user', 'user'],
        ['zone_admin', 'user', 'user'],
        ['zone_admin', 'admin', 'admin'],
        ['admin', 'admin', 'admin'],
        ['user', undefined, 'user'],
        ['zone_admin', undefined, 'user'],
        ['admin', undefined, 'admin'],
    ])('the profile works for a %s with a %s session, and says the role and the session', async (role, session, expectedSession) => {
        // Arrange
        const cuenta = await account(role);
        const token = tokenOf(cuenta, role, session);

        // Act
        const perfil = await request(app).get('/api/users/me').set(bearer(token));
        const editado = await request(app).put('/api/users/me').set(bearer(token)).send({ fullName: 'Laura Gómez', phone: '3001234567' });

        // Assert
        expect(perfil.status).toBe(200);
        expect(perfil.body.user).toMatchObject({ id: cuenta.usuario.id, role, session: expectedSession });
        expect(editado.status).toBe(200);
    });

    test('a token from before #481 takes the session of the role the account has now', async () => {
        // Arrange: signed in as a user, and made administrator later
        const cuenta = await account('admin');
        const token = tokenOf(cuenta, 'user', undefined);

        // Act
        const res = await request(app).get('/api/users/me').set(bearer(token));

        // Assert
        expect(res.body.user).toMatchObject({ role: 'admin', session: 'admin' });
    });

    test('a token with another kind of session answers 401 INVALID_TOKEN', async () => {
        // Arrange
        const cuenta = await account('admin');
        const token = jwt.sign({ id: cuenta.usuario.id, rol: 'admin', session: 'root', pv: 0 }, process.env.JWT_SECRET);

        // Act
        const res = await request(app).get('/api/users/me').set(bearer(token));

        // Assert
        expect(res.status).toBe(401);
        expect(res.body).toEqual({ code: 'INVALID_TOKEN', message: 'Invalid or expired token' });
    });

    test.each([
        ['zone_admin', 'admin'],
        ['zone_admin', 'user'],
        ['user', undefined],
    ])('changing the password keeps the kind of session of a %s with a %s session', async (role, session) => {
        // Arrange
        const cuenta = await account(role);
        const token = tokenOf(cuenta, role, session);

        // Act
        const res = await request(app)
            .put('/api/users/me/password')
            .set(bearer(token))
            .send({ currentPassword: PASSWORD, newPassword: 'Nueva123*', confirmNewPassword: 'Nueva123*' });

        // Assert
        expect(res.status).toBe(200);
        expect(jwt.decode(res.body.token)).toMatchObject({ id: cuenta.usuario.id, rol: role, session: session ?? 'user', pv: 1 });
    });
});

describe('A zone administrator in a user session is a user (#481, HU-32 AC-04)', () => {
    test('they sign in on the user login, edit their car, reserve and pay', async () => {
        // Arrange
        const zona = await createZone(2);
        const cuenta = await account('zone_admin');
        const login = await signIn('/api/auth/login', cuenta.usuario.email);
        const conSesion = { ...cuenta, token: login.body.token };

        // Act
        const editado = await request(app)
            .put(`/api/vehicles/${cuenta.vehiculo.id}`)
            .set(bearer(conSesion.token))
            .send({ model: `CX ${unique().slice(0, 3)}`, color: 'Azul' });
        const reserva = await reserve(conSesion, zona, inMinutes(60), inMinutes(120));
        const pago = await request(app)
            .post(`/api/payments/${reserva.body.reservation?.id}`)
            .set(bearer(conSesion.token))
            .send({ paymentMethod: 'pse' });

        // Assert
        expect(login.body.user.session).toBe('user');
        expect(editado.status).toBe(200);
        expect(reserva.status).toBe(201);
        expect(pago.status).toBe(201);
        expect((await Reserva.findByPk(reserva.body.reservation.id)).status).toBe('Active');
        expect((await Usuario.findByPk(cuenta.usuario.id)).roleId).toBe(await roleId('zone_admin'));
    });
});
