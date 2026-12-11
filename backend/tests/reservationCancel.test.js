const jwt = require('jsonwebtoken');
const request = require('supertest');

// The database is replaced by spies on the models (tests/setup.js: the tests
// never reach MySQL)
const { Usuario, Zona, Reserva, ParkingSpot, sequelize } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

// HU-16: cancelling a reservation: a paid one only before its entry time, one
// that is not paid yet also after it (#316), but only while its 15 minutes to
// pay last (#347). The times are in Colombia (UTC-5), and "now" is Monday
// 2026-11-16 at 8:00 a. m.
const colombia = (time) => new Date(`2026-11-16T${time}:00-05:00`);
const NOW = colombia('08:00');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ZONE_ID = '22222222-2222-4222-8222-222222222222';
const RESERVATION_ID = '44444444-4444-4444-8444-444444444444';
const SPOT_ID = '55555555-5555-4555-8555-555555555555';
const token = jwt.sign({ id: USER_ID, email: 'laura@correo.test', rol: 'user' }, process.env.JWT_SECRET);

let transaction;
let findReservation;

// A payment of the reservation, with its own update spy
const payment = (type, paymentStatus) => ({ type, paymentStatus, update: jest.fn() });

// A paid reservation from 10:00 a. m. to 12:00 p. m., unless the test changes it
function reservation(values = {}) {
    return {
        id: RESERVATION_ID,
        userId: USER_ID,
        zoneId: ZONE_ID,
        parkingSpotId: SPOT_ID,
        status: 'Active',
        startTime: colombia('10:00'),
        endTime: colombia('12:00'),
        payments: [payment('initial', 'Paid')],
        update: jest.fn(),
        ...values,
    };
}

// The spot and the zone are spied on only to check that they do not change
function arrange(reserva = reservation()) {
    findReservation = jest.spyOn(Reserva, 'findOne').mockResolvedValue(reserva);
    jest.spyOn(ParkingSpot, 'findByPk');
    jest.spyOn(Zona, 'findByPk');
    return reserva;
}

const cancel = () => request(app).patch(`/api/reservations/${RESERVATION_ID}/cancel`).set('Authorization', `Bearer ${token}`);

beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
    transaction = { LOCK: { UPDATE: 'UPDATE' }, commit: jest.fn(), rollback: jest.fn() };
    jest.spyOn(sequelize, 'transaction').mockResolvedValue(transaction);
    // The session of the user (auth middleware)
    jest.spyOn(Usuario, 'findByPk').mockResolvedValue({ id: USER_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, role: { name: 'user' } });
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe('When a reservation can be cancelled (HU-16)', () => {
    test('a reservation of another user answers 404 RESERVATION_NOT_FOUND', async () => {
        // Arrange: the reservation is only searched among the ones of this user
        arrange(null);

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('RESERVATION_NOT_FOUND');
        expect(findReservation).toHaveBeenCalledWith(expect.objectContaining({ where: { id: RESERVATION_ID, userId: USER_ID } }));
        expect(transaction.rollback).toHaveBeenCalled();
    });

    test('the reservation is read with a lock, so two cancellations at once cannot both cancel it', async () => {
        // Arrange
        arrange();

        // Act
        await cancel();

        // Assert
        expect(findReservation).toHaveBeenCalledWith(expect.objectContaining({ transaction, lock: 'UPDATE' }));
    });

    test.each([
        ['at its entry time', '08:00'],
        ['after its entry time', '07:00'],
    ])('a paid reservation (Active) %s answers 409 RESERVATION_ALREADY_STARTED', async (name, startTime) => {
        // Arrange
        const reserva = arrange(reservation({ startTime: colombia(startTime) }));

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('RESERVATION_ALREADY_STARTED');
        expect(reserva.update).not.toHaveBeenCalled();
        expect(transaction.rollback).toHaveBeenCalled();
    });

    test.each([
        ['Cancelled', '10:00'],
        ['Finished', '10:00'],
        ['Finished', '07:00'],
    ])('a reservation with status %s (entry at %s) answers 409 RESERVATION_NOT_CANCELLABLE', async (status, startTime) => {
        // Arrange
        const reserva = arrange(reservation({ status, startTime: colombia(startTime) }));

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('RESERVATION_NOT_CANCELLABLE');
        expect(reserva.update).not.toHaveBeenCalled();
    });

    test('a reservation that is not paid yet (Pending) can be cancelled', async () => {
        // Arrange: it was made at 7:55 a. m., so its 15 minutes to pay end at 8:10 a. m.
        const reserva = arrange(reservation({ status: 'Pending', holdExpiresAt: colombia('08:10'), payments: [] }));

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(200);
        expect(reserva.update).toHaveBeenCalledWith({ status: 'Cancelled', cancelledAt: NOW }, { transaction });
    });

    test.each([
        ['at its entry time', '08:00'],
        ['after its entry time', '07:50'],
    ])('a reservation that is not paid yet (Pending) can still be cancelled %s, while it waits for its payment (#316)', async (name, startTime) => {
        // Arrange: it was made at 7:50 a. m., so its 15 minutes to pay end at 8:05 a. m.
        const reserva = arrange(reservation({ status: 'Pending', startTime: colombia(startTime), holdExpiresAt: colombia('08:05'), payments: [] }));

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(200);
        expect(reserva.update).toHaveBeenCalledWith({ status: 'Cancelled', cancelledAt: NOW }, { transaction });
        expect(transaction.commit).toHaveBeenCalled();
    });
});

