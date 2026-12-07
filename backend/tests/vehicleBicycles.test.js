const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Op, UniqueConstraintError } = require('sequelize');

// The database is replaced by spies on the models (tests/setup.js: the tests
// never reach MySQL)
const { Usuario, Vehiculo, sequelize } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');
const { normalizeFrameSerial, isValidFrameSerial } = require('../src/utils/frameSerialRules');

// #428: a bicycle has no plate, needs a visual description, and may have the
// serial of its frame, which no other vehicle has. #429: on an edit the type
// is fixed, so a vehicle never becomes a bicycle or stops being one, and the
// rules of a bicycle follow the type saved.
const USER_ID = '11111111-1111-4111-8111-111111111111';
const VEHICLE_ID = '33333333-3333-4333-8333-333333333333';
const token = jwt.sign({ id: USER_ID, email: 'laura@correo.test', rol: 'user' }, process.env.JWT_SECRET);
const transaction = { LOCK: { UPDATE: 'UPDATE' } };

const NEW_BICYCLE = { vehicleType: 'bicycle', brand: 'GW', model: 'Zeus', color: 'Negro', visualDescription: 'Canasta delantera y sillín café' };
const EDIT_BICYCLE = { vehicleType: 'bicycle', brand: 'GW', model: 'Zeus', color: 'Negro', visualDescription: 'Sin canasta' };
const EDIT_CAR = { vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo' };
// What an edit saves: the data of the form without the type and the brand (#429)
const SAVED_BICYCLE = { model: 'Zeus', color: 'Negro', visualDescription: 'Sin canasta' };
// #429: a brand of the list of each type, with a plate of its format
const OF_TYPE = {
    car: { brand: 'Mazda', plate: 'ABC123' },
    motorcycle: { brand: 'Yamaha', plate: 'ABC12D' },
    tricycle: { brand: 'Bajaj', plate: '123ABC' },
    truck: { brand: 'Chevrolet', plate: 'ABC123' },
};

// A vehicle of the user, with its own update spy
const vehicle = (values = {}) => ({
    id: VEHICLE_ID,
    userId: USER_ID,
    plate: null,
    frameSerial: null,
    vehicleType: 'bicycle',
    brand: 'GW',
    isDefault: false,
    update: jest.fn(),
    ...values,
});

const send = (method, path, body) => request(app)[method](path).set('Authorization', `Bearer ${token}`).send(body);
const pathsOf = (res) => res.body.errors.map((error) => error.path);
// A unique error as Sequelize gives it for one of the indexes of vehicles
const uniqueError = (index) => new UniqueConstraintError({ fields: { [`vehicles.${index}`]: 'X' }, parent: { sqlMessage: `Duplicate entry 'X' for key 'vehicles.${index}'` } });

beforeEach(() => {
    // Runs the code of each transaction without a database
    jest.spyOn(sequelize, 'transaction').mockImplementation(async (work) => work(transaction));
    // The session (auth middleware, with the current terms accepted, #376) and the lock of the user
    jest.spyOn(Usuario, 'findByPk').mockResolvedValue({ id: USER_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, role: { name: 'user' } });
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('The frame serial (#428)', () => {
    test.each([
        ['WTU123-X', 'WTU123-X', 'a serial already clean'],
        ['wtu123-x', 'WTU123-X', 'small letters'],
        [' WTU 123 X ', 'WTU123X', 'spaces'],
        ['WTU 123', 'WTU123', 'a no-break space'],
        ['WTU　123', 'WTU123', 'a full width space'],
        ['ıTU123', 'ıTU123', 'a letter of another alphabet, which stays as it is'],
    ])('"%s" becomes "%s" (%s)', (typed, clean) => {
        expect(normalizeFrameSerial(typed)).toBe(clean);
    });

    test.each([
        ['A', 'one letter'],
        ['1', 'one digit'],
        ['WTU-123-X', 'hyphens between'],
        ['A'.repeat(30), '30 characters'],
    ])('%s can be saved (%s)', (serial) => {
        expect(isValidFrameSerial(serial)).toBe(true);
    });

    test.each([
        ['A'.repeat(31), '31 characters'],
        ['---', 'only hyphens'],
        ['WTU.123', 'a period'],
        ['WTU–123', 'an en dash'],
        ['ÑTU123', 'a letter with a mark'],
        ['ıTU123', 'a letter of another alphabet'],
        ['ＷTU123', 'a full width letter'],
        ['', 'nothing'],
        [123, 'a number'],
    ])('%s cannot be saved (%s)', (serial) => {
        expect(isValidFrameSerial(serial)).toBe(false);
    });
});

describe('Registering a bicycle (#428)', () => {
    let findVehicle;
    let createVehicle;

    beforeEach(() => {
        findVehicle = jest.spyOn(Vehiculo, 'findOne').mockResolvedValue(null);
        jest.spyOn(Vehiculo, 'count').mockResolvedValue(0);
        createVehicle = jest.spyOn(Vehiculo, 'create').mockImplementation(async (values) => ({ id: VEHICLE_ID, ...values }));
    });

    test('a bicycle without a plate and with its visual description is registered, with no plate and no serial', async () => {
        // Act
        const res = await send('post', '/api/vehicles', NEW_BICYCLE);

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ plate: null, frameSerial: null, vehicleType: 'bicycle', visualDescription: 'Canasta delantera y sillín café' }), { transaction });
        expect(res.body.vehicle).toMatchObject({ plate: null, frameSerial: null });
    });

    test('a second bicycle is registered too: no plate is looked for, so the first one is not taken for a repeated plate', async () => {
        // Arrange: any search would find the first bicycle of the user
        findVehicle.mockResolvedValue(vehicle());

        // Act
        const res = await send('post', '/api/vehicles', NEW_BICYCLE);

        // Assert
        expect(res.status).toBe(201);
        expect(findVehicle).not.toHaveBeenCalled();
    });

    test.each([
        ['', 'empty'],
        [null, 'null'],
        [' - ', 'only spaces and hyphens'],
    ])('a plate that is %s (%s) is no plate, and the bicycle is registered', async (plate) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_BICYCLE, plate });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ plate: null }), { transaction });
    });

    test.each([
        ['ABC123', 'a car plate'],
        ['123ABC', 'a motocarro plate'],
    ])('a bicycle sent with %s (%s) answers 400 VALIDATION_ERROR on plate', async (plate) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_BICYCLE, plate });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'plate', msg: 'A bicycle has no plate' })]);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test.each([
        [undefined, 'not sent'],
        [null, 'null'],
        ['', 'empty'],
        ['    ', 'only spaces'],
    ])('a bicycle whose visual description is %s (%s) answers 400 VALIDATION_ERROR on visualDescription', async (visualDescription) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_BICYCLE, visualDescription });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'visualDescription', msg: 'A bicycle needs a visual description' })]);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a car still needs no visual description, and an empty one is not saved', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...EDIT_CAR, plate: 'ABC123', visualDescription: '' });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ plate: 'ABC123', frameSerial: null }), { transaction });
    });

    test('a car without a plate still answers 400 VALIDATION_ERROR on plate', async () => {
        // Act
        const res = await send('post', '/api/vehicles', EDIT_CAR);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'plate', msg: 'Plate is required' })]);
    });

    test('the frame serial is saved clean, and a free one is looked for among the vehicles', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_BICYCLE, frameSerial: ' wtu 123-x ' });

        // Assert
        expect(res.status).toBe(201);
        expect(findVehicle).toHaveBeenCalledWith({ where: { frameSerial: 'WTU123-X' } });
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ frameSerial: 'WTU123-X' }), { transaction });
    });

    test.each([
        ['', 'empty'],
        [null, 'null'],
        ['   ', 'only spaces'],
    ])('a frame serial that is %s (%s) is no serial', async (frameSerial) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_BICYCLE, frameSerial });

        // Assert
        expect(res.status).toBe(201);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ frameSerial: null }), { transaction });
        expect(findVehicle).not.toHaveBeenCalled();
    });

    test.each(['car', 'motorcycle', 'tricycle', 'truck'])('a %s sent with a frame serial answers 400 VALIDATION_ERROR on frameSerial', async (vehicleType) => {
        // Act: a brand of its list and a plate of its format
        const res = await send('post', '/api/vehicles', { ...EDIT_CAR, vehicleType, ...OF_TYPE[vehicleType], frameSerial: 'WTU123' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'frameSerial', msg: 'Only a bicycle has a frame serial' })]);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test.each([
        ['A'.repeat(31), '31 characters'],
        ['WTU.123', 'a period'],
        ['---', 'only hyphens'],
        [['WTU123'], 'a list'],
    ])('a frame serial %s (%s) answers 400 VALIDATION_ERROR on frameSerial', async (frameSerial) => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_BICYCLE, frameSerial });

        // Assert
        expect(res.status).toBe(400);
        expect(pathsOf(res)).toEqual(['frameSerial']);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a frame serial of 30 characters is registered', async () => {
        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_BICYCLE, frameSerial: 'A'.repeat(30) });

        // Assert
        expect(res.status).toBe(201);
    });

    test('a frame serial already registered answers 409 FRAME_SERIAL_ALREADY_REGISTERED and registers nothing', async () => {
        // Arrange
        findVehicle.mockImplementation(async ({ where }) => (where.frameSerial ? vehicle({ userId: 'another-user', frameSerial: 'WTU123' }) : null));

        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_BICYCLE, frameSerial: 'wtu 123' });

        // Assert
        expect(res.status).toBe(409);
        expect(res.body).toEqual({ code: 'FRAME_SERIAL_ALREADY_REGISTERED', message: 'This frame serial is already registered' });
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('the same serial registered at the same moment by another request answers 409 FRAME_SERIAL_ALREADY_REGISTERED, not 500', async () => {
        // Arrange: the check found nothing, but the unique index stops the second one
        createVehicle.mockRejectedValue(uniqueError('vehicles_frame_serial_active_unique'));

        // Act
        const res = await send('post', '/api/vehicles', { ...NEW_BICYCLE, frameSerial: 'WTU123' });

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('FRAME_SERIAL_ALREADY_REGISTERED');
    });

    test('the unique index of the plate still answers 409 PLATE_ALREADY_REGISTERED', async () => {
        // Arrange
        createVehicle.mockRejectedValue(uniqueError('vehicles_plate_active_unique'));

        // Act
        const res = await send('post', '/api/vehicles', { ...EDIT_CAR, plate: 'ABC123' });

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('PLATE_ALREADY_REGISTERED');
    });
});

