// #391: the dates that the API and the jobs save, against a real MySQL
// database: when a reservation is created, cancelled or finished, when a
// payment is refunded, and when a zone is created and changed. Each
// reservation is booked and paid through the API.
const request = require('supertest');
const { Pago, Reserva, Zona } = require('../../src/models');
const { finalizarReservasVencidas } = require('../../src/jobs/finalizar-reservas.job');
const { app, inMinutes, MINUTE_MS, createUser, createZone, reserve, adminToken } = require('./helpers');

const HOUR_MS = 60 * MINUTE_MS;

// MySQL keeps no milliseconds, and each step of a test takes some time: a
// date saved "now" is within these seconds of the moment the test checks it
const SECONDS = 5;
const expectNow = (date) => {
    expect(date).toBeInstanceOf(Date);
    expect(Math.abs(date.getTime() - Date.now())).toBeLessThan(SECONDS * 1000);
};

// POST /api/payments/:id, the first payment of a reservation (HU-17)
const pay = (cuenta, reservationId) => request(app)
    .post(`/api/payments/${reservationId}`)
    .set('Authorization', `Bearer ${cuenta.token}`)
    .send({ paymentMethod: 'pse' });

const as = (cuenta) => ({ Authorization: `Bearer ${cuenta.token}` });

// The jobs write a line for every reservation they change, also the ones the
// other test files left behind; console.error stays, so a failure is seen
beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('The dates of a reservation (#391)', () => {
    test('a new reservation saves when it was created, and the list and the detail send it', async () => {
        // Arrange
        const zona = await createZone(1);
        const cuenta = await createUser();

        // Act
        const created = await reserve(cuenta, zona, inMinutes(60).toISOString(), inMinutes(120).toISOString());

        // Assert: saved, with no cancellation or end yet
        expect(created.status).toBe(201);
        const reserva = await Reserva.findByPk(created.body.reservation.id);
        expectNow(reserva.created_at);
        expect(reserva.cancelledAt).toBeNull();
        expect(reserva.finishedAt).toBeNull();
        // The answer of POST, the detail and the list send the same moment
        const saved = reserva.created_at.toISOString();
        expect(created.body.reservation.created_at).toBe(saved);
        const detail = await request(app).get(`/api/reservations/${reserva.id}`).set(as(cuenta));
        expect(detail.body.reservation).toMatchObject({ createdAt: saved, cancelledAt: null, finishedAt: null });
        const list = await request(app).get('/api/reservations').set(as(cuenta));
        expect(list.body.reservations[0]).toMatchObject({ id: reserva.id, createdAt: saved, cancelledAt: null, finishedAt: null });
    });

    test('cancelling a paid reservation saves when it was cancelled, and its refunded payment the same moment', async () => {
        // Arrange
        const zona = await createZone(1);
        const cuenta = await createUser();
        const created = await reserve(cuenta, zona, inMinutes(60).toISOString(), inMinutes(120).toISOString());
        const { id } = created.body.reservation;
        expect((await pay(cuenta, id)).status).toBe(201);

        // Act
        const cancelled = await request(app).patch(`/api/reservations/${id}/cancel`).set(as(cuenta));

        // Assert
        expect(cancelled.status).toBe(200);
        const reserva = await Reserva.findByPk(id);
        const [pago] = await Pago.findAll({ where: { reservationId: id } });
        expect(reserva.status).toBe('Cancelled');
        expect(pago.paymentStatus).toBe('Refunded');
        expectNow(reserva.cancelledAt);
        expect(pago.refundedAt).toEqual(reserva.cancelledAt);
        expect(reserva.finishedAt).toBeNull();
        const detail = await request(app).get(`/api/reservations/${id}`).set(as(cuenta));
        expect(detail.body.reservation.cancelledAt).toBe(reserva.cancelledAt.toISOString());
    });

    test('a reservation cancelled before its payment saves when it was cancelled, with no refund', async () => {
        // Arrange
        const zona = await createZone(1);
        const cuenta = await createUser();
        const created = await reserve(cuenta, zona, inMinutes(60).toISOString(), inMinutes(120).toISOString());
        const { id } = created.body.reservation;

        // Act
        const cancelled = await request(app).patch(`/api/reservations/${id}/cancel`).set(as(cuenta));

        // Assert
        expect(cancelled.status).toBe(200);
        expectNow((await Reserva.findByPk(id)).cancelledAt);
        expect(await Pago.count({ where: { reservationId: id } })).toBe(0);
    });

    test('an open stay finished by its user saves when it was finished', async () => {
        // Arrange: an open stay, paid and then moved an hour back, so it
        // already started
        const zona = await createZone(1);
        const cuenta = await createUser();
        const created = await reserve(cuenta, zona, inMinutes(5).toISOString(), undefined, { openEnded: true });
        const { id } = created.body.reservation;
        expect((await pay(cuenta, id)).status).toBe(201);
        const reserva = await Reserva.findByPk(id);
        await reserva.update({ startTime: new Date(Date.now() - HOUR_MS), endTime: new Date(Date.now() + 23 * HOUR_MS) });

        // Act
        const finished = await request(app).patch(`/api/reservations/${id}/finish`).set(as(cuenta));

        // Assert
        expect(finished.status).toBe(200);
        await reserva.reload();
        expect(reserva.status).toBe('Finished');
        expectNow(reserva.finishedAt);
        expect(reserva.cancelledAt).toBeNull();
    });

    test('a stay finished by the job saves the moment of the run, after its exit time', async () => {
        // Arrange: a paid reservation whose exit time passed a minute ago
        const zona = await createZone(1);
        const cuenta = await createUser();
        const created = await reserve(cuenta, zona, inMinutes(60).toISOString(), inMinutes(120).toISOString());
        const { id } = created.body.reservation;
        expect((await pay(cuenta, id)).status).toBe(201);
        const reserva = await Reserva.findByPk(id);
        await reserva.update({ startTime: new Date(Date.now() - HOUR_MS), endTime: new Date(Date.now() - MINUTE_MS) });

        // Act
        await finalizarReservasVencidas();

        // Assert
        await reserva.reload();
        expect(reserva.status).toBe('Finished');
        expectNow(reserva.finishedAt);
        expect(reserva.finishedAt.getTime()).toBeGreaterThan(reserva.endTime.getTime());
    });
});

describe('The dates of a zone (#391)', () => {
    test('a new zone saves when it was created; a change saves when it was changed; the API sends neither', async () => {
        // Arrange
        const zona = await createZone(1);
        expectNow(zona.created_at);
        expect(zona.updated_at).toEqual(zona.created_at);
        // The saved moments are moved an hour back, so the change is seen
        const hourAgo = new Date(Math.floor((Date.now() - HOUR_MS) / 1000) * 1000);
        await Zona.update({ created_at: hourAgo, updated_at: hourAgo }, { where: { id: zona.id }, silent: true });

        // Act: the administrator turns it off
        const toggled = await request(app).patch(`/api/zones/${zona.id}/toggle`).set('Authorization', `Bearer ${await adminToken()}`).send({ isActive: false });

        // Assert
        expect(toggled.status).toBe(200);
        await zona.reload();
        expect(zona.created_at).toEqual(hourAgo);
        expectNow(zona.updated_at);
        expect(toggled.body.zone).not.toHaveProperty('created_at');
        expect(toggled.body.zone).not.toHaveProperty('updated_at');
        const read = await request(app).get(`/api/zones/${zona.id}`);
        expect(read.body.zone).not.toHaveProperty('created_at');
        expect(read.body.zone).not.toHaveProperty('updated_at');
    });
});
