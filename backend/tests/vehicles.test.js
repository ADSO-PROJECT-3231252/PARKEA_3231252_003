const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Op, UniqueConstraintError } = require('sequelize');

// The database is replaced by spies on the models (tests/setup.js: the tests
// never reach MySQL)
const { Usuario, Vehiculo, Reserva, sequelize } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

// HU-10 to HU-13: the vehicles of a user and the rule that exactly one of
// them is the default vehicle.
const USER_ID = '11111111-1111-4111-8111-111111111111';
const VEHICLE_ID = '33333333-3333-4333-8333-333333333333';
const NEXT_VEHICLE_ID = '77777777-7777-4777-8777-777777777777';
const token = jwt.sign({ id: USER_ID, email: 'laura@correo.test', rol: 'user' }, process.env.JWT_SECRET);

const transaction = { LOCK: { UPDATE: 'UPDATE' } };
let lockUser;

// A vehicle of the user, with its own update and destroy spies
const vehicle = (values = {}) => ({
    id: VEHICLE_ID,
    userId: USER_ID,
    plate: 'ABC123',
    vehicleType: 'car',
    isDefault: false,
    update: jest.fn(),
    destroy: jest.fn(),
    ...values,
});

const NEW_CAR = { plate: 'ABC123', vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo' };
// #429: a brand of the list of each type (constants/vehicleBrands.js)
const BRAND_OF = { car: 'Mazda', motorcycle: 'Yamaha', bicycle: 'GW', tricycle: 'Bajaj', truck: 'Chevrolet' };
// A new vehicle of a type, with a brand of its list
const newOfType = (vehicleType, values = {}) => ({ ...NEW_CAR, vehicleType, brand: BRAND_OF[vehicleType], ...values });

const send = (method, path, body) => request(app)[method](path).set('Authorization', `Bearer ${token}`).send(body);

beforeEach(() => {
    // Runs the code of each transaction without a database
    jest.spyOn(sequelize, 'transaction').mockImplementation(async (work) => work(transaction));
    // The session (auth middleware) and the lock of the user
    lockUser = jest.spyOn(Usuario, 'findByPk').mockResolvedValue({ id: USER_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, role: { name: 'user' } });
});

afterEach(() => {
    jest.restoreAllMocks();
});

// The call that locks the user (the other one is the session check)
const userLockCall = () => lockUser.mock.calls.findIndex(([, options]) => options && options.lock === 'UPDATE');

describe('Registering a vehicle (HU-10)', () => {
    let findPlate;
    let countVehicles;
    let createVehicle;

    beforeEach(() => {
        findPlate = jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(null);
        countVehicles = jest.spyOn(Vehiculo, 'count').mockResolvedValue(0);
        createVehicle = jest.spyOn(Vehiculo, 'create').mockImplementation(async (values) => ({ id: VEHICLE_ID, ...values }));
    });

    test('the first vehicle of the user is the default one (AC-09)', async () => {
        // Act
        const res = await send('post', '/api/vehicles', NEW_CAR);

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ isDefault: true, userId: USER_ID }), { transaction });
    });

    test('a second vehicle is not the default one', async () => {
        // Arrange
        countVehicles.mockResolvedValue(1);

        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, plate: 'XYZ987' });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ isDefault: false }), { transaction });
    });

    test('the vehicles are counted after locking the user, so two registrations at once cannot both be the default', async () => {
        // Act
        await send('post', '/api/vehicles', NEW_CAR);

        // Assert
        const call = userLockCall();
        expect(lockUser.mock.calls[call]).toEqual([USER_ID, expect.objectContaining({ transaction, lock: 'UPDATE' })]);
        expect(countVehicles).toHaveBeenCalledWith({ where: { userId: USER_ID }, transaction });
        expect(lockUser.mock.invocationCallOrder[call]).toBeLessThan(countVehicles.mock.invocationCallOrder[0]);
    });

    test('a user with 5 active vehicles answers 409 VEHICLE_LIMIT_REACHED and registers nothing', async () => {
        // Arrange
        countVehicles.mockResolvedValue(5);

        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, plate: 'XYZ987' });

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('VEHICLE_LIMIT_REACHED');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a user with 4 active vehicles can still register the fifth one', async () => {
        // Arrange
        countVehicles.mockResolvedValue(4);

        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, plate: 'XYZ987' });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ isDefault: false, userId: USER_ID }), { transaction });
    });

    test('the limit is checked after locking the user, so two registrations at once cannot both take the last place', async () => {
        // Arrange
        countVehicles.mockResolvedValue(5);

        // Act
        await send('post', '/api/vehicles', { ...NEW_CAR, plate: 'XYZ987' });

        // Assert: the count that decides the limit is the one taken with the lock held
        expect(countVehicles).toHaveBeenCalledWith({ where: { userId: USER_ID }, transaction });
        expect(lockUser.mock.invocationCallOrder[userLockCall()]).toBeLessThan(countVehicles.mock.invocationCallOrder[0]);
    });

    test('a user that no longer exists answers 404 USER_NOT_FOUND and registers nothing', async () => {
        // Arrange: the session is valid, but the user is gone when the row is locked
        lockUser.mockImplementation(async (id, options) => (options && options.lock
            ? null
            : { id: USER_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, role: { name: 'user' } }));

        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, plate: 'XYZ987' });

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('USER_NOT_FOUND');
        expect(countVehicles).not.toHaveBeenCalled();
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('the plate is saved in capital letters', async () => {
        // Act
        await send('post', '/api/vehicles', { ...NEW_CAR, plate: 'abc123' });

        // Assert
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ plate: 'ABC123' }), { transaction });
    });

    test.each([
        ['a car with a motorcycle plate', 'car', 'ABC12D'],
        ['a truck with a motorcycle plate', 'truck', 'ABC12D'],
        ['a motorcycle with a car plate', 'motorcycle', 'ABC123'],
        ['a car with a plate too short', 'car', 'AB123'],
        // #427: the old motorcycle plate is only for motorcycles
        ['a car with an old motorcycle plate', 'car', 'ABC12'],
        ['a truck with an old motorcycle plate', 'truck', 'ABC12'],
        // #427: trailers (one letter and five digits) and diplomatic plates
        // (two letters and four digits) are not accepted for any type
        ['a car with a trailer plate', 'car', 'R12345'],
        ['a motorcycle with a trailer plate', 'motorcycle', 'R12345'],
        ['a car with a diplomatic plate', 'car', 'CD1234'],
        ['a motorcycle with a diplomatic plate', 'motorcycle', 'CD1234'],
        // #427: only a to z become capitals, so a letter of another alphabet
        // that toUpperCase would turn into "I" stays rejected
        ['a car with the Turkish dotless i', 'car', 'ıBC123'],
    ])('%s answers 400 INVALID_PLATE_FORMAT', async (name, vehicleType, plate) => {
        // Act
        const res = await send('post', '/api/vehicles', newOfType(vehicleType, { plate }));

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INVALID_PLATE_FORMAT');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a motorcycle with its own plate format is accepted', async () => {
        // Act
        const res = await send('post', '/api/vehicles', newOfType('motorcycle', { plate: 'ABC12D' }));

        // Assert
        expect(res.status).toBe(201);
    });

    // #427: the old motorcycle plates have no final letter, and people type
    // the plate with spaces, hyphens or periods
    test.each([
        ['NRJ95', 'NRJ95'],
        ['nrj 95', 'NRJ95'],
        ['NRJ-95', 'NRJ95'],
        ['nrj.95', 'NRJ95'],
        ['NRJ·95', 'NRJ95'],
        [' NRJ\u00a095 ', 'NRJ95'],
        ['ght 42d', 'GHT42D'],
    ])('the motorcycle plate "%s" is accepted and saved as %s', async (typed, saved) => {
        // Act
        const res = await send('post', '/api/vehicles', newOfType('motorcycle', { plate: typed }));

        // Assert: the duplicate check and the saved vehicle use the clean plate
        expect(res.status).toBe(201);
        expect(findPlate).toHaveBeenCalledWith({ where: { plate: saved } });
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ plate: saved }), { transaction });
    });

    test('a car plate typed with a space and a hyphen is saved clean (#427)', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, plate: 'abc - 123' });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ plate: 'ABC123' }), { transaction });
    });

    test('a plate of only spaces and hyphens answers 400 VALIDATION_ERROR, as an empty plate (#427)', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, plate: ' - . ' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'plate', msg: 'Plate is required' })]);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a plate already registered answers 409 PLATE_ALREADY_REGISTERED', async () => {
        // Arrange
        findPlate.mockResolvedValue(vehicle({ userId: 'another-user' }));

        // Act
        const res = await send('post', '/api/vehicles', NEW_CAR);

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('PLATE_ALREADY_REGISTERED');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a registered plate typed again with a space answers 409 PLATE_ALREADY_REGISTERED (#427)', async () => {
        // Arrange: NRJ95 is already registered
        findPlate.mockImplementation(async ({ where }) => (where.plate === 'NRJ95' ? vehicle({ plate: 'NRJ95' }) : null));

        // Act
        const res = await send('post', '/api/vehicles', newOfType('motorcycle', { plate: 'nrj 95' }));

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('PLATE_ALREADY_REGISTERED');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('the same plate registered at the same moment by another request also answers 409, not 500', async () => {
        // Arrange: the check found nothing, but the unique index stops the second one
        createVehicle.mockRejectedValue(new UniqueConstraintError({ message: 'Duplicate entry' }));

        // Act
        const res = await send('post', '/api/vehicles', NEW_CAR);

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('PLATE_ALREADY_REGISTERED');
    });

    test('a vehicle type that does not exist answers 400 VALIDATION_ERROR', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, vehicleType: 'bus' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a motocarro is registered with a plate of three digits and three letters, saved clean (#428)', async () => {
        // Act
        const res = await send('post', '/api/vehicles', newOfType('tricycle', { plate: '123 abc' }));

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ plate: '123ABC', vehicleType: 'tricycle' }), { transaction });
    });

    test.each([
        ['ABC123', 'a car plate'],
        ['ABC12D', 'a motorcycle plate'],
        ['ABC12', 'an old motorcycle plate'],
    ])('a motocarro with %s (%s) answers 400 INVALID_PLATE_FORMAT (#428)', async (plate) => {
        // Act
        const res = await send('post', '/api/vehicles', newOfType('tricycle', { plate }));

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INVALID_PLATE_FORMAT');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a motocarro plate for a car answers 400 INVALID_PLATE_FORMAT (#428)', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, plate: '123ABC' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INVALID_PLATE_FORMAT');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    // #234: the model and the color only have letters, numbers, spaces,
    // hyphens and periods. #429: the brand is one of a list (below)
    test.each([
        ['model', '3@', 'an @'],
        ['color', 'Rojo #1', 'a #'],
        ['model', 'CX-30 🚗', 'an emoji'],
        ['model', '...', 'only periods, without any letter or number'],
        ['color', '\u3164', 'only the Hangul filler, which is drawn as nothing'],
        ['model', 'CX-30\u3164', 'a Hangul filler after the model'],
        ['model', 'Ⓜ', 'a circled letter, which NFKC would write as M'],
        ['color', 'Gris™', 'a trade mark sign, which NFKC would write as TM'],
    ])('the %s "%s" (%s) answers 400 VALIDATION_ERROR on that field and saves nothing', async (field, value) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, [field]: value });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((error) => error.path)).toEqual([field]);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test.each([
        ['Chevrolet', 'Spark GT', 'Gris plata'],
        ['Mazda', '3', 'Rojo'],
        ['Mercedes-Benz', 'Clase A 2.0', 'Azul'],
        ['Citroën', 'C4', 'Blanco'],
        // #429: the model stays free text, and the year alone is a model
        ['Kia', '2022', 'Negro'],
    ])('real values are still accepted: %s, %s, %s', async (brand, model, color) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, brand, model, color });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ brand, model, color }), { transaction });
    });

    // #234: a symbol that normalization would turn into a letter is rejected in
    // the model and the color, because the rule checks the text as it was typed
    test.each([
        ['model', 'an enclosed letter', '\u24C2azda'],
        ['model', 'a trademark sign', 'Spark\u2122'],
        ['color', 'an enclosed letter', 'Gris \u24C2'],
    ])('the %s with %s answers 400 VALIDATION_ERROR on that field and saves nothing (typed text)', async (field, description, value) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, [field]: value });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((error) => error.path)).toEqual([field]);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    // #234: the length is measured after the text is normalized
    test.each([
        ['model', 50],
        ['color', 30],
    ])('the %s of exactly %i characters is accepted', async (field, max) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, [field]: 'A'.repeat(max) });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ [field]: 'A'.repeat(max) }), { transaction });
    });

    test.each([
        ['model', 51],
        ['color', 31],
    ])('the %s of %i characters answers 400 VALIDATION_ERROR on that field and saves nothing', async (field, length) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, [field]: 'A'.repeat(length) });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((error) => error.path)).toEqual([field]);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a model of 50 letters with extra spaces at the ends is accepted and saved without them', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, model: `  ${'A'.repeat(50)}  ` });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ model: 'A'.repeat(50) }), { transaction });
    });

    test('several spaces between the words count as one: 50 characters after the text is normalized are accepted', async () => {
        // Arrange: 24 + 4 spaces + 25 letters is 53 written, 50 once the spaces are joined
        const model = `${'A'.repeat(24)}    ${'A'.repeat(25)}`;

        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, model });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ model: `${'A'.repeat(24)} ${'A'.repeat(25)}` }), { transaction });
    });

    test('a letter that normalization makes longer counts with its normalized length', async () => {
        // Arrange: the ligature \uFB03 is one character that NFKC turns into "ffi", three characters
        const accepted = '\uFB03'.repeat(16);
        const tooLong = '\uFB03'.repeat(17);

        // Act
        const okRes = await send('post', '/api/vehicles', { ...NEW_CAR, model: accepted });
        const longRes = await send('post', '/api/vehicles', { ...NEW_CAR, model: tooLong });

        // Assert: 16 become 48 characters (accepted, saved normalized), 17 become 51 (rejected)
        expect(okRes.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledTimes(1);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ model: 'ffi'.repeat(16) }), { transaction });
        expect(longRes.status).toBe(400);
        expect(longRes.body.errors.map((error) => error.path)).toEqual(['model']);
    });

    test('the text is saved without the spaces at the ends and with one space between the words', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, brand: '  Land   Rover ', model: ' Defender  90', color: 'Gris   plata ' });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(
            expect.objectContaining({ brand: 'Land Rover', model: 'Defender 90', color: 'Gris plata' }),
            { transaction }
        );
    });

    test('full width letters and an accent written apart are still accepted, and saved as normal text', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, brand: 'Ｍａｚｄａ', model: 'Citroe\u0308n', color: 'Gris\u3000plata' });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(
            expect.objectContaining({ brand: 'Mazda', model: 'Citroën', color: 'Gris plata' }),
            { transaction }
        );
    });

    // #429: the brand is exactly one name of the list of its type
    test.each([
        ['car', 'Mercedes-Benz', 'ABC123'],
        ['motorcycle', 'Royal Enfield', 'ABC12D'],
        ['bicycle', 'Ensamblada (sin marca)', undefined],
        ['tricycle', 'Piaggio', '123ABC'],
        ['truck', 'Kenworth', 'ABC123'],
    ])('a %s with the brand %s of its list is registered with that brand (#429)', async (vehicleType, brand, plate) => {
        // Act
        const res = await send('post', '/api/vehicles', { vehicleType, brand, plate, model: 'X', color: 'Rojo', visualDescription: 'Canasta' });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ vehicleType, brand }), { transaction });
    });

    test.each([
        ['written in small letters', 'car', 'mazda', 'Did you mean Mazda?'],
        ['written with a space instead of the hyphen', 'car', 'Mercedes Benz', 'Did you mean Mercedes-Benz?'],
        ['written without its accent', 'car', 'Citroen', 'Did you mean Citroën?'],
        ['written with an alias', 'car', 'VW', 'Did you mean Volkswagen?'],
        ['misspelled', 'car', 'Suzuqui', 'Did you mean Suzuki?'],
        ['of the list of another type', 'motorcycle', 'Mazda', ''],
        ['that is not in any list', 'car', 'Batimovil', ''],
    ])('a brand %s answers 400 VALIDATION_ERROR on brand, with the closest names when there are, and saves nothing (#429)', async (_case, vehicleType, brand, hint) => {
        // Act
        const res = await send('post', '/api/vehicles', newOfType(vehicleType, { brand, plate: vehicleType === 'car' ? 'ABC123' : 'ABC12D' }));

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors).toEqual([expect.objectContaining({
            path: 'brand',
            msg: `Brand must be one of the list of this vehicle type (GET /api/vehicles/brands?type=${vehicleType}).${hint ? ` ${hint}` : ''}`,
        })]);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a brand in full width letters or with extra spaces is the name of the list, and is saved as the list writes it (#429)', async () => {
        // Act
        const wide = await send('post', '/api/vehicles', { ...NEW_CAR, brand: 'Ｍａｚｄａ' });
        const spaced = await send('post', '/api/vehicles', { ...NEW_CAR, plate: 'XYZ987', brand: '  Land   Rover ' });

        // Assert
        expect(wide.status).toBe(201);
        expect(spaced.status).toBe(201);
        expect(createVehicle.mock.calls.map(([values]) => values.brand)).toEqual(['Mazda', 'Land Rover']);
    });

    test.each([
        ['missing', undefined, 'Brand is required'],
        ['empty', '   ', 'Brand is required'],
        ['not text', ['Mazda'], 'Brand must be text'],
    ])('a brand %s answers 400 VALIDATION_ERROR on brand (#429)', async (_case, brand, msg) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, brand });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'brand', msg })]);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('with a vehicle type that does not exist only the type is reported, not the brand (#429)', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_CAR, vehicleType: 'boat', brand: 'Batimovil' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors.map((error) => error.path)).toEqual(['vehicleType']);
    });
});

