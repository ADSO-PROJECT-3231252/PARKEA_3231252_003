// #428: bicycles and motocarros in the zones (HU-31), against a real MySQL
// database: a zone with the five types, what the user and the administrator
// see, the free spots of each type for some hours, and the occupancy and the
// full-zone alerts of the dashboard. The types have the same rules as the
// others: 1 to 500 spots and a rate greater than 0.
const request = require('supertest');
const { sequelize } = require('../../src/models');
const { app, inMinutes, unique, createUser, adminToken, createZone } = require('./helpers');

const run = (sql, replacements) => sequelize.query(sql, { replacements });
const type = (vehicleType, totalSlots, hourlyRate) => ({ vehicleType, totalSlots, hourlyRate });
const asAdmin = async (req) => req.set('Authorization', `Bearer ${await adminToken()}`);
const body = (name, vehicleTypes) => ({ name, address: 'Calle 1 # 2-3', latitude: 4.8133, longitude: -75.6961, open24h: true, vehicleTypes });
const ask = (zona, vehicleType) => request(app)
    .get(`/api/zones/${zona.id}/availability`)
    .query({ startTime: inMinutes(60), endTime: inMinutes(120), vehicleType });

// The five types, sent in another order than the one of the screens
const FIVE_TYPES = [type('truck', 2, 5000), type('bicycle', 3, 500), type('car', 4, 2500), type('tricycle', 1, 1500), type('motorcycle', 2, 1000)];

// The spots of a zone, as "type number", by type and number
async function spotsOf(zoneId) {
    const [rows] = await run('SELECT vehicle_type AS vehicleType, spot_number AS spotNumber FROM parking_spots WHERE zone_id = :zoneId ORDER BY vehicle_type, spot_number', { zoneId });
    return rows.map((row) => `${row.vehicleType} ${row.spotNumber}`);
}

// A Pending reservation that holds the only motocarro spot of the zone for an
// hour from now, written by hand
async function holdTheMotocarroSpot(zona) {
    const cuenta = await createUser();
    await run(`
        INSERT INTO reservations (id, user_id, zone_id, vehicle_id, start_time, end_time, spot_number, status, hold_expires_at, parking_spot_id, open_ended, applied_hourly_rate)
        SELECT UUID(), :user, :zone, :vehicle, :start, :end, s.spot_number, 'Pending', :hold, s.id, 0, 1500
        FROM parking_spots AS s WHERE s.zone_id = :zone AND s.vehicle_type = 'tricycle' AND s.spot_number = 1
    `, { user: cuenta.usuario.id, zone: zona.id, vehicle: cuenta.vehiculo.id, start: inMinutes(-5), end: inMinutes(55), hold: inMinutes(15) });
}

