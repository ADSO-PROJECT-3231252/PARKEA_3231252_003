// HU-32: the zone administrator against a real MySQL database. They get,
// edit and turn on or off only their zones, a zone of someone else answers
// like one that does not exist, they never reach the admin panel, and
// "Cambiar rol" only takes them back to user.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Usuario, Rol, Zona, ZoneAdmin, ZoneVehicleType, AdminActionLog, Reserva } = require('../../src/models');
const { TERMS_VERSION } = require('../../src/constants/terms');
const { createSessionToken } = require('../../src/utils/sessionToken');
const { app, inMinutes, unique, createUser, adminToken, createZone, reserve } = require('./helpers');

const roleId = async (name) => (await Rol.findOne({ where: { name } })).id;
const roleOf = async (id) => (await Usuario.findByPk(id, { include: [{ model: Rol, as: 'role' }] })).role.name;
const zonesOf = async (userId) => (await ZoneAdmin.findAll({ where: { userId } })).map((fila) => fila.zoneId).sort();
const bearer = (token) => ({ Authorization: `Bearer ${token}` });

// A user (createUser, with a car) who becomes the administrator of `zonas`,
// with the token of the administrator login (#481)
async function createZoneAdmin(zonas = []) {
    const cuenta = await createUser();
    await cuenta.usuario.update({ roleId: await roleId('zone_admin') });
    for (const zona of zonas) {
        await ZoneAdmin.create({ zoneId: zona.id, userId: cuenta.usuario.id });
    }
    return { ...cuenta, token: createSessionToken(cuenta.usuario, 'zone_admin', 'admin') };
}

// Another super admin, so a test can change an account with two of them
async function createAdmin() {
    const id = crypto.randomBytes(4).toString('hex');
    const usuario = await Usuario.create({
        fullName: `Admin ${id}`,
        email: `admin.${id}@correo.test`,
        password: 'not-used',
        documentType: 'CC',
        documentNumber: String(parseInt(id, 16)).padStart(10, '3').slice(0, 10),
        roleId: await roleId('admin'),
        emailVerifiedAt: new Date(),
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(),
    });
    return jwt.sign({ id: usuario.id, email: usuario.email, rol: 'admin', pv: usuario.passwordVersion }, process.env.JWT_SECRET);
}

// The body of "Mi parqueadero": its types and its hours, without the fields
// that only the super admin changes
const EDIT = { vehicleTypes: [{ vehicleType: 'car', totalSlots: 7, hourlyRate: 3000 }], open24h: true };
const editZone = (token, id, body = EDIT) => request(app).put(`/api/zones/${id}`).set(bearer(token)).send(body);
const toggleZone = (token, id, isActive) => request(app).patch(`/api/zones/${id}/toggle`).set(bearer(token)).send({ isActive });
const changeRole = async (id, role, token) => request(app)
    .patch(`/api/admin/users/${id}/role`)
    .set(bearer(token ?? await adminToken()))
    .send({ role });

// What the API and the database keep of a zone that must not change
async function snapshot(id) {
    const zona = await Zona.findByPk(id);
    const tipos = await ZoneVehicleType.findAll({ where: { zoneId: id }, order: [['vehicleType', 'ASC']] });
    return {
        zone: zona.get({ plain: true }),
        types: tipos.map((tipo) => ({ type: tipo.vehicleType, slots: tipo.totalSlots, rate: Number(tipo.hourlyRate), on: tipo.isAccepting })),
    };
}

const NOT_FOUND = { code: 'ZONE_NOT_FOUND', message: 'Zone not found' };