describe('Choosing the default vehicle (HU-11, AC-06)', () => {
    let readVehicle;
    let clearDefaults;

    beforeEach(() => {
        readVehicle = jest.spyOn(Vehiculo, 'findOne');
        clearDefaults = jest.spyOn(Vehiculo, 'update').mockResolvedValue([1]);
    });

    test('the other default is cleared and this vehicle becomes the default one', async () => {
        // Arrange: read before the lock and again after it
        const actual = vehicle();
        readVehicle.mockResolvedValueOnce(vehicle()).mockResolvedValueOnce(actual);

        // Act
        const res = await send('patch', `/api/vehicles/${VEHICLE_ID}/default`);

        // Assert
        expect(res.status).toBe(200);
        expect(actual.update).toHaveBeenCalledWith({ isDefault: true }, { transaction });
        expect(clearDefaults.mock.invocationCallOrder[0]).toBeLessThan(actual.update.mock.invocationCallOrder[0]);
    });

    test('this vehicle is left out when the other defaults are cleared, so a second click never leaves the user without one', async () => {
        // Arrange
        readVehicle.mockResolvedValueOnce(vehicle({ isDefault: true })).mockResolvedValueOnce(vehicle({ isDefault: true }));

        // Act
        await send('patch', `/api/vehicles/${VEHICLE_ID}/default`);

        // Assert
        const [values, { where }] = clearDefaults.mock.calls[0];
        expect(values).toEqual({ isDefault: false });
        expect(where.userId).toBe(USER_ID);
        expect(where.isDefault).toBe(true);
        expect(where.id[Op.ne]).toBe(VEHICLE_ID);
    });

    test('the vehicle is read again after locking the user', async () => {
        // Arrange
        readVehicle.mockResolvedValueOnce(vehicle()).mockResolvedValueOnce(vehicle());

        // Act
        await send('patch', `/api/vehicles/${VEHICLE_ID}/default`);

        // Assert
        expect(readVehicle.mock.calls[1][0]).toEqual({ where: { id: VEHICLE_ID, userId: USER_ID }, transaction });
        expect(lockUser.mock.invocationCallOrder[userLockCall()]).toBeLessThan(readVehicle.mock.invocationCallOrder[1]);
    });

    test('a vehicle of another user answers 404 VEHICLE_NOT_FOUND', async () => {
        // Arrange
        readVehicle.mockResolvedValue(null);

        // Act
        const res = await send('patch', `/api/vehicles/${VEHICLE_ID}/default`);

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('VEHICLE_NOT_FOUND');
        expect(readVehicle).toHaveBeenCalledWith({ where: { id: VEHICLE_ID, userId: USER_ID } });
        expect(clearDefaults).not.toHaveBeenCalled();
    });

    test('a vehicle deleted by another request while this one waited answers 404 and changes nothing', async () => {
        // Arrange
        readVehicle.mockResolvedValueOnce(vehicle()).mockResolvedValueOnce(null);

        // Act
        const res = await send('patch', `/api/vehicles/${VEHICLE_ID}/default`);

        // Assert
        expect(res.status).toBe(404);
        expect(clearDefaults).not.toHaveBeenCalled();
    });
});

