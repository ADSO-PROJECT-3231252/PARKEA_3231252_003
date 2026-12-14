const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Op } = require('sequelize');

// The database is replaced by spies on the models (tests/setup.js: the tests
// never reach MySQL)
const { Usuario, Zona, ZoneSchedule, ZoneVehicleType, ZonePhoto, ZoneReview, ParkingSpot, Reserva, sequelize } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

// #373: the free spots of each zone are calculated from the reservations.
// HU-31: for each vehicle type the zone accepts, and the zone sends the sums.
// "Now" is Monday 2026-11-16 at 8:00 a. m. in Colombia (13:00 UTC).
const NOW = new Date('2026-11-16T13:00:00Z');
const CENTRO = '22222222-2222-4222-8222-222222222222';
const NORTE = '55555555-5555-4555-8555-555555555555';
const SUR = '66666666-6666-4666-8666-666666666666';
const ADMIN_ID = '99999999-9999-4999-8999-999999999999';
const adminToken = jwt.sign({ id: ADMIN_ID, email: 'admin@parkea.com', rol: 'admin' }, process.env.JWT_SECRET);
// The transaction the reads of a zone and its free spots share (#373)
const TRANSACTION = { id: 'zone-reads' };
const asAdmin = (req) => req.set('Authorization', `Bearer ${adminToken}`);

// The car spots of each zone of a test: the zone has no spots of its own,
// only its types (HU-31)
const carSpots = new Map();

// A zone as the model gives it, read with its hours, and its car spots
function zone(id, name, totalSlots) {
    carSpots.set(id, totalSlots);
    return Zona.build(
        { id, name, address: 'Calle 1', isActive: true, open24h: true, schedules: [] },
        { include: [{ model: ZoneSchedule, as: 'schedules' }] },
    );
}

// HU-31: the vehicle types of the zones, as the model gives them: each item
// is [zoneId, vehicleType, totalSlots, hourlyRate, isAccepting]
function vehicleTypes(...rows) {
    return jest.spyOn(ZoneVehicleType, 'findAll').mockImplementation(async ({ where }) => rows
        .map(([zoneId, vehicleType, totalSlots, hourlyRate = '2000.00', isAccepting = true]) => ZoneVehicleType.build({ zoneId, vehicleType, totalSlots, hourlyRate, isAccepting }))
        .filter((tipo) => where.zoneId.includes(tipo.zoneId) && (where.isAccepting === undefined || tipo.isAccepting === where.isAccepting)));
}

// The car type of each zone, with all its spots
const carsOf = (...zones) => vehicleTypes(...zones.map((z) => [z.id, 'car', carSpots.get(z.id)]));

beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
    // HU-35: the zones have no photo (services/zonePhotos.js)
    jest.spyOn(ZonePhoto, 'findAll').mockResolvedValue([]);
    // A managed transaction: it runs the function with its transaction
    jest.spyOn(sequelize, 'transaction').mockImplementation(async (work) => work(TRANSACTION));
    jest.spyOn(ZoneReview, 'findAll').mockResolvedValue([]);
});

