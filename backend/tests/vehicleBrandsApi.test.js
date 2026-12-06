const jwt = require('jsonwebtoken');
const request = require('supertest');

// The database is replaced by spies on the models (tests/setup.js: the tests
// never reach MySQL)
const { Usuario, Vehiculo } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');
const { VEHICLE_TYPES } = require('../src/constants/vehicleTypes');
const { brandsOf } = require('../src/constants/vehicleBrands');

// #429: GET /api/vehicles/brands?type= gives the brands of a type, with their
// aliases, for the combobox of the brand
const USER_ID = '11111111-1111-4111-8111-111111111111';
const tokenOf = (rol) => jwt.sign({ id: USER_ID, email: 'laura@correo.test', rol }, process.env.JWT_SECRET);
const sessionOf = (role, values = {}) => ({ id: USER_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, role: { name: role }, ...values });

const brands = (query, role = 'user') => request(app).get(`/api/vehicles/brands${query}`).set('Authorization', `Bearer ${tokenOf(role)}`);

let findSession;

beforeEach(() => {
    findSession = jest.spyOn(Usuario, 'findByPk').mockResolvedValue(sessionOf('user'));
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('The brands of a vehicle type (#429)', () => {
    test.each(VEHICLE_TYPES)('the list of %s, in alphabetical order, each brand with its aliases', async (vehicleType) => {
        // Act
        const res = await brands(`?type=${vehicleType}`);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ vehicleType, brands: JSON.parse(JSON.stringify(brandsOf(vehicleType))) });
        expect(res.body.brands.every((brand) => typeof brand.name === 'string' && Array.isArray(brand.aliases))).toBe(true);
    });

    test('an alias comes with its brand: "VW" is an alias of Volkswagen', async () => {
        // Act
        const res = await brands('?type=car');

        // Assert
        expect(res.body.brands).toContainEqual({ name: 'Volkswagen', aliases: ['VW'] });
    });

    test('an administrator signed in gets the list too', async () => {
        // Arrange
        findSession.mockResolvedValue(sessionOf('admin'));

        // Act
        const res = await brands('?type=truck', 'admin');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.vehicleType).toBe('truck');
    });

    test('without a session it answers 401 NO_TOKEN', async () => {
        // Act
        const res = await request(app).get('/api/vehicles/brands?type=car');

        // Assert
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('NO_TOKEN');
    });

    test('an account that has not accepted the current terms answers 403 TERMS_NOT_ACCEPTED (#376)', async () => {
        // Arrange
        findSession.mockResolvedValue(sessionOf('user', { termsVersion: null }));

        // Act
        const res = await brands('?type=car');

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('TERMS_NOT_ACCEPTED');
    });

    test.each([
        ['without a type', '', 'Vehicle type is required'],
        ['with an empty type', '?type=', 'Vehicle type is required'],
        ['with a type that does not exist', '?type=boat', 'Invalid vehicle type'],
        ['with a type in capital letters', '?type=CAR', 'Invalid vehicle type'],
        ['with two types', '?type=car&type=truck', 'Vehicle type must be text'],
    ])('%s it answers 400 VALIDATION_ERROR on type', async (_case, query, msg) => {
        // Act
        const res = await brands(query);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'type', location: 'query', msg })]);
    });

    test('"brands" is never taken as the id of a vehicle', async () => {
        // Arrange
        const findVehicle = jest.spyOn(Vehiculo, 'findOne');

        // Act
        const res = await brands('?type=car');

        // Assert
        expect(res.status).toBe(200);
        expect(findVehicle).not.toHaveBeenCalled();
    });
});
