// #381: the expiration job and the finish job, against a real MySQL
// database. Each reservation is booked and paid through the API, and then its
// times are moved back, so the job finds it as it would after that time.
const request = require('supertest');
const { Pago, Reserva } = require('../../src/models');
const { expirarReservasVencidas } = require('../../src/jobs/expirar-reservas.job');
const { finalizarReservasVencidas } = require('../../src/jobs/finalizar-reservas.job');
const { app, inMinutes, MINUTE_MS, createUser, createZone, reserve } = require('./helpers');

const HOUR_MS = 60 * MINUTE_MS;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// POST /api/payments/:id, the first payment of a reservation (HU-17)
const pay = (cuenta, reservationId) => request(app)
    .post(`/api/payments/${reservationId}`)
    .set('Authorization', `Bearer ${cuenta.token}`)
    .send({ paymentMethod: 'pse' });

// The payments of a reservation, as [type, status, amount], sorted by type
async function paymentsOf(reservationId) {
    const pagos = await Pago.findAll({ where: { reservationId } });
    return pagos
        .map((pago) => [pago.type, pago.paymentStatus, Number(pago.amount)])
        .sort(([a], [b]) => a.localeCompare(b));
}

// A reservation of a new account in a new zone of 1 spot, booked and paid
// through the API from 60 to 120 minutes from now, or as an open stay
async function paidReservation({ openEnded = false } = {}) {
    const zona = await createZone(1);
    const cuenta = await createUser();
    const created = openEnded
        ? await reserve(cuenta, zona, inMinutes(5).toISOString(), undefined, { openEnded: true })
        : await reserve(cuenta, zona, inMinutes(60).toISOString(), inMinutes(120).toISOString());
    const { id } = created.body.reservation;
    const paid = await pay(cuenta, id);
    if (paid.status !== 201) throw new Error(`The payment was not approved: ${paid.status} ${JSON.stringify(paid.body)}`);
    return { zona, cuenta, reserva: await Reserva.findByPk(id) };
}

// A date `ms` from now in whole seconds, since MySQL keeps no milliseconds
const wholeSecondsFromNow = (ms) => new Date(Math.floor((Date.now() + ms) / 1000) * 1000);

// Moves the entry of `reserva` to `entry` and its exit to `exit`
const moveTo = (reserva, entry, exit) => reserva.update({ startTime: entry, endTime: exit });

// The jobs write a line for every reservation they change, also the ones the
// other test files left behind; console.error stays, so a failure is seen
beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('The expiration job (#381)', () => {
    test('a reservation whose 15 minutes ended becomes Expired, without a payment', async () => {
        // Arrange
        const zona = await createZone(1);
        const ana = await createUser();
        const created = await reserve(ana, zona, inMinutes(60).toISOString(), inMinutes(120).toISOString());
        const reserva = await Reserva.findByPk(created.body.reservation.id);
        await reserva.update({ holdExpiresAt: inMinutes(-1) });

        // Act
        await expirarReservasVencidas();

        // Assert
        expect((await reserva.reload()).status).toBe('Expired');
        expect(await paymentsOf(reserva.id)).toEqual([]);
    });

    test('a reservation paid while the job runs is not touched', async () => {
        // Arrange: a reservation with 1 or 2 seconds left to pay (a whole
        // second, as MySQL keeps it). Its payment checks the deadline in
        // time and then stops, like a slow payment, until 2.5 seconds after
        // the deadline (payment.test.js does the same).
        const zona = await createZone(1);
        const ana = await createUser();
        const created = await reserve(ana, zona, inMinutes(60).toISOString(), inMinutes(120).toISOString());
        const { id } = created.body.reservation;
        const deadline = new Date(Math.ceil((Date.now() + 1000) / 1000) * 1000);
        await Reserva.update({ holdExpiresAt: deadline }, { where: { id } });
        const findOne = Pago.findOne.bind(Pago);
        jest.spyOn(Pago, 'findOne').mockImplementation(async (options) => {
            if (options?.where?.type === 'initial') await sleep(deadline.getTime() + 2500 - Date.now());
            return findOne(options);
        });

        // Act: the payment starts, and the job runs once the deadline passed,
        // while the payment still holds the lock of the reservation. The job
        // still reads it as Pending, and waits for that lock.
        const paying = pay(ana, id).then((res) => res);
        await sleep(deadline.getTime() + 1300 - Date.now());
        await expirarReservasVencidas();
        const paid = await paying;

        // Assert: when the job read it again with the lock, it was Active
        expect(paid.status).toBe(201);
        const reserva = await Reserva.findByPk(id);
        expect(reserva.status).toBe('Active');
        expect(reserva.holdExpiresAt).toBeNull();
        expect(await paymentsOf(id)).toEqual([['initial', 'Paid', 2000]]);
    }, 15000);
});