// Every read was made in the same transaction, so they see the same moment
// and a capacity changed meanwhile never gives more free spots than it
function expectOneMoment(...spies) {
    expect(sequelize.transaction).toHaveBeenCalledTimes(1);
    for (const spy of spies) expect(spy.mock.calls[0].at(-1).transaction).toBe(TRANSACTION);
}

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe('GET /api/zones (HU-09, #373)', () => {
    test('each zone has the spots free for 30 minutes from now, all counted in one query', async () => {
        // Arrange
        const zonas = [zone(CENTRO, 'Centro', 10), zone(NORTE, 'Norte', 4)];
        jest.spyOn(Zona, 'findAll').mockResolvedValue(zonas);
        carsOf(...zonas);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([{ zoneId: CENTRO, vehicleType: 'car', free: 6 }, { zoneId: NORTE, vehicleType: 'car', free: 1 }]);

        // Act
        const res = await request(app).get('/api/zones');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zones.map((z) => [z.name, z.availableSlots])).toEqual([['Centro', 6], ['Norte', 1]]);
        expect(ParkingSpot.findAll).toHaveBeenCalledTimes(1);
        const { where, group } = ParkingSpot.findAll.mock.calls[0][0];
        expect(where.zoneId).toEqual([CENTRO, NORTE]);
        expect(group).toEqual(['zoneId', 'vehicleType']);
        expect(where[Op.and][0].val).toContain("r.start_time < '2026-11-16 13:40:00'");
        expect(ZoneVehicleType.findAll).toHaveBeenCalledTimes(1);
        expect(ZoneVehicleType.findAll.mock.calls[0][0].where).toEqual({ zoneId: [CENTRO, NORTE], isAccepting: true });
        expectOneMoment(Zona.findAll, ZoneVehicleType.findAll, ParkingSpot.findAll);
    });

    test('lists the zones by the share of free spots, the highest first, and a full zone last', async () => {
        // Arrange: Centro has 3 of 10 free, Norte 2 of 4 and Sur none
        const zonas = [zone(SUR, 'Sur', 5), zone(CENTRO, 'Centro', 10), zone(NORTE, 'Norte', 4)];
        jest.spyOn(Zona, 'findAll').mockResolvedValue(zonas);
        carsOf(...zonas);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([{ zoneId: CENTRO, vehicleType: 'car', free: 3 }, { zoneId: NORTE, vehicleType: 'car', free: 2 }]);

        // Act
        const res = await request(app).get('/api/zones');

        // Assert
        expect(res.body.zones.map((z) => [z.name, z.availableSlots])).toEqual([['Norte', 2], ['Centro', 3], ['Sur', 0]]);
    });

    test('zones with the same share go by name', async () => {
        // Arrange
        const zonas = [zone(NORTE, 'Norte', 4), zone(CENTRO, 'Centro', 4)];
        jest.spyOn(Zona, 'findAll').mockResolvedValue(zonas);
        carsOf(...zonas);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([{ zoneId: CENTRO, vehicleType: 'car', free: 4 }, { zoneId: NORTE, vehicleType: 'car', free: 4 }]);

        // Act
        const res = await request(app).get('/api/zones');

        // Assert
        expect(res.body.zones.map((z) => z.name)).toEqual(['Centro', 'Norte']);
    });

    test('only the active zones are listed, with their hours', async () => {
        // Arrange
        jest.spyOn(Zona, 'findAll').mockResolvedValue([]);
        jest.spyOn(ZoneVehicleType, 'findAll');
        jest.spyOn(ParkingSpot, 'findAll');

        // Act
        const res = await request(app).get('/api/zones');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zones).toEqual([]);
        expect(Zona.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { isActive: true } }));
        expect(ZoneVehicleType.findAll).not.toHaveBeenCalled();
        expect(ParkingSpot.findAll).not.toHaveBeenCalled();
    });
});

describe('GET /api/zones/:id (HU-14, #373)', () => {
    test('the zone has its spots free for 30 minutes from now', async () => {
        // Arrange
        jest.spyOn(Zona, 'findByPk').mockResolvedValue(zone(CENTRO, 'Centro', 10));
        vehicleTypes([CENTRO, 'car', 10]);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([{ zoneId: CENTRO, vehicleType: 'car', free: 8 }]);

        // Act
        const res = await request(app).get(`/api/zones/${CENTRO}`);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zone).toMatchObject({ id: CENTRO, totalSlots: 10, availableSlots: 8 });
        const { where } = ParkingSpot.findAll.mock.calls[0][0];
        expect(where).toMatchObject({ zoneId: [CENTRO], status: { [Op.ne]: 'Disabled' } });
        expect(where[Op.and][0].val).toContain("r.start_time < '2026-11-16 13:40:00'");
        expectOneMoment(Zona.findByPk, ZoneVehicleType.findAll, ParkingSpot.findAll);
    });

    test('a zone that does not exist answers 404 and counts nothing', async () => {
        // Arrange
        jest.spyOn(Zona, 'findByPk').mockResolvedValue(null);
        jest.spyOn(ZoneVehicleType, 'findAll');
        jest.spyOn(ParkingSpot, 'findAll');

        // Act
        const res = await request(app).get(`/api/zones/${CENTRO}`);

        // Assert
        expect(res.status).toBe(404);
        expect(ZoneVehicleType.findAll).not.toHaveBeenCalled();
        expect(ParkingSpot.findAll).not.toHaveBeenCalled();
    });
});

