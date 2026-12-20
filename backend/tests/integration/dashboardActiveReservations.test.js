// #377: "Reservas activas" of the dashboard counts the reservations whose time
// crosses the range, the ones running and the ones already used, against a
// real MySQL database. Before, it counted only the ones still Active, so a
// stay that ended 3 days ago was not in the last 7 days while its payment was
// in the revenue.
const request = require('supertest');
const { colombiaDay } = require('../../src/utils/zoneHours');
const { Reserva, Pago } = require('../../src/models');
const { app, inMinutes, createUser, adminToken, createZone } = require('./helpers');

const HOUR = 60;
const DAY = 24 * HOUR;
const RANGES = ['today', 'week', 'month'];

// The metrics of the dashboard for each range
async function metricsByRange() {
    const token = await adminToken();
    const metrics = {};
    for (const range of RANGES) {
        const res = await request(app)
            .get(`/api/admin/dashboard?range=${range}`)
            .set('Authorization', `Bearer ${token}`);
        if (res.status !== 200) throw new Error(`The dashboard answered ${res.status} ${JSON.stringify(res.body)}`);
        metrics[range] = res.body.metrics;
    }
    return metrics;
}

// What `field` grew in each range between two readings. The database keeps
// the reservations of the other tests, so only the difference is checked.
const growth = (before, after, field) => Object.fromEntries(
    RANGES.map((range) => [range, after[range][field] - before[range][field]]),
);

describe('The active reservations of the dashboard cross the range (#377)', () => {
    let cuenta;
    let zona;

    // A reservation of the car of the account, from `start` to `end`
    // minutes from now
    const reservation = (start, end, values = {}) => Reserva.create({
        userId: cuenta.usuario.id,
        zoneId: zona.id,
        vehicleId: cuenta.vehiculo.id,
        spotNumber: 1,
        startTime: inMinutes(start),
        endTime: inMinutes(end),
        status: 'Active',
        appliedHourlyRate: 2000,
        ...values,
    });

    beforeAll(async () => {
        cuenta = await createUser();
        zona = await createZone(1);
    });

    test('the running and the used ones count in the ranges they cross, and the ones never used never count', async () => {
        // Arrange
        const before = await metricsByRange();

        // Running now: in the three ranges
        await reservation(-30, 30);
        // An open stay that started 2 hours ago keeps entry + 24 h as its exit
        await reservation(-2 * HOUR, 22 * HOUR, { openEnded: true });
        // Paid and finished 3 days ago: in the last 7 and the last 30 days
        const threeDaysAgo = await reservation(-3 * DAY - 2 * HOUR, -3 * DAY, { status: 'Finished' });
        await Pago.create({
            reservationId: threeDaysAgo.id,
            amount: 4000,
            paymentStatus: 'Paid',
            paymentMethod: 'pse',
            paidAt: inMinutes(-3 * DAY - 2 * HOUR),
        });
        // Finished 10 days ago: only in the last 30 days
        await reservation(-10 * DAY - 2 * HOUR, -10 * DAY, { status: 'Finished' });
        // Finished 40 days ago: in none
        await reservation(-40 * DAY - 2 * HOUR, -40 * DAY, { status: 'Finished' });
        // Paid but it starts in 2 hours: in none yet
        await reservation(2 * HOUR, 3 * HOUR);
        // Never used: in none, although their time crosses the three ranges
        await reservation(-3 * DAY, 30, { status: 'Cancelled' });
        await reservation(-3 * DAY, 30, { status: 'Expired' });
        await reservation(-10, 50, { status: 'Pending', holdExpiresAt: inMinutes(5) });

        // Act
        const after = await metricsByRange();

        // Assert
        expect(growth(before, after, 'activeReservations')).toEqual({ today: 2, week: 3, month: 4 });
        // The payment of 3 days ago is in the revenue of the same ranges as its reservation
        expect(growth(before, after, 'revenue')).toEqual({ today: 0, week: 4000, month: 4000 });
    });

    test('the counts of three active zones add up to the increase in active reservations for each range (HU-22 AC-05, #501)', async () => {
        // Arrange: use fresh zones because the database also holds other tests' reservations.
        const first = await createZone(1);
        const second = await createZone(1);
        const empty = await createZone(1);
        const token = await adminToken();
        const before = await metricsByRange();
        const { midnight } = colombiaDay(new Date());

        // A stay that began yesterday and ended exactly at the start of today still counts.
        await reservation(-60, 0, {
            zoneId: first.id,
            status: 'Finished',
            startTime: new Date(midnight - 60 * 60 * 1000),
            endTime: new Date(midnight),
        });
        await reservation(-30, 30, { zoneId: second.id });
        await reservation(-3 * DAY - HOUR, -3 * DAY, { zoneId: first.id, status: 'Finished' });
        await reservation(-10 * DAY - HOUR, -10 * DAY, { zoneId: second.id, status: 'Finished' });
        await reservation(-40 * DAY - HOUR, -40 * DAY, { zoneId: first.id, status: 'Finished' });
        await reservation(HOUR, 2 * HOUR, { zoneId: second.id });
        for (const status of ['Pending', 'Cancelled', 'Expired']) {
            await reservation(0, 30, { zoneId: empty.id, status });
        }

        // Act
        const after = await metricsByRange();
        const increase = growth(before, after, 'activeReservations');
        const expected = { today: [1, 1, 0], week: [2, 1, 0], month: [2, 2, 0] };
        for (const range of RANGES) {
            const res = await request(app)
                .get(`/api/admin/dashboard/reservations-by-zone?range=${range}`)
                .set('Authorization', `Bearer ${token}`);

            // Assert
            expect(res.status).toBe(200);
            const counts = [first, second, empty].map((zone) =>
                res.body.reservationsByZone.find((row) => row.zoneId === zone.id)?.reservationCount);
            expect(counts).toEqual(expected[range]);
            expect(counts.reduce((sum, count) => sum + count, 0)).toBe(increase[range]);
        }
    });
});