describe('A zone with the five vehicle types (#428, HU-31)', () => {
    let created;

    beforeAll(async () => {
        created = await asAdmin(request(app).post('/api/zones').send(body(`Zona ${unique()}`, FIVE_TYPES)));
    });

    test('is created with the spots of each type numbered from 1', async () => {
        // Assert
        expect(created.status).toBe(201);
        expect(await spotsOf(created.body.zone.id)).toEqual([
            'car 1', 'car 2', 'car 3', 'car 4',
            'motorcycle 1', 'motorcycle 2',
            'bicycle 1', 'bicycle 2', 'bicycle 3',
            'tricycle 1',
            'truck 1', 'truck 2',
        ]);
    });

    test('the user sees its five types in the order of the screens, and the sums', async () => {
        // Act
        const detail = await request(app).get(`/api/zones/${created.body.zone.id}`);

        // Assert
        expect(detail.body.zone).toMatchObject({ totalSlots: 12, availableSlots: 12 });
        expect(detail.body.zone.vehicleTypes).toEqual([
            { vehicleType: 'car', totalSlots: 4, availableSlots: 4, hourlyRate: 2500 },
            { vehicleType: 'motorcycle', totalSlots: 2, availableSlots: 2, hourlyRate: 1000 },
            { vehicleType: 'bicycle', totalSlots: 3, availableSlots: 3, hourlyRate: 500 },
            { vehicleType: 'tricycle', totalSlots: 1, availableSlots: 1, hourlyRate: 1500 },
            { vehicleType: 'truck', totalSlots: 2, availableSlots: 2, hourlyRate: 5000 },
        ]);
    });

    test.each([
        ['bicycle', 3, 500],
        ['tricycle', 1, 1500],
    ])('the free %s spots for some hours are asked as for any type', async (vehicleType, totalSlots, hourlyRate) => {
        // Act
        const res = await ask(created.body.zone, vehicleType);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ vehicleType, availableSlots: totalSlots, totalSlots, hourlyRate });
    });

    test('the dashboard shows the occupancy of the five types, and a full type of motocarros as an alert', async () => {
        // Arrange
        await holdTheMotocarroSpot(created.body.zone);

        // Act
        const occupancy = await asAdmin(request(app).get('/api/admin/dashboard/occupancy'));
        const alerts = await asAdmin(request(app).get('/api/admin/dashboard/alerts'));

        // Assert
        const ours = occupancy.body.occupancy.find((zona) => zona.zoneId === created.body.zone.id);
        expect(ours.vehicleTypes).toEqual([
            { vehicleType: 'car', totalSlots: 4, occupiedSlots: 0 },
            { vehicleType: 'motorcycle', totalSlots: 2, occupiedSlots: 0 },
            { vehicleType: 'bicycle', totalSlots: 3, occupiedSlots: 0 },
            { vehicleType: 'tricycle', totalSlots: 1, occupiedSlots: 1 },
            { vehicleType: 'truck', totalSlots: 2, occupiedSlots: 0 },
        ]);
        const fullTypes = alerts.body.alerts.filter((alert) => alert.zoneId === created.body.zone.id).map((alert) => alert.vehicleType);
        expect(fullTypes).toEqual(['tricycle']);
    });

    test('a type left out when the zone is edited is turned off, and the user no longer sees it', async () => {
        // Act: the bicycles are left out
        const edited = await asAdmin(request(app).put(`/api/zones/${created.body.zone.id}`).send(body(created.body.zone.name, FIVE_TYPES.filter((item) => item.vehicleType !== 'bicycle'))));
        const detail = await request(app).get(`/api/zones/${created.body.zone.id}`);
        const asked = await ask(created.body.zone, 'bicycle');

        // Assert
        expect(edited.status).toBe(200);
        expect(edited.body.zone.vehicleTypes.find((item) => item.vehicleType === 'bicycle')).toMatchObject({ isAccepting: false, totalSlots: 3 });
        expect(detail.body.zone.vehicleTypes.map((item) => item.vehicleType)).toEqual(['car', 'motorcycle', 'tricycle', 'truck']);
        expect(asked.status).toBe(409);
        expect(asked.body).toMatchObject({ code: 'VEHICLE_TYPE_NOT_ACCEPTED', vehicleType: 'bicycle', acceptedTypes: ['car', 'motorcycle', 'tricycle', 'truck'] });
    });
});

describe('The rules of the spots and the rate of a bicycle or a motocarro (#428, HU-31)', () => {
    test.each([
        ['bicycle', 0, 500, 'totalSlots'],
        ['bicycle', 501, 500, 'totalSlots'],
        ['tricycle', 1, 0, 'hourlyRate'],
        ['tricycle', 1, -100, 'hourlyRate'],
    ])('a %s type with %s spots and a rate of %s answers 400 on %s, and creates nothing', async (vehicleType, totalSlots, hourlyRate, field) => {
        // Arrange
        const name = `Zona ${unique()}`;

        // Act
        const res = await asAdmin(request(app).post('/api/zones').send(body(name, [type('car', 2, 2000), type(vehicleType, totalSlots, hourlyRate)])));

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors).toEqual([expect.objectContaining({ path: `vehicleTypes[1].${field}` })]);
        const [[{ total }]] = await run('SELECT COUNT(*) AS total FROM zones WHERE name = :name', { name });
        expect(Number(total)).toBe(0);
    });

    test('the limits are accepted: 1 spot, the 500 of a whole zone, and the smallest rate', async () => {
        // Act: a zone has at most 500 spots, all its types together
        const zona = await createZone(0, { vehicleTypes: [type('bicycle', 499, 0.01), type('tricycle', 1, 0.01)] });

        // Assert
        expect(await spotsOf(zona.id)).toHaveLength(500);
    });
});