describe('A zone administrator manages only their zones (HU-32)', () => {
    let suyas;
    let deOtro;
    let dePlataforma;
    let cuenta;

    beforeAll(async () => {
        suyas = [await createZone(4), await createZone(4)];
        deOtro = await createZone(4);
        dePlataforma = await createZone(4);
        cuenta = await createZoneAdmin(suyas);
        await createZoneAdmin([deOtro]);
    });

    test('GET /zones/all gives them only their zones', async () => {
        // Act
        const res = await request(app).get('/api/zones/all').set(bearer(cuenta.token));

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zones.map((zona) => zona.id).sort()).toEqual(suyas.map((zona) => zona.id).sort());
        expect(res.body.zones[0]).toHaveProperty('vehicleTypes');
        expect(res.body.zones[0]).toHaveProperty('spotsInUse');
    });

    test('a zone administrator without zones gets an empty list', async () => {
        // Arrange
        const sinZonas = await createZoneAdmin();

        // Act
        const res = await request(app).get('/api/zones/all').set(bearer(sinZonas.token));

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zones).toEqual([]);
    });

    test('the super admin still gets every zone', async () => {
        // Act
        const res = await request(app).get('/api/zones/all').set(bearer(await adminToken()));

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zones).toHaveLength(await Zona.count());
    });

    test('they edit the types and the hours of their zone, and its name, address and location stay', async () => {
        // Arrange
        const antes = (await Zona.findByPk(suyas[0].id)).get({ plain: true });

        // Act
        const res = await editZone(cuenta.token, suyas[0].id);

        // Assert
        expect(res.status).toBe(200);
        const despues = await snapshot(suyas[0].id);
        expect(despues.types).toEqual([{ type: 'car', slots: 7, rate: 3000, on: true }]);
        for (const campo of ['name', 'address', 'latitude', 'longitude']) {
            expect(despues.zone[campo]).toEqual(antes[campo]);
        }
    });

    test('a zone of someone else, a zone of the platform and a zone that does not exist answer the same 404, and nothing changes', async () => {
        // Arrange
        const antes = [await snapshot(deOtro.id), await snapshot(dePlataforma.id)];

        // Act
        const respuestas = [
            await editZone(cuenta.token, deOtro.id),
            await editZone(cuenta.token, dePlataforma.id),
            await editZone(cuenta.token, crypto.randomUUID()),
            await toggleZone(cuenta.token, deOtro.id, false),
            await toggleZone(cuenta.token, dePlataforma.id, false),
            await toggleZone(cuenta.token, crypto.randomUUID(), false),
        ];

        // Assert
        for (const res of respuestas) {
            expect([res.status, res.body]).toEqual([404, NOT_FOUND]);
        }
        expect([await snapshot(deOtro.id), await snapshot(dePlataforma.id)]).toEqual(antes);
    });

    test.each([
        ['name', { name: 'Otra' }, ['name']],
        ['address', { address: 'Calle 9' }, ['address']],
        ['latitude', { latitude: 4.81 }, ['latitude']],
        ['longitude', { longitude: -75.69 }, ['longitude']],
        ['the saved name and an empty location', { name: 'x', latitude: null, longitude: null }, ['name', 'latitude', 'longitude']],
    ])('sending %s answers 400 ZONE_FIELD_LOCKED with the fields, and nothing changes', async (_, campos, fields) => {
        // Arrange
        const antes = await snapshot(suyas[1].id);
        const body = { ...EDIT, ...campos };
        if (campos.name === 'x') body.name = antes.zone.name;

        // Act
        const res = await editZone(cuenta.token, suyas[1].id, body);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body).toEqual({
            code: 'ZONE_FIELD_LOCKED',
            message: 'Only the administrator changes the name, the address and the location of a zone',
            fields,
        });
        expect(await snapshot(suyas[1].id)).toEqual(antes);
    });

    test('the locked fields answer 400 also on a zone of someone else, before anything is read', async () => {
        // Act
        const res = await editZone(cuenta.token, deOtro.id, { ...EDIT, name: 'Otra' });

        // Assert
        expect([res.status, res.body.code]).toEqual([400, 'ZONE_FIELD_LOCKED']);
    });

    test('without the vehicle types it answers 400 MISSING_REQUIRED_FIELDS, and with bad hours 400 VALIDATION_ERROR', async () => {
        // Act
        const sinTipos = await editZone(cuenta.token, suyas[1].id, { open24h: true });
        const sinCuerpo = await request(app).put(`/api/zones/${suyas[1].id}`).set(bearer(cuenta.token));
        const malHorario = await editZone(cuenta.token, suyas[1].id, { ...EDIT, open24h: 'si' });

        // Assert
        expect(sinTipos.status).toBe(400);
        expect(sinTipos.body).toEqual({ code: 'MISSING_REQUIRED_FIELDS', message: 'vehicleTypes is required' });
        expect([sinCuerpo.status, sinCuerpo.body.code]).toEqual([400, 'MISSING_REQUIRED_FIELDS']);
        expect([malHorario.status, malHorario.body.code]).toEqual([400, 'VALIDATION_ERROR']);
    });

    test('they turn their zone off and on', async () => {
        // Act
        const apagada = await toggleZone(cuenta.token, suyas[1].id, false);
        const enBase = (await Zona.findByPk(suyas[1].id)).isActive;
        const prendida = await toggleZone(cuenta.token, suyas[1].id, true);

        // Assert
        expect([apagada.status, apagada.body.zone.isActive, enBase]).toEqual([200, false, false]);
        expect([prendida.status, prendida.body.zone.isActive]).toEqual([200, true]);
        expect((await Zona.findByPk(suyas[1].id)).isActive).toBe(true);
    });

    test('the super admin still edits any zone, its name included', async () => {
        // Arrange
        const name = `Zona ${unique()}`;

        // Act
        const res = await editZone(await adminToken(), suyas[0].id, {
            ...EDIT, name, address: 'Calle 5 # 6-7', latitude: 4.82, longitude: -75.7,
        });

        // Assert
        expect(res.status).toBe(200);
        expect((await Zona.findByPk(suyas[0].id)).name).toBe(name);
    });

    test('a zone they leave is closed to them at once', async () => {
        // Arrange
        const otra = await createZone(2);
        const temporal = await createZoneAdmin([otra]);
        expect((await editZone(temporal.token, otra.id)).status).toBe(200);

        // Act
        await ZoneAdmin.destroy({ where: { userId: temporal.usuario.id } });

        // Assert
        expect((await editZone(temporal.token, otra.id)).status).toBe(404);
        expect((await toggleZone(temporal.token, otra.id, false)).status).toBe(404);
    });
});