describe('Deleting a vehicle (HU-13)', () => {
    let readVehicle;
    let findActiveReservation;

    beforeEach(() => {
        readVehicle = jest.spyOn(Vehiculo, 'findOne');
        findActiveReservation = jest.spyOn(Reserva, 'findOne').mockResolvedValue(null);
    });

    test('a vehicle with a pending or active reservation answers 409 VEHICLE_HAS_ACTIVE_RESERVATION and is kept (AC-02)', async () => {
        // Arrange
        const actual = vehicle();
        readVehicle.mockResolvedValueOnce(vehicle()).mockResolvedValueOnce(actual);
        findActiveReservation.mockResolvedValue({ id: 'reservation-1' });

        // Act
        const res = await send('delete', `/api/vehicles/${VEHICLE_ID}`);

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('VEHICLE_HAS_ACTIVE_RESERVATION');
        expect(findActiveReservation).toHaveBeenCalledWith({ where: { vehicleId: VEHICLE_ID, status: ['Pending', 'Active'] }, transaction });
        expect(actual.destroy).not.toHaveBeenCalled();
    });

    test('deleting the default vehicle makes the newest remaining one the default (AC-04)', async () => {
        // Arrange
        const actual = vehicle({ isDefault: true });
        const next = vehicle({ id: NEXT_VEHICLE_ID, plate: 'XYZ987' });
        readVehicle.mockResolvedValueOnce(vehicle({ isDefault: true })).mockResolvedValueOnce(actual).mockResolvedValueOnce(next);

        // Act
        const res = await send('delete', `/api/vehicles/${VEHICLE_ID}`);

        // Assert
        expect(res.status).toBe(200);
        expect(actual.destroy).toHaveBeenCalledWith({ transaction });
        expect(readVehicle.mock.calls[2][0]).toEqual({ where: { userId: USER_ID }, order: [['created_at', 'DESC']], transaction });
        expect(next.update).toHaveBeenCalledWith({ isDefault: true }, { transaction });
    });

    test('deleting a vehicle that is not the default one leaves the default as it is', async () => {
        // Arrange
        const actual = vehicle({ isDefault: false });
        readVehicle.mockResolvedValueOnce(vehicle()).mockResolvedValueOnce(actual);

        // Act
        const res = await send('delete', `/api/vehicles/${VEHICLE_ID}`);

        // Assert
        expect(res.status).toBe(200);
        expect(actual.destroy).toHaveBeenCalled();
        expect(readVehicle).toHaveBeenCalledTimes(2);
    });

    test('deleting the only vehicle leaves the user without vehicles, and without errors', async () => {
        // Arrange
        readVehicle.mockResolvedValueOnce(vehicle({ isDefault: true })).mockResolvedValueOnce(vehicle({ isDefault: true })).mockResolvedValueOnce(null);

        // Act
        const res = await send('delete', `/api/vehicles/${VEHICLE_ID}`);

        // Assert
        expect(res.status).toBe(200);
    });

    test('a vehicle of another user answers 404 VEHICLE_NOT_FOUND', async () => {
        // Arrange
        readVehicle.mockResolvedValue(null);

        // Act
        const res = await send('delete', `/api/vehicles/${VEHICLE_ID}`);

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('VEHICLE_NOT_FOUND');
        expect(readVehicle).toHaveBeenCalledWith({ where: { id: VEHICLE_ID, userId: USER_ID } });
    });

    test('a vehicle deleted by another request while this one waited answers 404 and deletes nothing', async () => {
        // Arrange: read before the lock, and already gone after it
        const stale = vehicle();
        readVehicle.mockResolvedValueOnce(stale).mockResolvedValueOnce(null);

        // Act
        const res = await send('delete', `/api/vehicles/${VEHICLE_ID}`);

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('VEHICLE_NOT_FOUND');
        expect(stale.destroy).not.toHaveBeenCalled();
        expect(findActiveReservation).not.toHaveBeenCalled();
    });

    test('the reservations are checked after locking the user, so a reservation created at the same time is seen (#288)', async () => {
        // Arrange
        readVehicle.mockResolvedValueOnce(vehicle()).mockResolvedValueOnce(vehicle());

        // Act
        await send('delete', `/api/vehicles/${VEHICLE_ID}`);

        // Assert
        expect(lockUser.mock.invocationCallOrder[userLockCall()]).toBeLessThan(findActiveReservation.mock.invocationCallOrder[0]);
    });
});

