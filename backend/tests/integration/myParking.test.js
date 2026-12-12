// HU-34: "Mi parqueadero" against a real MySQL database. A zone administrator
// gets the summary and "Reservas de hoy" only of their zones; "today" is the
// day in Colombia (at 11 p.m. and at 1 a.m. too), only paid stays are listed,
// the search finds a plate or a serial however it is typed, and the answers
// never carry the full name, the document or the email of a client.
const request = require('supertest');
const { Rol, ZoneAdmin, Reserva, Pago, ParkingSpot, Vehiculo, ZoneVehicleType } = require('../../src/models');
const { createSessionToken } = require('../../src/utils/sessionToken');
const { app, createUser, adminToken, createZone, MINUTE_MS } = require('./helpers');

const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const roleId = async (name) => (await Rol.findOne({ where: { name } })).id;
const summary = (token, id) => request(app).get(`/api/my-parking/zones/${id}/summary`).set(bearer(token));
const todays = (token, id, search) => request(app)
    .get(`/api/my-parking/zones/${id}/reservations`)
    .query(search === undefined ? {} : { search })
    .set(bearer(token));

// Only Date is faked: the database, supertest and the timers keep working
const FAKE_DATE_ONLY = ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'];
const at = (now) => jest.useFakeTimers({ now, doNotFake: FAKE_DATE_ONLY });

// Cars, motorcycles and bicycles, the three types of the panel
const TYPES = [
    { vehicleType: 'car', totalSlots: 3, hourlyRate: 3000 },
    { vehicleType: 'motorcycle', totalSlots: 2, hourlyRate: 1500 },
    { vehicleType: 'bicycle', totalSlots: 2, hourlyRate: 500 },
];

// A user whose account becomes the administrator of `zonas`, with the token
// of the administrator login (#481)
async function createZoneAdmin(zonas) {
    const cuenta = await createUser();
    await cuenta.usuario.update({ roleId: await roleId('zone_admin') });
    for (const zona of zonas) {
        await ZoneAdmin.create({ zoneId: zona.id, userId: cuenta.usuario.id });
    }
    return {
        ...cuenta,
        token: createSessionToken(cuenta.usuario, 'zone_admin', 'admin'),
        userToken: createSessionToken(cuenta.usuario, 'zone_admin', 'user'),
    };
}

// A client with a car of plate `plate`, or a bicycle with the serial
// `frameSerial` (or none)
async function createClient({ plate, bicycle = false, frameSerial = null, fullName, phone = null } = {}) {
    const cuenta = await createUser();
    await cuenta.usuario.update({ fullName: fullName ?? cuenta.usuario.fullName, phone });
    if (bicycle) {
        cuenta.vehiculo = await Vehiculo.create({
            vehicleType: 'bicycle', plate: null, frameSerial, brand: 'GW', model: 'Lagarto', color: 'Negro', isDefault: false, userId: cuenta.usuario.id,
        });
    } else if (plate) {
        await cuenta.vehiculo.update({ plate });
    }
    return cuenta;
}

// A reservation of `cuenta` in the spot `number` of `type`, from `start` to
// `end` minutes after `now`, with its initial payment
async function stay(now, cuenta, zona, { type = 'car', number = 1, start, end, status = 'Active', openEnded = false, payment = {} }) {
    const minutes = (value) => new Date(now.getTime() + value * MINUTE_MS);
    const spot = await ParkingSpot.findOne({ where: { zoneId: zona.id, vehicleType: type, spotNumber: number } });
    const reserva = await Reserva.create({
        userId: cuenta.usuario.id,
        zoneId: zona.id,
        vehicleId: cuenta.vehiculo.id,
        parkingSpotId: spot.id,
        spotNumber: number,
        startTime: minutes(start),
        endTime: minutes(end),
        status,
        openEnded,
        holdExpiresAt: status === 'Pending' ? minutes(10) : null,
        appliedHourlyRate: 3000,
        finishedAt: status === 'Finished' ? minutes(end) : null,
    });
    const { amount = 3000, paidAt = start, paymentStatus = status === 'Pending' ? 'Pending' : 'Paid' } = payment;
    await Pago.create({
        reservationId: reserva.id,
        type: 'initial',
        amount,
        paymentStatus,
        paymentMethod: 'card',
        cardLastFour: '4242',
        paidAt: paymentStatus === 'Pending' ? null : minutes(paidAt),
    });
    return reserva;
}