describe('Editing a bicycle, and the type of a bicycle (#428)', () => {
    let findVehicle;

    beforeEach(() => {
        findVehicle = jest.spyOn(Vehiculo, 'findOne');
    });

    test.each(['car', 'motorcycle', 'tricycle', 'truck'])('a %s cannot become a bicycle: 400 VEHICLE_FIELD_LOCKED on vehicleType (#429)', async (vehicleType) => {
        // Arrange
        const actual = vehicle({ vehicleType, ...OF_TYPE[vehicleType] });
        findVehicle.mockResolvedValue(actual);

        // Act: the bicycle keeps the brand of the vehicle, so only the type changes
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { ...EDIT_BICYCLE, brand: OF_TYPE[vehicleType].brand });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VEHICLE_FIELD_LOCKED');
        expect(res.body.fields).toEqual(['vehicleType']);
        expect(actual.update).not.toHaveBeenCalled();
        expect(sequelize.transaction).not.toHaveBeenCalled();
    });

    test.each(['car', 'motorcycle', 'tricycle', 'truck'])('a bicycle cannot become a %s: 400 VEHICLE_FIELD_LOCKED on vehicleType, not INVALID_PLATE_FORMAT (#429)', async (vehicleType) => {
        // Arrange
        const actual = vehicle();
        findVehicle.mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { ...EDIT_BICYCLE, vehicleType });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VEHICLE_FIELD_LOCKED');
        expect(res.body.fields).toEqual(['vehicleType']);
        expect(actual.update).not.toHaveBeenCalled();
    });

    test('a bicycle is edited without a plate, and its serial is kept when it is not sent', async () => {
        // Arrange
        const actual = vehicle({ frameSerial: 'WTU123' });
        findVehicle.mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, EDIT_BICYCLE);

        // Assert
        expect(res.status).toBe(200);
        expect(actual.update).toHaveBeenCalledWith(SAVED_BICYCLE);
    });

    test('an empty serial removes the one saved', async () => {
        // Arrange
        const actual = vehicle({ frameSerial: 'WTU123' });
        findVehicle.mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { ...EDIT_BICYCLE, frameSerial: '' });

        // Assert
        expect(res.status).toBe(200);
        expect(actual.update).toHaveBeenCalledWith({ ...SAVED_BICYCLE, frameSerial: null });
    });

    test('a serial is added clean, after checking that no other vehicle has it', async () => {
        // Arrange
        const actual = vehicle();
        findVehicle.mockResolvedValueOnce(actual).mockResolvedValueOnce(null);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { ...EDIT_BICYCLE, frameSerial: ' wtu 123 ' });

        // Assert
        expect(res.status).toBe(200);
        expect(findVehicle).toHaveBeenLastCalledWith({ where: { frameSerial: 'WTU123', id: { [Op.ne]: VEHICLE_ID } } });
        expect(actual.update).toHaveBeenCalledWith({ ...SAVED_BICYCLE, frameSerial: 'WTU123' });
    });

    test('the serial of a bicycle is changed without sending the type, since the type saved counts (#429)', async () => {
        // Arrange: the edit without vehicleType or brand
        const actual = vehicle();
        findVehicle.mockResolvedValueOnce(actual).mockResolvedValueOnce(null);
        const { model, color, visualDescription } = EDIT_BICYCLE;

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { model, color, visualDescription, frameSerial: 'wtu-9' });

        // Assert
        expect(res.status).toBe(200);
        expect(actual.update).toHaveBeenCalledWith({ ...SAVED_BICYCLE, frameSerial: 'WTU-9' });
    });

    test('a serial of another vehicle answers 409 FRAME_SERIAL_ALREADY_REGISTERED and saves nothing', async () => {
        // Arrange
        const actual = vehicle();
        findVehicle.mockResolvedValueOnce(actual).mockResolvedValueOnce(vehicle({ id: 'another-bicycle', frameSerial: 'WTU123' }));

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { ...EDIT_BICYCLE, frameSerial: 'WTU123' });

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('FRAME_SERIAL_ALREADY_REGISTERED');
        expect(actual.update).not.toHaveBeenCalled();
    });

    test('a serial saved at the same moment by another request answers 409 FRAME_SERIAL_ALREADY_REGISTERED, not 500', async () => {
        // Arrange
        const actual = vehicle();
        actual.update.mockRejectedValue(uniqueError('vehicles_frame_serial_active_unique'));
        findVehicle.mockResolvedValueOnce(actual).mockResolvedValueOnce(null);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { ...EDIT_BICYCLE, frameSerial: 'WTU123' });

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('FRAME_SERIAL_ALREADY_REGISTERED');
    });

    test.each([
        [null, 'null'],
        ['', 'empty'],
        ['   ', 'only spaces'],
    ])('emptying the visual description of a bicycle (%s, %s) answers 400 VALIDATION_ERROR on visualDescription', async (visualDescription) => {
        // Arrange
        const actual = vehicle();
        findVehicle.mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { ...EDIT_BICYCLE, visualDescription });

        // Assert
        expect(res.status).toBe(400);
        expect(pathsOf(res)).toEqual(['visualDescription']);
        expect(actual.update).not.toHaveBeenCalled();
    });

    test('a car edited with a frame serial answers 400 VALIDATION_ERROR on frameSerial', async () => {
        // Arrange
        const actual = vehicle({ vehicleType: 'car', brand: 'Mazda', plate: 'ABC123' });
        findVehicle.mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { ...EDIT_CAR, frameSerial: 'WTU123' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'frameSerial', msg: 'Only a bicycle has a frame serial' })]);
        expect(actual.update).not.toHaveBeenCalled();
    });

    test('the rules of a bicycle follow the type saved: without the type in the body, its description is still required (#429)', async () => {
        // Arrange
        const actual = vehicle();
        findVehicle.mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { model: 'Zeus', color: 'Negro' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'visualDescription', msg: 'A bicycle needs a visual description' })]);
        expect(actual.update).not.toHaveBeenCalled();
    });

    test('a car edited without the type in the body still cannot get a frame serial (#429)', async () => {
        // Arrange
        const actual = vehicle({ vehicleType: 'car', brand: 'Mazda', plate: 'ABC123' });
        findVehicle.mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { model: '3', color: 'Rojo', frameSerial: 'WTU123' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'frameSerial', msg: 'Only a bicycle has a frame serial' })]);
        expect(actual.update).not.toHaveBeenCalled();
    });

    test('an empty serial on a car is no serial: the edit is saved with none (#429)', async () => {
        // Arrange
        const actual = vehicle({ vehicleType: 'car', brand: 'Mazda', plate: 'ABC123' });
        findVehicle.mockResolvedValue(actual);

        // Act
        const res = await send('put', `/api/vehicles/${VEHICLE_ID}`, { ...EDIT_CAR, frameSerial: '' });

        // Assert
        expect(res.status).toBe(200);
        expect(actual.update).toHaveBeenCalledWith({ model: '3', color: 'Rojo', visualDescription: undefined, frameSerial: null });
    });
});