describe('The zones of the administrator (HU-19, HU-21, #373)', () => {
    beforeEach(() => {
        // The session of the administrator (auth middleware)
        jest.spyOn(Usuario, 'findByPk').mockResolvedValue({ id: ADMIN_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, role: { name: 'admin' } });
    });

    test('GET /api/zones/all sends the free spots and the spots in use of each zone, each counted in one query', async () => {
        // Arrange
        const centro = zone(CENTRO, 'Centro', 10);
        centro.setDataValue('activeReservations', 3);
        const zonas = [centro, zone(NORTE, 'Norte', 4)];
        jest.spyOn(Zona, 'findAll').mockResolvedValue(zonas);
        carsOf(...zonas);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([{ zoneId: CENTRO, vehicleType: 'car', free: 8 }, { zoneId: NORTE, vehicleType: 'car', free: 4 }]);
        // First the spots in use of each type, then of each zone
        jest.spyOn(Reserva, 'findAll')
            .mockResolvedValueOnce([{ zoneId: CENTRO, vehicleType: 'car', spots: 2, reservations: 3 }])
            .mockResolvedValueOnce([{ zoneId: CENTRO, spots: 2 }]);

        // Act
        const res = await asAdmin(request(app).get('/api/zones/all'));

        // Assert: Centro has 3 reservations in 2 of its spots
        expect(res.status).toBe(200);
        expect(res.body.zones.map((z) => [z.name, z.availableSlots, z.spotsInUse])).toEqual([['Centro', 8, 2], ['Norte', 4, 0]]);
        expect(res.body.zones[0].activeReservations).toBe(3);
        expect(ParkingSpot.findAll).toHaveBeenCalledTimes(1);
        expect(Reserva.findAll).toHaveBeenCalledTimes(2);
        for (const [options] of Reserva.findAll.mock.calls) {
            expect(options.where).toMatchObject({ zoneId: [CENTRO, NORTE], endTime: { [Op.gt]: NOW } });
        }
        expectOneMoment(Zona.findAll, ZoneVehicleType.findAll, ParkingSpot.findAll, Reserva.findAll);
    });

    test('PATCH /api/zones/:id/toggle sends the zone with its free spots', async () => {
        // Arrange
        const centro = zone(CENTRO, 'Centro', 10);
        jest.spyOn(centro, 'update').mockImplementation(async (values) => centro.set(values));
        jest.spyOn(Zona, 'findByPk').mockResolvedValue(centro);
        vehicleTypes([CENTRO, 'car', 10]);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([{ zoneId: CENTRO, vehicleType: 'car', free: 9 }]);
        jest.spyOn(Reserva, 'findAll').mockResolvedValue([]);

        // Act
        const res = await asAdmin(request(app).patch(`/api/zones/${CENTRO}/toggle`).send({ isActive: false }));

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zone).toMatchObject({ id: CENTRO, isActive: false, availableSlots: 9 });
        expectOneMoment(Zona.findByPk, ZoneVehicleType.findAll, ParkingSpot.findAll, Reserva.findAll);
    });

    test('PATCH /api/zones/:id/toggle counts the free spots before saving, so a failed count changes nothing and can be repeated', async () => {
        // Arrange
        jest.spyOn(console, 'error').mockImplementation(() => { });
        const centro = zone(CENTRO, 'Centro', 10);
        jest.spyOn(centro, 'update').mockImplementation(async (values) => centro.set(values));
        jest.spyOn(Zona, 'findByPk').mockResolvedValue(centro);
        vehicleTypes([CENTRO, 'car', 10]);
        jest.spyOn(Reserva, 'findAll').mockResolvedValue([]);
        jest.spyOn(ParkingSpot, 'findAll').mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValue([{ zoneId: CENTRO, vehicleType: 'car', free: 9 }]);

        // Act
        const failed = await asAdmin(request(app).patch(`/api/zones/${CENTRO}/toggle`).send({ isActive: false }));
        const again = await asAdmin(request(app).patch(`/api/zones/${CENTRO}/toggle`).send({ isActive: false }));

        // Assert: the first one saved nothing, so the second one deactivates it
        expect(failed.status).toBe(500);
        expect(centro.update).toHaveBeenCalledTimes(1);
        expect(again.status).toBe(200);
        expect(again.body.zone).toMatchObject({ isActive: false, availableSlots: 9 });
        expect(ParkingSpot.findAll.mock.invocationCallOrder[1]).toBeLessThan(centro.update.mock.invocationCallOrder[0]);
    });
});