// Another payment of a reservation, `paidAt` minutes after `now`
const otherPayment = (now, reserva, type, amount, paidAt) => Pago.create({
    reservationId: reserva.id, type, amount, paymentStatus: 'Paid', paymentMethod: 'pse', paidAt: new Date(now.getTime() + paidAt * MINUTE_MS),
});

afterEach(() => jest.useRealTimers());

describe('Who opens "Mi parqueadero" (HU-34, HU-32 AC-08)', () => {
    let zona;
    let ajena;
    let duenio;

    beforeAll(async () => {
        zona = await createZone(2);
        ajena = await createZone(2);
        duenio = await createZoneAdmin([zona]);
        // The other zone has an administrator of its own
        await createZoneAdmin([ajena]);
    });

    test('the zone administrator gets the summary and the reservations of their zone', async () => {
        // Act
        const resumen = await summary(duenio.token, zona.id);
        const reservas = await todays(duenio.token, zona.id);

        // Assert
        expect(resumen.status).toBe(200);
        expect(resumen.body.zone).toEqual({ id: zona.id, name: zona.name, isActive: true });
        expect(reservas.status).toBe(200);
        expect(reservas.body).toMatchObject({ zone: { id: zona.id, name: zona.name }, search: null, reservations: [] });
    });

    test.each([
        ['a zone of someone else', () => ajena.id],
        ['a zone that does not exist', () => '00000000-0000-4000-8000-000000000000'],
        ['an id that is not one', () => 'abc'],
    ])('%s answers 404 ZONE_NOT_FOUND in both routes', async (_caso, idOf) => {
        // Act
        const respuestas = [await summary(duenio.token, idOf()), await todays(duenio.token, idOf())];

        // Assert
        for (const res of respuestas) {
            expect([res.status, res.body.code]).toEqual([404, 'ZONE_NOT_FOUND']);
        }
    });

    test('a zone they leave answers 404 at once', async () => {
        // Arrange
        const otra = await createZone(1);
        const cuenta = await createZoneAdmin([otra]);
        expect((await summary(cuenta.token, otra.id)).status).toBe(200);

        // Act
        await ZoneAdmin.destroy({ where: { userId: cuenta.usuario.id, zoneId: otra.id } });
        const res = await summary(cuenta.token, otra.id);

        // Assert
        expect([res.status, res.body.code]).toEqual([404, 'ZONE_NOT_FOUND']);
    });

    test('a deactivated zone of their own still opens', async () => {
        // Arrange
        const apagada = await createZone(1);
        const cuenta = await createZoneAdmin([apagada]);
        await apagada.update({ isActive: false });

        // Act
        const res = await summary(cuenta.token, apagada.id);

        // Assert
        expect([res.status, res.body.zone.isActive]).toEqual([200, false]);
    });

    test('with a user session, as super admin, as a user or without a session it is refused', async () => {
        // Arrange
        const usuario = await createUser();
        const casos = [
            [duenio.userToken, 403, 'WRONG_SESSION'],
            [await adminToken(), 403, 'FORBIDDEN_ROLE'],
            [usuario.token, 403, 'FORBIDDEN_ROLE'],
        ];

        // Act and assert
        for (const [token, status, code] of casos) {
            for (const res of [await summary(token, zona.id), await todays(token, zona.id)]) {
                expect([res.status, res.body.code]).toEqual([status, code]);
            }
        }
        const sinSesion = await request(app).get(`/api/my-parking/zones/${zona.id}/summary`);
        expect([sinSesion.status, sinSesion.body.code]).toEqual([401, 'NO_TOKEN']);
    });

    test('GET /zones/all gives them only their zones, each with its state and its free spots now (AC-01)', async () => {
        // Act
        const res = await request(app).get('/api/zones/all').set(bearer(duenio.token));

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zones.map((z) => z.id)).toEqual([zona.id]);
        expect(res.body.zones[0]).toMatchObject({ isActive: true, totalSlots: 2, availableSlots: 2 });
    });
});

