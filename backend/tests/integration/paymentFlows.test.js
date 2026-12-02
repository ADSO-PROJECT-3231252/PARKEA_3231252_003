// #381: paying, cancelling and paying a balance, against a real MySQL
// database. The unit tests replace the models with spies, so the locks,
// transactions and real SQL of these flows were never run by a test.
const request = require('supertest');
const { ParkingSpot, Pago, Reserva } = require('../../src/models');
const { app, inMinutes, MINUTE_MS, createUser, createZone, reserve } = require('./helpers');

const HOUR_MS = 60 * MINUTE_MS;

// POST /api/payments/:id, the first payment of a reservation (HU-17)
const pay = (cuenta, reservationId) => request(app)
    .post(`/api/payments/${reservationId}`)
    .set('Authorization', `Bearer ${cuenta.token}`)
    .send({ paymentMethod: 'pse' });

// POST /api/payments/:id/balance, what an open stay still owes (HU-27)
const payBalance = (cuenta, reservationId) => request(app)
    .post(`/api/payments/${reservationId}/balance`)
    .set('Authorization', `Bearer ${cuenta.token}`)
    .send({ paymentMethod: 'pse' });

// The same request sent `times` times at the same moment, like a double
// click or two tabs. Their statuses come back sorted.
async function atTheSameTime(times, send) {
    const answers = await Promise.all(Array.from({ length: times }, () => send()));
    return { answers, statuses: answers.map((res) => res.status).sort() };
}

describe('Reserve, pay and cancel (#381)', () => {
    test('the payment is refunded and the spot is free again for those hours', async () => {
        // Arrange: a zone of 1 spot, reserved and paid by ana from 60 to 120
        // minutes from now, so beto cannot take the same hours
        const zona = await createZone(1);
        const [ana, beto] = await Promise.all([createUser(), createUser()]);
        const start = inMinutes(60).toISOString();
        const end = inMinutes(120).toISOString();
        const created = await reserve(ana, zona, start, end);
        const { id } = created.body.reservation;
        expect((await pay(ana, id)).status).toBe(201);
        expect((await reserve(beto, zona, start, end)).status).toBe(409);

        // Act
        const cancelled = await request(app)
            .patch(`/api/reservations/${id}/cancel`)
            .set('Authorization', `Bearer ${ana.token}`);

        // Assert: the reservation and its payment, as MySQL keeps them
        expect(cancelled.status).toBe(200);
        expect((await Reserva.findByPk(id)).status).toBe('Cancelled');
        const pagos = await Pago.findAll({ where: { reservationId: id } });
        expect(pagos.map((pago) => [pago.type, pago.paymentStatus, Number(pago.amount)])).toEqual([['initial', 'Refunded', 2000]]);
        // Assert: beto can take those hours, and the spot was never changed
        expect((await reserve(beto, zona, start, end)).status).toBe(201);
        expect((await ParkingSpot.findAll({ where: { zoneId: zona.id } })).map((cupo) => cupo.status)).toEqual(['Available']);
    });
});

describe('Five first payments of one reservation at the same time (#381)', () => {
    test('one is approved, the others are refused, and the reservation has one payment', async () => {
        // Arrange
        const zona = await createZone(1);
        const ana = await createUser();
        const created = await reserve(ana, zona, inMinutes(60).toISOString(), inMinutes(120).toISOString());
        const { id } = created.body.reservation;

        // Act: five payments at the same moment
        const { answers, statuses } = await atTheSameTime(5, () => pay(ana, id));

        // Assert: the lock of the reservation lets one pay, and the others
        // find it already Active
        expect(statuses).toEqual([201, 400, 400, 400, 400]);
        const refused = answers.filter((res) => res.status === 400).map((res) => res.body.code);
        expect(new Set(refused)).toEqual(new Set(['RESERVATION_NOT_PENDING']));
        const pagos = await Pago.findAll({ where: { reservationId: id } });
        expect(pagos.map((pago) => [pago.type, pago.paymentStatus, Number(pago.amount)])).toEqual([['initial', 'Paid', 2000]]);
        const reserva = await Reserva.findByPk(id);
        expect(reserva.status).toBe('Active');
        expect(reserva.holdExpiresAt).toBeNull();
    });
});

describe('The balance of an open stay paid five times at the same time (#381)', () => {
    test('it is charged once', async () => {
        // Arrange: an open stay booked and paid through the API, whose entry
        // is moved 2 hours and 30 minutes back, and finished by its user:
        // 3 started hours at $2000, minus the first hour already paid
        const zona = await createZone(1);
        const ana = await createUser();
        const created = await reserve(ana, zona, inMinutes(5).toISOString(), undefined, { openEnded: true });
        const { id } = created.body.reservation;
        expect((await pay(ana, id)).status).toBe(201);
        const entry = new Date(Date.now() - 2.5 * HOUR_MS);
        await Reserva.update({ startTime: entry, endTime: new Date(entry.getTime() + 24 * HOUR_MS) }, { where: { id } });
        const finished = await request(app)
            .patch(`/api/reservations/${id}/finish`)
            .set('Authorization', `Bearer ${ana.token}`)
            .send({});
        expect(finished.status).toBe(200);
        expect(finished.body.charge).toMatchObject({ chargedHours: 3, total: 6000, paid: 2000, balance: 4000 });

        // Act: five payments of the balance at the same moment
        const { answers, statuses } = await atTheSameTime(5, () => payBalance(ana, id));

        // Assert: one is approved and the others find no pending balance
        expect(statuses).toEqual([200, 400, 400, 400, 400]);
        const refused = answers.filter((res) => res.status === 400).map((res) => res.body.code);
        expect(new Set(refused)).toEqual(new Set(['NO_PENDING_BALANCE']));
        const pagos = await Pago.findAll({ where: { reservationId: id } });
        const rows = pagos.map((pago) => [pago.type, pago.paymentStatus, Number(pago.amount)]);
        expect(rows.sort(([a], [b]) => a.localeCompare(b))).toEqual([
            ['balance', 'Paid', 4000],
            ['initial', 'Paid', 2000],
        ]);
        const charged = await Pago.sum('amount', { where: { reservationId: id, paymentStatus: 'Paid' } });
        expect(Number(charged)).toBe(6000);
    });
});
