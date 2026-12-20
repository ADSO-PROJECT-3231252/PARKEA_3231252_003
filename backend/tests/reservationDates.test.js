const jwt = require('jsonwebtoken');
const request = require('supertest');

// The database is replaced by spies on the models (tests/setup.js: the tests
// never reach MySQL)
const { Usuario, Zona, ZoneSchedule, Reserva, Pago } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

// #391: a reservation saves when it was created, cancelled and finished, a
// payment when it was refunded, and a zone when it was created and changed.
// The list and the detail of the reservations send the three dates of the
// reservation; the API does not send the dates of a zone. The times are in
// Colombia (UTC-5); "now" is Monday 2026-11-16 at 8:00 a. m.
const colombia = (time, date = '2026-11-16') => new Date(`${date}T${time}:00-05:00`);
const NOW = colombia('08:00');
const USER_ID = '11111111-1111-4111-8111-111111111111';
const ZONE_ID = '22222222-2222-4222-8222-222222222222';
const VEHICLE_ID = '33333333-3333-4333-8333-333333333333';
const RESERVATION_ID = '44444444-4444-4444-8444-444444444444';
const token = jwt.sign({ id: USER_ID, email: 'laura@correo.test', rol: 'user' }, process.env.JWT_SECRET);

// A reservation of yesterday, made at 6:50 a. m. for 7:00 to 9:00 a. m. and
// cancelled at 6:58 a. m., read with its zone, vehicle, payments and spot
function reservation(values = {}) {
    return {
        id: RESERVATION_ID,
        status: 'Cancelled',
        openEnded: false,
        parkingSpotId: 'spot-3',
        spotNumber: 3,
        startTime: colombia('07:00', '2026-11-15'),
        endTime: colombia('09:00', '2026-11-15'),
        holdExpiresAt: null,
        appliedHourlyRate: '3000.00',
        created_at: colombia('06:50', '2026-11-15'),
        cancelledAt: colombia('06:58', '2026-11-15'),
        finishedAt: null,
        zone: Zona.build(
            { id: ZONE_ID, name: 'Centro', address: 'Calle 1', isActive: true, open24h: true, schedules: [] },
            { include: [{ model: ZoneSchedule, as: 'schedules' }] },
        ),
        vehicle: { id: VEHICLE_ID, plate: 'ABC123', vehicleType: 'car', frameSerial: null, brand: 'Mazda', model: '3', color: 'Rojo' },
        payments: [{ amount: '6000.00', paymentStatus: 'Refunded', type: 'initial' }],
        parkingSpot: { vehicleType: 'car' },
        ...values,
    };
}

const getDetail = () => request(app).get(`/api/reservations/${RESERVATION_ID}`).set('Authorization', `Bearer ${token}`);
const getList = () => request(app).get('/api/reservations').set('Authorization', `Bearer ${token}`);

beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
    // The session of the user (auth middleware, with the current terms accepted, #376)
    jest.spyOn(Usuario, 'findByPk').mockResolvedValue({ id: USER_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, roleId: 'role-user', role: { name: 'user' } });
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe('The columns of the dates (#391)', () => {
    test('a reservation saves created_at when it is created, and has no updated_at', () => {
        // Assert
        expect(Reserva.options.timestamps).toBe(true);
        expect(Reserva.options.createdAt).toBe('created_at');
        expect(Reserva.rawAttributes.created_at.field).toBe('created_at');
        expect(Reserva.options.updatedAt).toBe(false);
        expect(Reserva.rawAttributes.updatedAt).toBeUndefined();
        expect(Reserva.rawAttributes.updated_at).toBeUndefined();
    });

    test('a reservation has cancelled_at and finished_at, empty until it happens', () => {
        // Assert
        expect(Reserva.rawAttributes.cancelledAt).toMatchObject({ field: 'cancelled_at', allowNull: true });
        expect(Reserva.rawAttributes.finishedAt).toMatchObject({ field: 'finished_at', allowNull: true });
        expect(Reserva.build({}).cancelledAt).toBeUndefined();
    });

    test('a payment has refunded_at, empty until it is refunded', () => {
        // Assert
        expect(Pago.rawAttributes.refundedAt).toMatchObject({ field: 'refunded_at', allowNull: true });
    });

    test('a zone saves created_at and updated_at, which are NULL for the zones before #391', () => {
        // Assert
        expect(Zona.options.timestamps).toBe(true);
        expect(Zona.rawAttributes.created_at).toMatchObject({ field: 'created_at', allowNull: true });
        expect(Zona.rawAttributes.updated_at).toMatchObject({ field: 'updated_at', allowNull: true });
    });

    test('the API does not send the dates of a zone', () => {
        // Arrange
        const zona = Zona.build({ id: ZONE_ID, name: 'Centro', created_at: colombia('07:00'), updated_at: colombia('07:30') });

        // Act
        const sent = zona.toJSON();

        // Assert
        expect(zona.created_at).toEqual(colombia('07:00'));
        expect(sent).not.toHaveProperty('created_at');
        expect(sent).not.toHaveProperty('updated_at');
        expect(sent).toMatchObject({ id: ZONE_ID, name: 'Centro' });
    });
});

describe('The dates in the detail of a reservation (#391)', () => {
    test('a cancelled reservation is sent with when it was created and cancelled', async () => {
        // Arrange
        jest.spyOn(Reserva, 'findOne').mockResolvedValue(reservation());

        // Act
        const res = await getDetail();

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reservation).toMatchObject({
            createdAt: '2026-11-15T11:50:00.000Z',
            cancelledAt: '2026-11-15T11:58:00.000Z',
            finishedAt: null,
        });
    });

    test('a finished one is sent with when it finished', async () => {
        // Arrange
        jest.spyOn(Reserva, 'findOne').mockResolvedValue(reservation({ status: 'Finished', cancelledAt: null, finishedAt: colombia('09:00', '2026-11-15') }));

        // Act
        const res = await getDetail();

        // Assert
        expect(res.body.reservation).toMatchObject({ cancelledAt: null, finishedAt: '2026-11-15T14:00:00.000Z' });
    });

    test('the zone of the detail has no dates', async () => {
        // Arrange
        jest.spyOn(Reserva, 'findOne').mockResolvedValue(reservation());

        // Act
        const res = await getDetail();

        // Assert
        expect(res.body.reservation.zone).not.toHaveProperty('created_at');
        expect(res.body.reservation.zone).not.toHaveProperty('updated_at');
    });
});

describe('The dates in the list of the reservations (#391)', () => {
    test('each reservation is sent with when it was created, cancelled and finished', async () => {
        // Arrange
        const rows = [
            reservation(),
            reservation({ id: 'r-2', status: 'Finished', cancelledAt: null, finishedAt: colombia('09:00', '2026-11-15'), payments: [{ amount: '6000.00', paymentStatus: 'Paid', type: 'initial' }] }),
        ];
        jest.spyOn(Reserva, 'findAndCountAll').mockResolvedValue({ count: rows.length, rows });

        // Act
        const res = await getList();

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reservations.map(({ createdAt, cancelledAt, finishedAt }) => ({ createdAt, cancelledAt, finishedAt }))).toEqual([
            { createdAt: '2026-11-15T11:50:00.000Z', cancelledAt: '2026-11-15T11:58:00.000Z', finishedAt: null },
            { createdAt: '2026-11-15T11:50:00.000Z', cancelledAt: null, finishedAt: '2026-11-15T14:00:00.000Z' },
        ]);
    });
});