describe('At 11 p.m. in Colombia (HU-34 AC-02, AC-03 and AC-05)', () => {
    // Monday, December 14 at 11 p.m. in Colombia; 1:30 a.m. is already the 15th
    const NOW = new Date('2026-12-15T04:00:00Z');
    let zona;
    let duenio;
    let r;
    let laura;
    const clients = [];

    beforeAll(async () => {
        at(NOW);
        zona = await createZone(0, { vehicleTypes: TYPES });
        const otraZona = await createZone(1);
        duenio = await createZoneAdmin([zona]);

        laura = await createClient({ plate: 'ZQW101', fullName: 'Laura Marcela Gómez Ruiz', phone: '3001234567' });
        const conSerial = await createClient({ bicycle: true, frameSerial: 'WTU-0012-XZ', fullName: 'Juan de la Cruz' });
        const sinSerial = await createClient({ bicycle: true, fullName: 'Ana' });
        const [b, c, d, e, f, g, h] = await Promise.all(['ZQW202', 'ZQW303', 'ZQW404', 'ZQW505', 'ZQW606', 'ZQW707', 'ZQW808']
            .map((plate) => createClient({ plate })));
        clients.push(laura, conSerial, sinSerial, b, c, d, e, f, g, h);

        r = {
            // In the spot now, with an extension paid today
            enCurso: await stay(NOW, laura, zona, { number: 1, start: -60, end: 60, payment: { amount: 6000, paidAt: -70 } }),
            // An open stay of a bicycle with its serial, in the spot now
            abierta: await stay(NOW, conSerial, zona, { type: 'bicycle', number: 1, start: -20, end: 24 * 60 - 20, openEnded: true, payment: { amount: 500, paidAt: -20 } }),
            // Later today: at 11:30 p.m. and at 11:45 p.m. (a bicycle without serial)
            luego: await stay(NOW, b, zona, { number: 2, start: 30, end: 90, payment: { amount: 3000, paidAt: -5 } }),
            bici: await stay(NOW, sinSerial, zona, { type: 'bicycle', number: 2, start: 45, end: 105, payment: { amount: 1000, paidAt: -2 } }),
            // Paid today, but it starts tomorrow at 12:30 a.m.
            manana: await stay(NOW, c, zona, { number: 3, start: 90, end: 150, payment: { amount: 4500, paidAt: -3 } }),
            // A hold of 15 minutes, not paid
            pendiente: await stay(NOW, d, zona, { type: 'motorcycle', number: 1, start: 10, end: 70, status: 'Pending' }),
            // Ended today: one Finished, with a balance, and one whose exit
            // time passed before the job marked it
            terminada: await stay(NOW, e, zona, { number: 1, start: -300, end: -200, status: 'Finished', payment: { amount: 9000, paidAt: -310 } }),
            vencida: await stay(NOW, f, zona, { type: 'motorcycle', number: 2, start: -120, end: -30, payment: { amount: 2250, paidAt: -125 } }),
            // Cancelled and refunded
            cancelada: await stay(NOW, g, zona, { number: 3, start: 200, end: 260, status: 'Cancelled', payment: { amount: 3000, paidAt: -20, paymentStatus: 'Refunded' } }),
            // Yesterday
            ayer: await stay(NOW, h, zona, { number: 2, start: -1500, end: -1440, status: 'Finished', payment: { amount: 7000, paidAt: -1500 } }),
        };
        await otherPayment(NOW, r.enCurso, 'extension', 1500, -10);
        await otherPayment(NOW, r.terminada, 'balance', 1200, -200);
        // A stay of another zone, in its spot now
        await stay(NOW, await createClient({ plate: 'ZQW909' }), otraZona, { number: 1, start: -10, end: 50, payment: { amount: 8000, paidAt: -10 } });
        jest.useRealTimers();
    });

    beforeEach(() => at(NOW));

    test('"Reservas de hoy" lists only the paid stays in the spot now or starting later today, the earliest first', async () => {
        // Act
        const res = await todays(duenio.token, zona.id);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.date).toBe('2026-12-14');
        expect(res.body.reservations.map((item) => item.id)).toEqual([r.enCurso.id, r.abierta.id, r.luego.id, r.bici.id]);
        expect(res.body.reservations.map((item) => item.inProgress)).toEqual([true, true, false, false]);
    });

    test('each one has its times, its vehicle, its spot with its type and the client as "Laura G."', async () => {
        // Act
        const [enCurso, abierta, luego, bici] = (await todays(duenio.token, zona.id)).body.reservations;

        // Assert
        expect(enCurso).toEqual({
            id: r.enCurso.id,
            startTime: '2026-12-15T03:00:00.000Z',
            endTime: '2026-12-15T05:00:00.000Z',
            openEnded: false,
            inProgress: true,
            vehicle: { vehicleType: 'car', plate: 'ZQW101', frameSerial: null },
            spot: { number: 1, vehicleType: 'car' },
            client: { name: 'Laura G.', phone: '3001234567' },
        });
        // An open stay has no exit time
        expect(abierta).toMatchObject({ endTime: null, openEnded: true, vehicle: { vehicleType: 'bicycle', plate: null, frameSerial: 'WTU-0012-XZ' }, spot: { number: 1, vehicleType: 'bicycle' } });
        expect(abierta.client).toEqual({ name: 'Juan C.', phone: null });
        expect(luego.spot).toEqual({ number: 2, vehicleType: 'car' });
        expect(bici).toMatchObject({ vehicle: { vehicleType: 'bicycle', plate: null, frameSerial: null }, client: { name: 'Ana', phone: null } });
    });

    test('no answer carries the full name, the document or the email of a client', async () => {
        // Act
        const textos = [
            JSON.stringify((await todays(duenio.token, zona.id)).body),
            JSON.stringify((await summary(duenio.token, zona.id)).body),
        ];

        // Assert
        for (const texto of textos) {
            for (const { usuario } of clients) {
                expect(texto).not.toContain(usuario.email);
                expect(texto).not.toContain(usuario.documentNumber);
                // A name of one word ("Ana") is already the short name
                if (usuario.fullName.includes(' ')) expect(texto).not.toContain(usuario.fullName);
            }
            for (const campo of ['fullName', 'email', 'documentNumber', 'documentType', 'userId', 'password']) {
                expect(texto).not.toContain(`"${campo}"`);
            }
        }
    });

    test('the summary counts the occupied spots, the reservations and the income of today', async () => {
        // Act
        const res = await summary(duenio.token, zona.id);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.date).toBe('2026-12-14');
        expect(res.body.reservationsToday).toEqual({ inProgress: 2, upcoming: 2, finished: 2, total: 6 });
        // 6000 + 1500 (extension) + 500 + 3000 + 1000 + 4500 (paid today for
        // tomorrow) + 9000 + 1200 (balance) + 2250, without the hold, the
        // refund, yesterday and the other zone
        expect(res.body.incomeToday).toBe(28950);
        // Occupied: not free for the next 30 minutes, like the dashboard of
        // the super admin. Cars: the stay in progress and the one at 11:30
        // p.m.; motorcycles: the hold; bicycles: the open stay.
        expect(res.body.spots.vehicleTypes).toEqual([
            { vehicleType: 'car', isAccepting: true, totalSlots: 3, availableSlots: 1, occupiedSlots: 2 },
            { vehicleType: 'motorcycle', isAccepting: true, totalSlots: 2, availableSlots: 1, occupiedSlots: 1 },
            { vehicleType: 'bicycle', isAccepting: true, totalSlots: 2, availableSlots: 1, occupiedSlots: 1 },
        ]);
        expect(res.body.spots).toMatchObject({ totalSlots: 7, availableSlots: 3, occupiedSlots: 4 });
    });

    test('the spots of the summary are the ones of GET /zones/all and of the dashboard of the super admin', async () => {
        // Act
        const resumen = (await summary(duenio.token, zona.id)).body.spots;
        const [lista] = (await request(app).get('/api/zones/all').set(bearer(duenio.token))).body.zones;
        const tablero = (await request(app).get('/api/admin/dashboard/occupancy').set(bearer(await adminToken()))).body.occupancy
            .find((item) => item.zoneId === zona.id);

        // Assert
        expect(resumen.availableSlots).toBe(lista.availableSlots);
        expect(resumen.vehicleTypes.map((tipo) => tipo.availableSlots)).toEqual(lista.vehicleTypes.map((tipo) => tipo.availableSlots));
        expect(resumen.occupiedSlots).toBe(tablero.occupiedSlots);
        expect(resumen.vehicleTypes.map((tipo) => tipo.occupiedSlots)).toEqual(tablero.vehicleTypes.map((tipo) => tipo.occupiedSlots));
    });

    test.each([
        ['ZQW101', ['enCurso'], 'the plate as it is saved'],
        ['zqw 101', ['enCurso'], 'small letters and a space'],
        ['ZQW-101', ['enCurso'], 'a hyphen'],
        [' zqw·101 ', ['enCurso'], 'the middle dot and spaces at the ends'],
        ['W2', ['luego'], 'a part of the plate'],
        ['wtu 0012', ['abierta'], 'the serial of a bicycle without its hyphens'],
        ['WTU-0012-XZ', ['abierta'], 'the serial with its hyphens'],
        ['ZQW', ['enCurso', 'luego'], 'every plate that contains it'],
        ['ZQW303', [], 'a plate whose stay starts tomorrow'],
        ['ZQW404', [], 'a plate with a hold not paid'],
        ['ZQW505', [], 'a plate whose stay ended today'],
        ['ZQW909', [], 'a plate of another zone'],
        ['ñ', [], 'a letter no plate has'],
        ['%', [], 'a wildcard of SQL'],
        ['', ['enCurso', 'abierta', 'luego', 'bici'], 'an empty search'],
    ])('the search "%s" finds %j (%s)', async (search, ids) => {
        // Act
        const res = await todays(duenio.token, zona.id, search);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reservations.map((item) => item.id)).toEqual(ids.map((name) => r[name].id));
    });

    test('the search says what it looked for', async () => {
        // Act
        const res = await todays(duenio.token, zona.id, 'zqw-101');

        // Assert
        expect(res.body.search).toBe('ZQW101');
    });

    test.each([
        ['a'.repeat(31), 'longer than 30 characters'],
        [['ZQW101', 'ZQW202'], 'twice in the address'],
    ])('a search %p answers 400 with the field (%s)', async (search) => {
        // Act
        const res = await todays(duenio.token, zona.id, search);

        // Assert
        expect([res.status, res.body.code, res.body.errors?.[0]?.path]).toEqual([400, 'VALIDATION_ERROR', 'search']);
    });
});