describe('A zone administrator never reaches the admin panel (HU-32 AC-09)', () => {
    const ROUTES = [
        ['get', '/api/admin/dashboard'],
        ['get', '/api/admin/dashboard/reservations-by-zone'],
        ['get', '/api/admin/dashboard/occupancy'],
        ['get', '/api/admin/dashboard/payments-status'],
        ['get', '/api/admin/dashboard/recent-payments'],
        ['get', '/api/admin/dashboard/alerts'],
        ['get', '/api/admin/users'],
        ['get', '/api/admin/users/logs'],
        ['patch', '/api/admin/users/x/role'],
        ['patch', '/api/admin/users/x/status'],
        ['post', '/api/zones'],
    ];

    test.each(ROUTES)('%s %s answers 403 FORBIDDEN_ROLE', async (method, path) => {
        // Arrange
        const zona = await createZone(2);
        const cuenta = await createZoneAdmin([zona]);

        // Act
        const res = await request(app)[method](path).set(bearer(cuenta.token)).send({ role: 'user', isActive: false });

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('FORBIDDEN_ROLE');
    });
});

describe('"Cambiar rol" and the zone administrator (HU-32 AC-10 to AC-12)', () => {
    test('nobody becomes a zone administrator there', async () => {
        // Arrange
        const usuario = await createUser();

        // Act
        const res = await changeRole(usuario.usuario.id, 'zone_admin');

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(await roleOf(usuario.usuario.id)).toBe('user');
    });

    test('a zone administrator does not go straight to admin, and keeps their zones', async () => {
        // Arrange
        const zona = await createZone(2);
        const cuenta = await createZoneAdmin([zona]);

        // Act
        const res = await changeRole(cuenta.usuario.id, 'admin');

        // Assert
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ code: 'ZONE_ADMIN_ONLY_TO_USER', message: 'A zone administrator can only go back to the user role' });
        expect(await roleOf(cuenta.usuario.id)).toBe('zone_admin');
        expect(await zonesOf(cuenta.usuario.id)).toEqual([zona.id]);
    });

    test('back to user with an open reservation: they leave every zone, the zones stay, and it is logged', async () => {
        // Arrange: a reservation made as a user, and then two zones, one of
        // them shared with another administrator
        const compartida = await createZone(2);
        const propia = await createZone(2);
        const cuenta = await createUser();
        const reserva = await reserve(cuenta, compartida, inMinutes(60), inMinutes(120));
        expect(reserva.status).toBe(201);
        await cuenta.usuario.update({ roleId: await roleId('zone_admin') });
        await ZoneAdmin.bulkCreate([
            { zoneId: compartida.id, userId: cuenta.usuario.id },
            { zoneId: propia.id, userId: cuenta.usuario.id },
        ]);
        const otro = await createZoneAdmin([compartida]);
        const antes = [await snapshot(compartida.id), await snapshot(propia.id)];
        const admin = await Usuario.findOne({ where: { isPrimaryAdmin: true } });

        // Act
        const res = await changeRole(cuenta.usuario.id, 'user');

        // Assert
        expect(res.status).toBe(200);
        expect(await roleOf(cuenta.usuario.id)).toBe('user');
        expect(await zonesOf(cuenta.usuario.id)).toEqual([]);
        expect(await zonesOf(otro.usuario.id)).toEqual([compartida.id]);
        expect([await snapshot(compartida.id), await snapshot(propia.id)]).toEqual(antes);
        expect((await Reserva.findByPk(reserva.body.reservation.id)).status).toBe('Pending');

        const logs = await AdminActionLog.findAll({ where: { targetUserId: cuenta.usuario.id }, raw: true });
        const vistas = logs.map((log) => [log.adminId, log.action, log.targetZoneId, log.details]).sort();
        expect(vistas).toEqual([
            [admin.id, 'role_changed', null, 'Role changed from "zone_admin" to "user"'],
            [admin.id, 'zone_admin_removed', compartida.id, 'Removed as zone administrator when the role changed to "user"'],
            [admin.id, 'zone_admin_removed', propia.id, 'Removed as zone administrator when the role changed to "user"'],
        ].sort());

        // As a user, the zones are closed to them
        expect((await editZone(cuenta.token, propia.id)).status).toBe(403);
    });

    test('the change log sends the zone of each row', async () => {
        // Arrange
        const zona = await createZone(2);
        const cuenta = await createZoneAdmin([zona]);
        await changeRole(cuenta.usuario.id, 'user');

        // Act
        const res = await request(app).get('/api/admin/users/logs').set(bearer(await adminToken()));

        // Assert
        expect(res.status).toBe(200);
        const deEsta = res.body.logs.filter((log) => log.targetUserId === cuenta.usuario.id);
        expect(deEsta.map((log) => [log.action, log.targetZone?.name ?? null]).sort()).toEqual([
            ['role_changed', null],
            ['zone_admin_removed', zona.name],
        ]);
    });

    test('two super admins who change the same zone administrator at the same moment log it once', async () => {
        // Arrange
        const zona = await createZone(2);
        const cuenta = await createZoneAdmin([zona]);
        const [uno, dos] = [await createAdmin(), await createAdmin()];

        // Act
        const respuestas = await Promise.all([
            changeRole(cuenta.usuario.id, 'user', uno),
            changeRole(cuenta.usuario.id, 'user', dos),
        ]);

        // Assert
        expect(respuestas.map((res) => res.status)).toEqual([200, 200]);
        expect(await AdminActionLog.count({ where: { targetUserId: cuenta.usuario.id } })).toBe(2);
        expect(await roleOf(cuenta.usuario.id)).toBe('user');
    });
});

describe('"Gestión de usuarios" lists and filters the three roles (HU-32)', () => {
    test('each role filter gives only that role, and another value gives every role', async () => {
        // Arrange: one account of each role, with a name only these have
        const tag = `Rol${unique()}`;
        const usuario = await createUser();
        const deZona = await createZoneAdmin();
        const admin = await createUser();
        await admin.usuario.update({ roleId: await roleId('admin') });
        for (const [cuenta, n] of [[usuario, 1], [deZona, 2], [admin, 3]]) {
            await cuenta.usuario.update({ fullName: `${tag} ${n}` });
        }
        const list = async (role) => (await request(app)
            .get('/api/admin/users')
            .query({ search: tag, ...(role === undefined ? {} : { role }) })
            .set(bearer(await adminToken()))).body.users.map((fila) => fila.role).sort();

        // Act and assert
        expect(await list('user')).toEqual(['user']);
        expect(await list('zone_admin')).toEqual(['zone_admin']);
        expect(await list('admin')).toEqual(['admin']);
        expect(await list('otro')).toEqual(['admin', 'user', 'zone_admin']);
        expect(await list()).toEqual(['admin', 'user', 'zone_admin']);
    });
});