describe('Editing a vehicle (HU-12)', () => {
    test('a vehicle of another user answers 404 VEHICLE_NOT_FOUND', async () => {
        // Arrange: the vehicle is only searched among the vehicles of this user
        const findVehicle = jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(null);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo' });

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('VEHICLE_NOT_FOUND');
        expect(findVehicle).toHaveBeenCalledWith({ where: { id: VEHICLE_ID, userId: USER_ID } });
    });

    test('changing the type to one that does not match the plate answers 400 INVALID_PLATE_FORMAT (AC-05)', async () => {
        // Arrange
        const actual = vehicle({ plate: 'ABC123', vehicleType: 'car' });
        jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'motorcycle', brand: 'Yamaha', model: 'FZ', color: 'Azul' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INVALID_PLATE_FORMAT');
        expect(actual.update).not.toHaveBeenCalled();
    });

    test('a motorcycle with an old plate keeps its type, but cannot become a car (#427)', async () => {
        // Arrange
        const actual = vehicle({ plate: 'NRJ95', vehicleType: 'motorcycle' });
        jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(actual);

        // Act
        const kept = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'motorcycle', brand: 'Yamaha', model: 'DT 125', color: 'Azul' });
        const changed = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'car', brand: 'Yamaha', model: 'DT 125', color: 'Azul' });

        // Assert
        expect(kept.status).toBe(200);
        expect(actual.update).toHaveBeenCalledTimes(1);
        expect(changed.status).toBe(400);
        expect(changed.body.code).toBe('INVALID_PLATE_FORMAT');
    });

    test('the data is saved and the plate and the default are never changed', async () => {
        // Arrange
        const actual = vehicle();
        jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'car', brand: 'Chevrolet', model: 'Onix', color: 'Blanco', plate: 'ZZZ999', isDefault: true });

        // Assert
        expect(res.status).toBe(200);
        expect(actual.update).toHaveBeenCalledWith({ vehicleType: 'car', brand: 'Chevrolet', model: 'Onix', color: 'Blanco', visualDescription: undefined });
    });

    test('a new type is saved too, and the plate and the default are never changed', async () => {
        // Arrange: no reservation (HU-31)
        const actual = vehicle();
        actual.update.mockResolvedValue(actual);
        jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(actual);
        jest.spyOn(Reserva, 'findOne').mockResolvedValue(null);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'truck', brand: 'Chevrolet', model: 'NHR', color: 'Blanco', plate: 'ZZZ999', isDefault: true });

        // Assert
        expect(res.status).toBe(200);
        expect(actual.update).toHaveBeenCalledWith({ vehicleType: 'truck', brand: 'Chevrolet', model: 'NHR', color: 'Blanco', visualDescription: undefined }, { transaction });
    });

    // #234: the same rule as when registering
    test.each([
        ['brand', 'Yamaha <>'],
        ['model', 'FZ@'],
        ['color', 'Azul 🔵'],
        ['brand', '\u3164'],
        ['model', 'Ⓜ'],
        ['color', 'Gris™'],
    ])('the %s "%s" is not allowed: it answers 400 VALIDATION_ERROR on that field and saves nothing', async (field, value) => {
        // Arrange
        const actual = vehicle();
        const findVehicle = jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo', [field]: value });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((error) => error.path)).toEqual([field]);
        expect(findVehicle).not.toHaveBeenCalled();
        expect(actual.update).not.toHaveBeenCalled();
    });

    test.each([
        ['brand', 'an enclosed letter', '\u24C2azda'],
        ['brand', 'a trademark sign', 'Yamaha\u2122'],
        ['model', 'a trademark sign', 'FZ\u2122'],
        ['color', 'an enclosed letter', 'Azul \u24C2'],
    ])('the %s with %s answers 400 VALIDATION_ERROR on that field and saves nothing (typed text)', async (field, description, value) => {
        // Arrange
        const actual = vehicle();
        const findVehicle = jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo', [field]: value });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((error) => error.path)).toEqual([field]);
        expect(findVehicle).not.toHaveBeenCalled();
        expect(actual.update).not.toHaveBeenCalled();
    });

    // #234: the same length limits as when registering
    test.each([
        ['brand', 50],
        ['model', 50],
        ['color', 30],
    ])('the %s of exactly %i characters is saved', async (field, max) => {
        // Arrange
        const actual = vehicle();
        jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo', [field]: 'A'.repeat(max) });

        // Assert
        expect(res.status).toBe(200);
        expect(actual.update).toHaveBeenCalledWith(expect.objectContaining({ [field]: 'A'.repeat(max) }));
    });

    test.each([
        ['brand', 51],
        ['model', 51],
        ['color', 31],
    ])('the %s of %i characters answers 400 VALIDATION_ERROR on that field and saves nothing', async (field, length) => {
        // Arrange
        const actual = vehicle();
        const findVehicle = jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo', [field]: 'A'.repeat(length) });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((error) => error.path)).toEqual([field]);
        expect(findVehicle).not.toHaveBeenCalled();
        expect(actual.update).not.toHaveBeenCalled();
    });

    test('real values are still saved', async () => {
        // Arrange
        const actual = vehicle();
        jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'car', brand: 'Mercedes-Benz', model: 'Clase A 2.0', color: 'Gris plata' });

        // Assert
        expect(res.status).toBe(200);
        expect(actual.update).toHaveBeenCalledWith(expect.objectContaining({ brand: 'Mercedes-Benz', model: 'Clase A 2.0', color: 'Gris plata' }));
    });

    test('full width letters and an accent written apart are still saved, as normal text', async () => {
        // Arrange
        const actual = vehicle();
        jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'car', brand: 'Ｍａｚｄａ', model: 'Citroe\u0308n', color: 'Gris\u3000plata' });

        // Assert
        expect(res.status).toBe(200);
        expect(actual.update).toHaveBeenCalledWith(expect.objectContaining({ brand: 'Mazda', model: 'Citroën', color: 'Gris plata' }));
    });
});