describe('When the 15 minutes to pay end (#347)', () => {
    // Nothing is saved: the reservation no longer holds its spot (#373), and
    // the expiration job marks it Expired
    function expectNothingChanged(reserva) {
        expect(reserva.update).not.toHaveBeenCalled();
        expect(transaction.commit).not.toHaveBeenCalled();
        expect(transaction.rollback).toHaveBeenCalled();
    }

    test.each([
        ['at that very moment', '08:00'],
        ['a minute later, before the job marks it Expired', '07:59'],
    ])('a reservation still Pending answers 400 RESERVATION_EXPIRED %s, like the payment', async (name, holdEnd) => {
        // Arrange: it was made 15 minutes before its holdExpiresAt
        const reserva = arrange(reservation({ status: 'Pending', holdExpiresAt: colombia(holdEnd), payments: [] }));

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(400);
        expect(res.body).toEqual({
            code: 'RESERVATION_EXPIRED',
            message: 'This reservation expired because it was not paid in time. Please make a new reservation.',
        });
        expectNothingChanged(reserva);
    });

    test('a Pending reservation whose entry time also passed answers 400 RESERVATION_EXPIRED', async () => {
        // Arrange: entry at 7:50 a. m., made at 7:44 a. m. and never paid
        const reserva = arrange(reservation({ status: 'Pending', startTime: colombia('07:50'), holdExpiresAt: colombia('07:59'), payments: [] }));

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('RESERVATION_EXPIRED');
        expectNothingChanged(reserva);
    });

    test('a reservation the job already marked Expired gets the same answer', async () => {
        // Arrange
        const reserva = arrange(reservation({ status: 'Expired', holdExpiresAt: colombia('07:59'), payments: [] }));

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('RESERVATION_EXPIRED');
        expectNothingChanged(reserva);
    });

    test('a millisecond before they end, it can still be cancelled', async () => {
        // Arrange
        const reserva = arrange(reservation({ status: 'Pending', holdExpiresAt: new Date(NOW.getTime() + 1), payments: [] }));

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(200);
        expect(reserva.update).toHaveBeenCalledWith({ status: 'Cancelled', cancelledAt: NOW }, { transaction });
        expect(transaction.commit).toHaveBeenCalled();
    });

    test('a paid reservation (Active) does not depend on them: it follows its entry time', async () => {
        // Arrange: the payment clears holdExpiresAt; even an old value left
        // there does not make it expired
        const reserva = arrange(reservation({ holdExpiresAt: colombia('07:00') }));

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(200);
        expect(reserva.update).toHaveBeenCalledWith({ status: 'Cancelled', cancelledAt: NOW }, { transaction });
    });
});

describe('Cancelling a reservation (HU-16)', () => {
    test('it is Cancelled in one transaction, and that alone frees its spot for its hours (#373)', async () => {
        // Arrange
        const reserva = arrange();

        // Act
        const res = await cancel();

        // Assert: no spot and no zone change, and none is locked
        expect(res.status).toBe(200);
        expect(reserva.update).toHaveBeenCalledWith({ status: 'Cancelled', cancelledAt: NOW }, { transaction });
        expect(ParkingSpot.findByPk).not.toHaveBeenCalled();
        expect(Zona.findByPk).not.toHaveBeenCalled();
        expect(transaction.commit).toHaveBeenCalled();
        expect(transaction.rollback).not.toHaveBeenCalled();
    });

    test('the initial payment and the paid extensions are refunded (HU-27 AC-14, HU-28)', async () => {
        // Arrange
        const initial = payment('initial', 'Paid');
        const extension = payment('extension', 'Paid');
        arrange(reservation({ payments: [initial, extension] }));

        // Act
        await cancel();

        // Assert
        expect(initial.update).toHaveBeenCalledWith({ paymentStatus: 'Refunded', refundedAt: NOW }, { transaction });
        expect(extension.update).toHaveBeenCalledWith({ paymentStatus: 'Refunded', refundedAt: NOW }, { transaction });
    });

    test('a payment that was not approved is not refunded', async () => {
        // Arrange
        const notApproved = payment('initial', 'Pending');
        arrange(reservation({ payments: [notApproved] }));

        // Act
        await cancel();

        // Assert
        expect(notApproved.update).not.toHaveBeenCalled();
    });
});

describe('The dates of a cancellation (#391)', () => {
    test('the reservation and each refunded payment save the same moment, the one of the request', async () => {
        // Arrange: a paid reservation with an extension paid in advance, and
        // a balance that was never approved
        const initial = payment('initial', 'Paid');
        const extension = payment('extension', 'Paid');
        const notApproved = payment('extension', 'Pending');
        const reserva = arrange(reservation({ payments: [initial, extension, notApproved] }));

        // Act
        const res = await cancel();

        // Assert: one moment for all of them, inside the same transaction
        expect(res.status).toBe(200);
        expect(reserva.update.mock.calls[0][0].cancelledAt).toEqual(NOW);
        expect(initial.update.mock.calls[0][0].refundedAt).toEqual(NOW);
        expect(extension.update.mock.calls[0][0].refundedAt).toEqual(NOW);
        expect(notApproved.update).not.toHaveBeenCalled();
    });

    test('a cancellation that is refused saves no date', async () => {
        // Arrange: a paid reservation that already started (#316)
        const initial = payment('initial', 'Paid');
        const reserva = arrange(reservation({ startTime: colombia('07:00'), payments: [initial] }));

        // Act
        const res = await cancel();

        // Assert
        expect(res.status).toBe(409);
        expect(reserva.update).not.toHaveBeenCalled();
        expect(initial.update).not.toHaveBeenCalled();
    });
});