describe('At 1 a.m. in Colombia (HU-34 AC-02 and AC-03)', () => {
    // Wednesday, December 16 at 1 a.m. in Colombia; it was the 15th until an
    // hour ago
    const NOW = new Date('2026-12-16T06:00:00Z');
    let zona;
    let duenio;
    let r;

    beforeAll(async () => {
        at(NOW);
        zona = await createZone(0, { vehicleTypes: TYPES });
        duenio = await createZoneAdmin([zona]);
        const [a, b, c, d, e] = await Promise.all([1, 2, 3, 4, 5].map(() => createClient()));
        r = {
            // Since 11:30 p.m. of yesterday, in the spot now
            desdeAyer: await stay(NOW, a, zona, { number: 1, start: -90, end: 60, payment: { amount: 3000, paidAt: -100 } }),
            // Ended at 12:30 a.m. of today, and at 11:50 p.m. of yesterday
            hoy: await stay(NOW, b, zona, { number: 2, start: -150, end: -30, status: 'Finished', payment: { amount: 6000, paidAt: -40 } }),
            anoche: await stay(NOW, c, zona, { number: 3, start: -200, end: -70, status: 'Finished', payment: { amount: 6500, paidAt: -210 } }),
            // At 11 p.m. of today, and at 12:30 a.m. of tomorrow
            estaNoche: await stay(NOW, d, zona, { number: 2, start: 22 * 60, end: 23 * 60, payment: { amount: 3000, paidAt: -5 } }),
            manana: await stay(NOW, e, zona, { number: 3, start: 23 * 60 + 30, end: 24 * 60 + 30, payment: { amount: 3000, paidAt: -100 } }),
        };
        // HU-13: a vehicle deleted after reserving keeps its reservation
        await d.vehiculo.destroy();
        jest.useRealTimers();
    });

    beforeEach(() => at(NOW));

    test('today is the 16th: a stay of yesterday still in the spot and one at 11 p.m. are listed, one of tomorrow is not', async () => {
        // Act
        const res = await todays(duenio.token, zona.id);

        // Assert
        expect(res.body.date).toBe('2026-12-16');
        expect(res.body.reservations.map((item) => item.id)).toEqual([r.desdeAyer.id, r.estaNoche.id]);
    });

    test('a stay whose vehicle was deleted after reserving is listed with its plate', async () => {
        // Act
        const res = await todays(duenio.token, zona.id);

        // Assert
        const [, estaNoche] = res.body.reservations;
        expect(estaNoche.vehicle).toEqual({ vehicleType: 'car', plate: (await Vehiculo.findByPk(r.estaNoche.vehicleId, { paranoid: false })).plate, frameSerial: null });
    });

    test('the summary counts what ended today and the payments of today only', async () => {
        // Act
        const res = await summary(duenio.token, zona.id);

        // Assert
        expect(res.body.date).toBe('2026-12-16');
        expect(res.body.reservationsToday).toEqual({ inProgress: 1, upcoming: 1, finished: 1, total: 3 });
        // 6000 + 3000, paid after midnight; the others were paid yesterday
        expect(res.body.incomeToday).toBe(9000);
    });
});