describe('The version of the photo of each zone (HU-35)', () => {
    beforeEach(() => {
        // The session of the administrator (auth middleware)
        jest.spyOn(Usuario, 'findByPk').mockResolvedValue({ id: ADMIN_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, role: { name: 'admin' } });
        // Norte has the version 3 of its photo, and Centro has none
        jest.spyOn(ZonePhoto, 'findAll').mockResolvedValue([ZonePhoto.build({ zoneId: NORTE, version: 3 })]);
    });

    // The two zones with their car spots, all free
    function arrange() {
        const zonas = [zone(CENTRO, 'Centro', 4), zone(NORTE, 'Norte', 4)];
        jest.spyOn(Zona, 'findAll').mockResolvedValue(zonas);
        carsOf(...zonas);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([]);
        jest.spyOn(Reserva, 'findAll').mockResolvedValue([]);
        return zonas;
    }

    test.each([
        ['GET /api/zones', (req) => req.get('/api/zones')],
        ['GET /api/zones/all', (req) => asAdmin(req.get('/api/zones/all'))],
    ])('%s sends it, or null, for all the zones with one query after the counts', async (_case, send) => {
        // Arrange
        arrange();

        // Act
        const res = await send(request(app));

        // Assert: out of the transaction of the counts, which it does not change
        expect(res.status).toBe(200);
        expect(Object.fromEntries(res.body.zones.map((z) => [z.name, z.photoVersion]))).toEqual({ Centro: null, Norte: 3 });
        expect(ZonePhoto.findAll).toHaveBeenCalledTimes(1);
        expect(ZonePhoto.findAll.mock.calls[0][0]).toMatchObject({ where: { zoneId: [CENTRO, NORTE] }, transaction: undefined });
        expect(ZonePhoto.findAll.mock.invocationCallOrder[0]).toBeGreaterThan(ParkingSpot.findAll.mock.invocationCallOrder[0]);
    });

    test('GET /api/zones/:id sends it', async () => {
        // Arrange
        arrange();
        jest.spyOn(Zona, 'findByPk').mockResolvedValue(zone(NORTE, 'Norte', 4));

        // Act
        const res = await request(app).get(`/api/zones/${NORTE}`);

        // Assert
        expect(res.body.zone.photoVersion).toBe(3);
        expect(ZonePhoto.findAll.mock.calls[0][0].where.zoneId).toEqual([NORTE]);
    });

    test('a zone that does not exist answers 404 without asking for its photo', async () => {
        // Arrange
        jest.spyOn(Zona, 'findByPk').mockResolvedValue(null);

        // Act
        const res = await request(app).get(`/api/zones/${NORTE}`);

        // Assert
        expect(res.status).toBe(404);
        expect(ZonePhoto.findAll).not.toHaveBeenCalled();
    });

    test('PATCH /api/zones/:id/toggle sends it, read with the counts before saving', async () => {
        // Arrange
        arrange();
        const norte = zone(NORTE, 'Norte', 4);
        jest.spyOn(norte, 'update').mockImplementation(async (values) => norte.set(values));
        jest.spyOn(Zona, 'findByPk').mockResolvedValue(norte);

        // Act
        const res = await asAdmin(request(app).patch(`/api/zones/${NORTE}/toggle`).send({ isActive: false }));

        // Assert
        expect(res.body.zone).toMatchObject({ isActive: false, photoVersion: 3 });
        expectOneMoment(Zona.findByPk, ZonePhoto.findAll, ZoneVehicleType.findAll);
        expect(ZonePhoto.findAll.mock.invocationCallOrder[0]).toBeLessThan(norte.update.mock.invocationCallOrder[0]);
    });
});

