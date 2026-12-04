const jwt = require('jsonwebtoken');
const request = require('supertest');

// The database is replaced by spies on the models (tests/setup.js: the tests
// never reach MySQL)
const { Usuario, Zona, ZoneSchedule, Reserva, Vehiculo } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

// #428: the detail and the list of the reservations send the vehicle with its
// type and its frame serial, and a bicycle with no plate (null), so the
// screens can show "Sin placa". The times are in Colombia (UTC-5); "now" is
// Monday 2026-11-16 at 8:00 a. m.
const colombia = (time, date = '2026-11-16') => new Date(`${date}T${time}:00-05:00`);
const NOW = colombia('08:00');
const USER_ID = '11111111-1111-4111-8111-111111111111';
const ZONE_ID = '22222222-2222-4222-8222-222222222222';
const VEHICLE_ID = '33333333-3333-4333-8333-333333333333';
const RESERVATION_ID = '44444444-4444-4444-8444-444444444444';
const token = jwt.sign({ id: USER_ID, email: 'laura@correo.test', rol: 'user' }, process.env.JWT_SECRET);

const BICYCLE = { id: VEHICLE_ID, plate: null, vehicleType: 'bicycle', frameSerial: 'WTU123-X', brand: 'GW', model: 'Zeus', color: 'Negro' };

// A Pending reservation of a bicycle for today from 10:00 a. m. to
// 12:00 p. m. in spot 3, read with its zone, vehicle, payments and spot
function reservation(values = {}) {
    return {
        id: RESERVATION_ID,
        status: 'Pending',
        openEnded: false,
        parkingSpotId: 'spot-3',
        spotNumber: 3,
        startTime: colombia('10:00'),
        endTime: colombia('12:00'),
        holdExpiresAt: colombia('08:15'),
        appliedHourlyRate: '500.00',
        zone: Zona.build(
            { id: ZONE_ID, name: 'Centro', address: 'Calle 1', isActive: true, open24h: true, schedules: [] },
            { include: [{ model: ZoneSchedule, as: 'schedules' }] },
        ),
        vehicle: BICYCLE,
        payments: [],
        parkingSpot: { vehicleType: 'bicycle' },
        ...values,
    };
}

const getDetail = () => request(app).get(`/api/reservations/${RESERVATION_ID}`).set('Authorization', `Bearer ${token}`);
const getList = () => request(app).get('/api/reservations').set('Authorization', `Bearer ${token}`);
const vehicleInclude = (options) => options.include.find((include) => include.as === 'vehicle');

beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
    // The session of the user (auth middleware, with the current terms accepted, #376)
    jest.spyOn(Usuario, 'findByPk').mockResolvedValue({ id: USER_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, roleId: 'role-user', role: { name: 'user' } });
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe('The vehicle in the detail of a reservation (#428)', () => {
    test('a bicycle is sent with no plate, its type and its frame serial', async () => {
        // Arrange
        jest.spyOn(Reserva, 'findOne').mockResolvedValue(reservation());

        // Act
        const res = await getDetail();

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reservation.vehicle).toEqual(BICYCLE);
    });

    test('a car is sent with its plate, its type and no frame serial', async () => {
        // Arrange: a vehicle read without the serial gives null, never undefined
        const car = { id: VEHICLE_ID, plate: 'ABC123', vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo' };
        jest.spyOn(Reserva, 'findOne').mockResolvedValue(reservation({ vehicle: car }));

        // Act
        const res = await getDetail();

        // Assert
        expect(res.body.reservation.vehicle).toEqual({ ...car, frameSerial: null });
    });
});

describe('The vehicle in the list of the reservations (#428)', () => {
    test('is read with its type and its frame serial, and a bicycle is sent with no plate', async () => {
        // Arrange
        const findAll = jest.spyOn(Reserva, 'findAndCountAll').mockResolvedValue({ count: 1, rows: [reservation()] });

        // Act
        const res = await getList();

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reservations[0].vehicle).toEqual(BICYCLE);
        expect(vehicleInclude(findAll.mock.calls[0][0])).toEqual({
            model: Vehiculo,
            as: 'vehicle',
            paranoid: false,
            attributes: ['id', 'plate', 'vehicleType', 'frameSerial', 'brand', 'model', 'color'],
        });
    });
});