describe('Right at the edges of now and of the day (HU-34 AC-02 and AC-03)', () => {
    // Wednesday, December 16 at 10 a.m. in Colombia: the day started 600
    // minutes ago and ends in 840 minutes
    const NOW = new Date('2026-12-16T15:00:00Z');
    let zona;
    let duenio;
    let r;

    beforeAll(async () => {
        at(NOW);
        zona = await createZone(0, { vehicleTypes: TYPES });
        duenio = await createZoneAdmin([zona]);
        const [a, b, c, d] = await Promise.all([1, 2, 3, 4].map(() => createClient()));
        r = {
            // Starts right now, and ends right now
            empiezaAhora: await stay(NOW, a, zona, { number: 1, start: 0, end: 60, payment: { amount: 1000, paidAt: -10 } }),
            terminaAhora: await stay(NOW, b, zona, { number: 2, start: -60, end: 0, payment: { amount: 2000, paidAt: -600 } }),
            // Ended right at midnight, paid one minute before it
            hastaMedianoche: await stay(NOW, c, zona, { number: 3, start: -660, end: -600, status: 'Finished', payment: { amount: 4000, paidAt: -601 } }),
            // Starts right at midnight of tomorrow
            desdeMedianoche: await stay(NOW, d, zona, { number: 2, start: 840, end: 900, payment: { amount: 8000, paidAt: -5 } }),
        };
        jest.useRealTimers();
    });

    beforeEach(() => at(NOW));

    test('a stay that starts now is in the spot, and one that ends now or starts at midnight is not listed', async () => {
        // Act
        const res = await todays(duenio.token, zona.id);

        // Assert
        expect(res.body.reservations.map((item) => [item.id, item.inProgress])).toEqual([[r.empiezaAhora.id, true]]);
    });

    test('each stay counts once, and a payment made right at midnight is of today', async () => {
        // Act
        const res = await summary(duenio.token, zona.id);

        // Assert
        expect(res.body.reservationsToday).toEqual({ inProgress: 1, upcoming: 0, finished: 2, total: 3 });
        // 1000 + 2000 + 8000; the 4000 was paid one minute before midnight
        expect(res.body.incomeToday).toBe(11000);
    });
});