describe('The finish job (#381)', () => {
    test('a reservation with an exit time becomes Finished at it, with no balance', async () => {
        // Arrange: two paid reservations of one hour, one that ended a minute
        // ago and one that ends in a minute
        const ended = await paidReservation();
        const running = await paidReservation();
        await moveTo(ended.reserva, inMinutes(-61), inMinutes(-1));
        await moveTo(running.reserva, inMinutes(-59), inMinutes(1));

        // Act
        await finalizarReservasVencidas();

        // Assert
        expect((await ended.reserva.reload()).status).toBe('Finished');
        expect(await paymentsOf(ended.reserva.id)).toEqual([['initial', 'Paid', 2000]]);
        expect((await running.reserva.reload()).status).toBe('Active');
    });

    test('an open stay that reached 24 hours becomes Finished with its balance', async () => {
        // Arrange: an open stay keeps entry + 24 h as its exit (HU-27 AC-10).
        // Its entry goes 24 hours and 30 minutes back.
        const { reserva } = await paidReservation({ openEnded: true });
        const entry = wholeSecondsFromNow(-24.5 * HOUR_MS);
        const exit = new Date(entry.getTime() + 24 * HOUR_MS);
        expect(new Date(reserva.endTime).getTime() - new Date(reserva.startTime).getTime()).toBe(24 * HOUR_MS);
        await moveTo(reserva, entry, exit);

        // Act
        await finalizarReservasVencidas();

        // Assert: 24 hours at $2000, minus the first hour paid when it was booked
        await reserva.reload();
        expect(reserva.status).toBe('Finished');
        expect(new Date(reserva.endTime).getTime()).toBe(exit.getTime());
        expect(await paymentsOf(reserva.id)).toEqual([['balance', 'Pending', 46000], ['initial', 'Paid', 2000]]);
    });

    test('an open stay that reached the closing time of its zone becomes Finished with its balance', async () => {
        // Arrange: the exit of an open stay can be the closing time of its zone
        // (HU-29 AC-04). The job only reads the exit, so here it is moved to a
        // minute ago, 2 hours and 30 minutes after the entry.
        const { reserva } = await paidReservation({ openEnded: true });
        const closing = wholeSecondsFromNow(-MINUTE_MS);
        await moveTo(reserva, new Date(closing.getTime() - 2.5 * HOUR_MS), closing);

        // Act
        await finalizarReservasVencidas();

        // Assert: 3 started hours at $2000, minus the first hour, and the exit
        // stays at the closing time
        await reserva.reload();
        expect(reserva.status).toBe('Finished');
        expect(new Date(reserva.endTime).getTime()).toBe(closing.getTime());
        expect(await paymentsOf(reserva.id)).toEqual([['balance', 'Pending', 4000], ['initial', 'Paid', 2000]]);
    });

    test('running it again changes nothing and charges no second balance', async () => {
        // Arrange: an open stay that the job already finished
        const { reserva } = await paidReservation({ openEnded: true });
        await moveTo(reserva, inMinutes(-91), inMinutes(-1));
        await finalizarReservasVencidas();

        // Act
        await finalizarReservasVencidas();

        // Assert: 2 started hours at $2000, minus the first hour, once
        expect((await reserva.reload()).status).toBe('Finished');
        expect(await paymentsOf(reserva.id)).toEqual([['balance', 'Pending', 2000], ['initial', 'Paid', 2000]]);
    });
});