// HU-31 AC-13: a reservation has a spot of the type of its vehicle, so the
// type of a vehicle with a Pending or Active reservation cannot change
describe('Changing the type of a vehicle (HU-31)', () => {
    let readVehicle;
    let findActiveReservation;
    const TO_TRUCK = { vehicleType: 'truck', brand: 'Chevrolet', model: 'NHR', color: 'Blanco' };

    beforeEach(() => {
        readVehicle = jest.spyOn(Vehiculo, 'findOne');
        findActiveReservation = jest.spyOn(Reserva, 'findOne').mockResolvedValue(null);
    });

    test('with a Pending or Active reservation it answers 409 VEHICLE_HAS_ACTIVE_RESERVATION and saves nothing', async () => {
        // Arrange
        const first = vehicle();
        const actual = vehicle();
        readVehicle.mockResolvedValueOnce(first).mockResolvedValueOnce(actual);
        findActiveReservation.mockResolvedValue({ id: 'reservation-1' });

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, TO_TRUCK);

        // Assert
        expect(res.status).toBe(409);
        expect(res.body).toEqual({
            code: 'VEHICLE_HAS_ACTIVE_RESERVATION',
            message: 'This vehicle has an active reservation. Its type can change when the reservation ends or is cancelled.',
        });
        expect(findActiveReservation).toHaveBeenCalledWith({ where: { vehicleId: VEHICLE_ID, status: ['Pending', 'Active'] }, transaction });
        expect(first.update).not.toHaveBeenCalled();
        expect(actual.update).not.toHaveBeenCalled();
    });

    test('the reservations are checked with the lock of the user held, the same lock crear takes first', async () => {
        // Arrange
        const actual = vehicle();
        actual.update.mockResolvedValue(actual);
        readVehicle.mockResolvedValueOnce(vehicle()).mockResolvedValueOnce(actual);

        // Act
        await send('put', `/api/vehicles/${VEHICLE_ID}`, TO_TRUCK);

        // Assert: the vehicle is read again after the lock
        const lock = userLockCall();
        expect(lock).toBeGreaterThanOrEqual(0);
        expect(lockUser.mock.calls[lock]).toEqual([USER_ID, { attributes: ['id'], transaction, lock: 'UPDATE' }]);
        expect(lockUser.mock.invocationCallOrder[lock]).toBeLessThan(readVehicle.mock.invocationCallOrder[1]);
        expect(readVehicle.mock.calls[1][0]).toEqual({ where: { id: VEHICLE_ID, userId: USER_ID }, transaction });
        expect(readVehicle.mock.invocationCallOrder[1]).toBeLessThan(findActiveReservation.mock.invocationCallOrder[0]);
    });

    test('without reservations the new type is saved in the transaction, and the answer has the saved vehicle', async () => {
        // Arrange
        const actual = vehicle();
        actual.update.mockResolvedValue({ id: VEHICLE_ID, vehicleType: 'truck' });
        readVehicle.mockResolvedValueOnce(vehicle()).mockResolvedValueOnce(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, TO_TRUCK);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: 'Vehicle updated successfully', vehicle: { id: VEHICLE_ID, vehicleType: 'truck' } });
        expect(actual.update).toHaveBeenCalledWith({ ...TO_TRUCK, visualDescription: undefined }, { transaction });
    });

    test('with the same type the other data is saved even with a reservation, without looking for it', async () => {
        // Arrange
        const actual = vehicle();
        readVehicle.mockResolvedValue(actual);
        findActiveReservation.mockResolvedValue({ id: 'reservation-1' });

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'car', brand: 'Mazda', model: 'CX-30', color: 'Gris' });

        // Assert
        expect(res.status).toBe(200);
        expect(findActiveReservation).not.toHaveBeenCalled();
        expect(sequelize.transaction).not.toHaveBeenCalled();
        expect(actual.update).toHaveBeenCalledWith({ vehicleType: 'car', brand: 'Mazda', model: 'CX-30', color: 'Gris', visualDescription: undefined });
    });

    test('a vehicle deleted while it waited for the lock answers 404 VEHICLE_NOT_FOUND', async () => {
        // Arrange
        readVehicle.mockResolvedValueOnce(vehicle()).mockResolvedValueOnce(null);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, TO_TRUCK);

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('VEHICLE_NOT_FOUND');
        expect(findActiveReservation).not.toHaveBeenCalled();
    });

    test('the plate must still match the new type, before anything is locked (HU-12, AC-05)', async () => {
        // Arrange: a car plate cannot be a motorcycle
        readVehicle.mockResolvedValue(vehicle());

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { vehicleType: 'motorcycle', brand: 'Yamaha', model: 'FZ', color: 'Azul' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INVALID_PLATE_FORMAT');
        expect(sequelize.transaction).not.toHaveBeenCalled();
    });
});