describe('The vehicle types of the zones (HU-31)', () => {
    beforeEach(() => {
        // The session of the administrator (auth middleware)
        jest.spyOn(Usuario, 'findByPk').mockResolvedValue({ id: ADMIN_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, role: { name: 'admin' } });
    });

    // Centro: 10 cars (6 free) and 4 motorcycles (1 free) that it accepts,
    // and 2 trucks that it no longer accepts (2 free)
    function arrangeCentro() {
        const centro = zone(CENTRO, 'Centro', 14);
        jest.spyOn(Zona, 'findAll').mockResolvedValue([centro]);
        jest.spyOn(Zona, 'findByPk').mockResolvedValue(centro);
        vehicleTypes([CENTRO, 'truck', 2, '9000.00', false], [CENTRO, 'motorcycle', 4, '1500.00'], [CENTRO, 'car', 10, '2500.00']);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([
            { zoneId: CENTRO, vehicleType: 'car', free: 6 },
            { zoneId: CENTRO, vehicleType: 'motorcycle', free: 1 },
            { zoneId: CENTRO, vehicleType: 'truck', free: 2 },
        ]);
        return centro;
    }

    test('a zone sends the types it accepts, in the order car, motorcycle, truck, with their spots, free spots and rates as numbers', async () => {
        // Arrange
        arrangeCentro();

        // Act
        const res = await request(app).get('/api/zones');

        // Assert
        expect(res.body.zones[0].vehicleTypes).toEqual([
            { vehicleType: 'car', totalSlots: 10, availableSlots: 6, hourlyRate: 2500 },
            { vehicleType: 'motorcycle', totalSlots: 4, availableSlots: 1, hourlyRate: 1500 },
        ]);
    });

    test.each([
        ['the list', '/api/zones', (body) => body.zones[0]],
        ['the detail', `/api/zones/${CENTRO}`, (body) => body.zone],
    ])('in %s, the spots of the zone are the ones of the types it accepts, and the zone has no rate of its own', async (_case, url, zoneOf) => {
        // Arrange
        arrangeCentro();

        // Act
        const res = await request(app).get(url);

        // Assert
        expect(res.status).toBe(200);
        expect(zoneOf(res.body)).toMatchObject({ totalSlots: 14, availableSlots: 7 });
        expect(zoneOf(res.body)).not.toHaveProperty('hourlyRate');
    });

    test('a type with no free spot sends 0', async () => {
        // Arrange
        arrangeCentro();
        ParkingSpot.findAll.mockResolvedValue([{ zoneId: CENTRO, vehicleType: 'car', free: 6 }]);

        // Act
        const res = await request(app).get(`/api/zones/${CENTRO}`);

        // Assert
        expect(res.body.zone.vehicleTypes.map((tipo) => tipo.availableSlots)).toEqual([6, 0]);
        expect(res.body.zone.availableSlots).toBe(6);
    });

    test('the administrator also gets the types that are turned off, and for each one its spots in use and its open reservations', async () => {
        // Arrange: 2 reservations in the same car spot, and 1 in a truck spot
        arrangeCentro();
        jest.spyOn(Reserva, 'findAll')
            .mockResolvedValueOnce([
                { zoneId: CENTRO, vehicleType: 'car', spots: 1, reservations: 2 },
                { zoneId: CENTRO, vehicleType: 'truck', spots: 1, reservations: 1 },
            ])
            .mockResolvedValueOnce([{ zoneId: CENTRO, spots: 2 }]);

        // Act
        const res = await asAdmin(request(app).get('/api/zones/all'));

        // Assert: the spots of the zone are still the ones of the types it accepts
        expect(res.status).toBe(200);
        expect(res.body.zones[0]).toMatchObject({ totalSlots: 14, availableSlots: 7, spotsInUse: 2 });
        expect(res.body.zones[0].vehicleTypes).toEqual([
            { vehicleType: 'car', totalSlots: 10, availableSlots: 6, hourlyRate: 2500, isAccepting: true, spotsInUse: 1, openReservations: 2 },
            { vehicleType: 'motorcycle', totalSlots: 4, availableSlots: 1, hourlyRate: 1500, isAccepting: true, spotsInUse: 0, openReservations: 0 },
            { vehicleType: 'truck', totalSlots: 2, availableSlots: 2, hourlyRate: 9000, isAccepting: false, spotsInUse: 1, openReservations: 1 },
        ]);
        expect(ZoneVehicleType.findAll.mock.calls[0][0].where).toEqual({ zoneId: [CENTRO] });
        const [byType] = Reserva.findAll.mock.calls[0];
        expect(byType.group).toEqual(['zoneId', 'parkingSpot.vehicle_type']);
    });

    test('toggling a zone sends it to the administrator with every type', async () => {
        // Arrange
        const centro = arrangeCentro();
        jest.spyOn(centro, 'update').mockImplementation(async (values) => centro.set(values));
        jest.spyOn(Reserva, 'findAll').mockResolvedValue([]);

        // Act
        const res = await asAdmin(request(app).patch(`/api/zones/${CENTRO}/toggle`).send({ isActive: true }));

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zone.vehicleTypes.map((tipo) => [tipo.vehicleType, tipo.isAccepting])).toEqual([['car', true], ['motorcycle', true], ['truck', false]]);
        expect(res.body.zone).toMatchObject({ totalSlots: 14, availableSlots: 7 });
    });
});