describe('A vehicle type the zone no longer accepts (HU-34 AC-02, HU-31 AC-05)', () => {
    const NOW = new Date('2026-12-16T15:00:00Z');
    let zona;
    let duenio;

    beforeAll(async () => {
        at(NOW);
        zona = await createZone(0, { vehicleTypes: TYPES });
        duenio = await createZoneAdmin([zona]);
        await stay(NOW, await createClient(), zona, { number: 1, start: -30, end: 60 });
        // The zone stops taking cars: the car in the spot keeps its stay
        await ZoneVehicleType.update({ isAccepting: false }, { where: { zoneId: zona.id, vehicleType: 'car' } });
        jest.useRealTimers();
    });

    beforeEach(() => at(NOW));

    test('still shows its occupied spot, marked as not accepting, and the totals are the ones of GET /zones/all', async () => {
        // Act
        const resumen = (await summary(duenio.token, zona.id)).body.spots;
        const [lista] = (await request(app).get('/api/zones/all').set(bearer(duenio.token))).body.zones;
        const hoy = (await todays(duenio.token, zona.id)).body.reservations;

        // Assert
        expect(resumen.vehicleTypes[0]).toEqual({ vehicleType: 'car', isAccepting: false, totalSlots: 3, availableSlots: 2, occupiedSlots: 1 });
        expect(resumen.vehicleTypes.map((tipo) => [tipo.vehicleType, tipo.isAccepting])).toEqual(lista.vehicleTypes.map((tipo) => [tipo.vehicleType, tipo.isAccepting]));
        expect([resumen.totalSlots, resumen.availableSlots]).toEqual([lista.totalSlots, lista.availableSlots]);
        expect(hoy.map((item) => item.spot.vehicleType)).toEqual(['car']);
    });
});
