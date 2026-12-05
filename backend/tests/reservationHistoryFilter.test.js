const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Usuario, Reserva } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

// #378: the history of a user (HU-18) only accepts the statuses it has, or
// All. Another one answered 200 with an empty list, as if the user had no
// reservations with it. The database is replaced by spies.
const USER_ID = '11111111-1111-4111-8111-111111111111';
const token = jwt.sign({ id: USER_ID, email: 'laura@correo.test', rol: 'user' }, process.env.JWT_SECRET);
const history = (query) => request(app).get('/api/reservations').query(query).set('Authorization', `Bearer ${token}`);

let findAndCountAll;

beforeEach(() => {
    // The session of the user (auth middleware)
    jest.spyOn(Usuario, 'findByPk').mockResolvedValue({ id: USER_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, roleId: 'role-user', role: { name: 'user' } });
    findAndCountAll = jest.spyOn(Reserva, 'findAndCountAll').mockResolvedValue({ count: 0, rows: [] });
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('The status filter of GET /reservations (#378)', () => {
    test.each([
        ['without a status', {}],
        ['with All', { status: 'All' }],
    ])('%s it lists every reservation of the user', async (name, query) => {
        // Act
        const res = await history(query);

        // Assert
        expect(res.status).toBe(200);
        expect(findAndCountAll.mock.calls[0][0].where).toEqual({ userId: USER_ID });
    });

    test.each(['Pending', 'Active', 'Finished', 'Cancelled', 'Expired'])('with %s it lists only that status', async (status) => {
        // Act
        const res = await history({ status });

        // Assert
        expect(res.status).toBe(200);
        expect(findAndCountAll.mock.calls[0][0].where).toEqual({ userId: USER_ID, status });
    });

    test.each([
        ['an unknown status', 'status=Bogus'],
        ['a status in small letters', 'status=active'],
        ['an empty status', 'status='],
        ['two statuses', 'status=Active&status=Finished'],
    ])('%s answers 400 VALIDATION_ERROR and reads nothing', async (name, query) => {
        // Act
        const res = await request(app).get(`/api/reservations?${query}`).set('Authorization', `Bearer ${token}`);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body).toEqual({
            code: 'VALIDATION_ERROR',
            errors: [{ path: 'status', msg: 'status must be one of: All, Pending, Active, Finished, Cancelled, Expired' }],
        });
        expect(findAndCountAll).not.toHaveBeenCalled();
    });
});