describe('GET /api/zones/:id/spots (#373)', () => {
    test('no longer exists: its Occupied would not be true with spots by time range', async () => {
        // Arrange: the session of the administrator (auth middleware)
        jest.spyOn(Usuario, 'findByPk').mockResolvedValue({ id: ADMIN_ID, isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, role: { name: 'admin' } });
        jest.spyOn(Zona, 'findByPk');

        // Act
        const res = await asAdmin(request(app).get(`/api/zones/${CENTRO}/spots`));

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('ROUTE_NOT_FOUND');
        expect(Zona.findByPk).not.toHaveBeenCalled();
    });
});

describe('Zone review statistics (HU-36, #490)', () => {
    test('returns the average rating and review count for each zone', async () => {
        // Arrange
        const zones = [
            zone(CENTRO, 'Centro', 10),
            zone(NORTE, 'Norte', 5),
        ];

        jest.spyOn(Zona, 'findAll').mockResolvedValue(zones);
        carsOf(...zones);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([]);

        ZoneReview.findAll.mockResolvedValue([
            { zoneId: CENTRO, averageRating: '4.5000', reviewCount: '12' },
            { zoneId: NORTE, averageRating: '3.7500', reviewCount: '8' },
        ]);

        // Act
        const res = await request(app).get('/api/zones');

        // Assert
        expect(res.status).toBe(200);

        const centro = res.body.zones.find((item) => item.id === CENTRO);
        const norte = res.body.zones.find((item) => item.id === NORTE);

        expect(centro.averageRating).toBe(4.5);
        expect(centro.reviewCount).toBe(12);
        expect(norte.averageRating).toBe(3.75);
        expect(norte.reviewCount).toBe(8);
    });

    test('returns null and zero for a zone without reviews', async () => {
        // Arrange
        const zones = [zone(CENTRO, 'Centro', 10)];

        jest.spyOn(Zona, 'findAll').mockResolvedValue(zones);
        carsOf(...zones);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([]);
        ZoneReview.findAll.mockResolvedValue([]);

        // Act
        const res = await request(app).get('/api/zones');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zones[0].averageRating).toBeNull();
        expect(res.body.zones[0].reviewCount).toBe(0);
    });

    test('requests only visible reviews when calculating statistics', async () => {
        // Arrange
        const zones = [zone(CENTRO, 'Centro', 10)];

        jest.spyOn(Zona, 'findAll').mockResolvedValue(zones);
        carsOf(...zones);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([]);

        // Act
        const res = await request(app).get('/api/zones');

        // Assert
        expect(res.status).toBe(200);
        expect(ZoneReview.findAll).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    zoneId: [CENTRO],
                    isHidden: false,
                },
                group: ['zone_id'],
                transaction: TRANSACTION,
            }),
        );
    });

    test('calculates statistics for all zones in one grouped query', async () => {
        // Arrange
        const zones = [
            zone(CENTRO, 'Centro', 10),
            zone(NORTE, 'Norte', 5),
            zone(SUR, 'Sur', 8),
        ];

        jest.spyOn(Zona, 'findAll').mockResolvedValue(zones);
        carsOf(...zones);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([]);

        // Act
        const res = await request(app).get('/api/zones');

        // Assert
        expect(res.status).toBe(200);
        expect(ZoneReview.findAll).toHaveBeenCalledTimes(1);

        const options = ZoneReview.findAll.mock.calls[0][0];

        expect(options.where.zoneId).toEqual([CENTRO, NORTE, SUR]);
        expect(options.group).toEqual(['zone_id']);
        expect(options.transaction).toBe(TRANSACTION);
        expect(options.attributes).toEqual(expect.arrayContaining([
            [expect.objectContaining({
                fn: 'AVG',
                args: [expect.objectContaining({ col: 'rating' })],
            }), 'averageRating'],
            [expect.objectContaining({
                fn: 'COUNT',
                args: [expect.objectContaining({ col: 'id' })],
            }), 'reviewCount'],
        ]));
    });

    test('returns review statistics for a single zone', async () => {
        // Arrange
        const centro = zone(CENTRO, 'Centro', 10);

        jest.spyOn(Zona, 'findByPk').mockResolvedValue(centro);
        carsOf(centro);
        jest.spyOn(ParkingSpot, 'findAll').mockResolvedValue([]);

        ZoneReview.findAll.mockResolvedValue([
            { zoneId: CENTRO, averageRating: '4.8000', reviewCount: '15' },
        ]);

        // Act
        const res = await request(app).get(`/api/zones/${CENTRO}`);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zone.averageRating).toBe(4.8);
        expect(res.body.zone.reviewCount).toBe(15);
        expect(ZoneReview.findAll).toHaveBeenCalledTimes(1);
        expect(ZoneReview.findAll).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    zoneId: [CENTRO],
                    isHidden: false,
                },
                transaction: TRANSACTION,
            }),
        );
    });

    test('does not query reviews when there are no active zones', async () => {
        // Arrange
        jest.spyOn(Zona, 'findAll').mockResolvedValue([]);

        // Act
        const res = await request(app).get('/api/zones');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zones).toEqual([]);
        expect(ZoneReview.findAll).not.toHaveBeenCalled();
    });
});
