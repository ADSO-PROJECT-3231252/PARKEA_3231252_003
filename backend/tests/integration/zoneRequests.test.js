// HU-33: the requests to register a parking lot against a real MySQL
// database: sending one (one Pending at a time, also at the same moment),
// approving it (the zone, its administrator and the role in one transaction,
// one zone for two approvals at the same moment) and rejecting it.
const request = require('supertest');
const { Usuario, Rol, Zona, ZoneAdmin, ZoneRequest, ZoneVehicleType, ZoneSchedule, ParkingSpot, AdminActionLog, Reserva, sequelize } = require('../../src/models');
const mailer = require('../../src/utils/mailer');
const { createSessionToken } = require('../../src/utils/sessionToken');
const { app, inMinutes, unique, createUser, adminToken, createZone, reserve } = require('./helpers');

const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const roleId = async (name) => (await Rol.findOne({ where: { name } })).id;
const roleOf = async (id) => (await Usuario.findByPk(id, { include: [{ model: Rol, as: 'role' }] })).role.name;

// A request like the one of "Registrar mi parqueadero": hours on Monday and
// Tuesday, cars and motorcycles
const solicitud = (cambios = {}) => ({
    name: `Parqueadero ${unique()}`,
    address: 'Calle 10 # 5-20',
    latitude: 4.8133,
    longitude: -75.6961,
    open24h: false,
    schedule: [{ day: 1, opensAt: '06:00', closesAt: '20:00' }, { day: 2, opensAt: '07:00', closesAt: '19:30' }],
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 3, hourlyRate: 3000 }, { vehicleType: 'motorcycle', totalSlots: 2, hourlyRate: 1500 }],
    description: 'Parqueadero cubierto con vigilancia todo el día.',
    ...cambios,
});
const enviar = (cuenta, body) => request(app).post('/api/zone-requests').set(bearer(cuenta.token)).send(body);
const aprobar = async (id, token) => request(app).post(`/api/admin/zone-requests/${id}/approve`).set(bearer(token ?? await adminToken()));
const rechazar = async (id, reason, token) => request(app).post(`/api/admin/zone-requests/${id}/reject`).set(bearer(token ?? await adminToken())).send({ reason });
const REASON = 'La dirección no coincide con la ubicación del mapa.';

// A user with a Pending request
async function conSolicitud(cambios) {
    const cuenta = await createUser();
    const res = await enviar(cuenta, solicitud(cambios));
    expect(res.status).toBe(201);
    return { cuenta, id: res.body.request.id, name: res.body.request.name };
}

let aprobada;
let rechazada;
beforeEach(() => {
    aprobada = jest.spyOn(mailer, 'enviarCorreoSolicitudAprobada').mockResolvedValue();
    rechazada = jest.spyOn(mailer, 'enviarCorreoSolicitudRechazada').mockResolvedValue();
});
afterEach(() => jest.restoreAllMocks());

describe('Sending a request (HU-33 AC-01 to AC-04)', () => {
    test('a user sends one with its types, hours, phone and NIT, and sees it Pending', async () => {
        // Arrange
        const cuenta = await createUser();

        // Act
        const res = await enviar(cuenta, solicitud({ contactPhone: '3001234567', nit: '900.123.456-8' }));
        const mias = await request(app).get('/api/zone-requests/mine').set(bearer(cuenta.token));

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.request).toMatchObject({
            userId: cuenta.usuario.id,
            status: 'Pending',
            contactPhone: '3001234567',
            nit: '900123456-8',
            description: 'Parqueadero cubierto con vigilancia todo el día.',
            open24h: false,
            rejectionReason: null,
            zoneId: null,
            vehicleTypes: [
                { vehicleType: 'car', totalSlots: 3, hourlyRate: 3000 },
                { vehicleType: 'motorcycle', totalSlots: 2, hourlyRate: 1500 },
            ],
            schedule: [{ day: 1, opensAt: '06:00', closesAt: '20:00' }, { day: 2, opensAt: '07:00', closesAt: '19:30' }],
        });
        expect(res.body.request).not.toHaveProperty('reviewedBy');
        expect(mias.status).toBe(200);
        expect(mias.body.requests.map((r) => [r.id, r.status])).toEqual([[res.body.request.id, 'Pending']]);
    });

    test('the vehicle types come in the order of a zone in each answer, and so does the approved zone', async () => {
        // Arrange: the five types, sent in another order
        const tipos = ['truck', 'tricycle', 'motorcycle', 'bicycle', 'car'];
        const ORDEN = ['car', 'motorcycle', 'bicycle', 'tricycle', 'truck'];
        const cuenta = await createUser();
        const vehicleTypes = tipos.map((vehicleType) => ({ vehicleType, totalSlots: 2, hourlyRate: 1000 }));
        const orden = (lista) => lista.map((t) => t.vehicleType);

        // Act
        const res = await enviar(cuenta, solicitud({ vehicleTypes }));
        const mias = await request(app).get('/api/zone-requests/mine').set(bearer(cuenta.token));
        const lista = await request(app).get('/api/admin/zone-requests').query({ status: 'Pending', limit: 100 }).set(bearer(await adminToken()));
        const aprobacion = await aprobar(res.body.request.id);
        const zona = await request(app).get(`/api/zones/${aprobacion.body.request.zoneId}`);

        // Assert
        expect(res.status).toBe(201);
        expect(orden(res.body.request.vehicleTypes)).toEqual(ORDEN);
        expect(orden(mias.body.requests[0].vehicleTypes)).toEqual(ORDEN);
        expect(orden(lista.body.requests.find((r) => r.id === res.body.request.id).vehicleTypes)).toEqual(ORDEN);
        expect(aprobacion.status).toBe(200);
        expect(orden(zona.body.zone.vehicleTypes)).toEqual(ORDEN);
    });

    test('the description is kept without the spaces around it', async () => {
        // Act
        const res = await enviar(await createUser(), solicitud({ description: '  Cubierto y con cámaras.  ' }));

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.request.description).toBe('Cubierto y con cámaras.');
        expect((await ZoneRequest.findByPk(res.body.request.id)).description).toBe('Cubierto y con cámaras.');
    });

    test('an account can send 30 every hour; the 31st answers 429, also after errors', async () => {
        // Arrange: one request, and 29 that answer 409 because it is Pending
        const cuenta = await createUser();
        const respuestas = [];
        for (let i = 0; i < 30; i++) {
            respuestas.push((await enviar(cuenta, solicitud())).status);
        }

        // Act
        const otra = await enviar(cuenta, solicitud());
        const deOtraCuenta = await enviar(await createUser(), solicitud());

        // Assert
        expect(respuestas).toEqual([201, ...Array(29).fill(409)]);
        expect(otra.status).toBe(429);
        expect(otra.body.code).toBe('TOO_MANY_REQUESTS');
        expect(deOtraCuenta.status).toBe(201);
    });

    test('without phone and NIT they are kept empty', async () => {
        // Act
        const res = await enviar(await createUser(), solicitud({ contactPhone: '', nit: null }));

        // Assert
        expect(res.status).toBe(201);
        expect([res.body.request.contactPhone, res.body.request.nit]).toEqual([null, null]);
    });

    test('a second Pending request answers 409, and after a rejection a new one can be sent', async () => {
        // Arrange
        const { cuenta, id } = await conSolicitud();

        // Act
        const segunda = await enviar(cuenta, solicitud());
        await rechazar(id, REASON);
        const nueva = await enviar(cuenta, solicitud());

        // Assert
        expect(segunda.status).toBe(409);
        expect(segunda.body).toEqual({ code: 'ZONE_REQUEST_PENDING', message: 'This account already has a Pending request' });
        expect(nueva.status).toBe(201);
    });

    test('a second request is refused for the Pending one before its name is checked', async () => {
        // Arrange
        const { cuenta } = await conSolicitud();
        const zona = await createZone(2);

        // Act
        const res = await enviar(cuenta, solicitud({ name: zona.name }));

        // Assert
        expect([res.status, res.body.code]).toEqual([409, 'ZONE_REQUEST_PENDING']);
    });

    test('a request waits while the account is locked, like two requests at the same moment', async () => {
        // Arrange: another transaction holds the row of the account with a
        // shared lock, which only a lock to write the account waits for (the
        // foreign key of a new request takes a shared one)
        const cuenta = await createUser();
        const t = await sequelize.transaction();
        await Usuario.findByPk(cuenta.usuario.id, { transaction: t, lock: t.LOCK.SHARE });

        // Act
        let terminada = false;
        const envio = enviar(cuenta, solicitud()).then((res) => {
            terminada = true;
            return res;
        });
        await new Promise((resolve) => setTimeout(resolve, 400));
        const antes = terminada;
        await t.commit();
        const res = await envio;

        // Assert
        expect(antes).toBe(false);
        expect(res.status).toBe(201);
    });

    test.each([
        ['is deactivated', (u, t) => u.update({ isActive: false }, { transaction: t }), 'ACCOUNT_DEACTIVATED'],
        ['changes its role', async (u, t) => u.update({ roleId: await roleId('zone_admin') }, { transaction: t }), 'FORBIDDEN_ROLE'],
    ])('an account that %s while its request waits at the lock gets 403, and nothing is saved (#348)', async (_, cambio, code) => {
        // Arrange: an admin holds the row of the account to change it
        const cuenta = await createUser();
        const t = await sequelize.transaction();
        const fila = await Usuario.findByPk(cuenta.usuario.id, { transaction: t, lock: t.LOCK.UPDATE });

        // Act: then() sends it now (supertest only sends a request when it is awaited)
        const envio = enviar(cuenta, solicitud()).then((res) => res);
        await new Promise((resolve) => setTimeout(resolve, 300));
        await cambio(fila, t);
        await t.commit();
        const res = await envio;

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe(code);
        expect(await ZoneRequest.count({ where: { userId: cuenta.usuario.id } })).toBe(0);
    });

    test('two requests sent at the same moment save one', async () => {
        // Arrange
        const cuenta = await createUser();

        // Act
        const respuestas = await Promise.all([enviar(cuenta, solicitud()), enviar(cuenta, solicitud())]);

        // Assert
        expect(respuestas.map((res) => res.status).sort()).toEqual([201, 409]);
        expect(await ZoneRequest.count({ where: { userId: cuenta.usuario.id } })).toBe(1);
    });

    test.each([
        ['a NIT with a wrong check digit', { nit: '900123456-7' }, ['nit']],
        ['a NIT that is not a number', { nit: 'ABC-1' }, ['nit']],
        ['a phone that is not a mobile', { contactPhone: '6012345678' }, ['contactPhone']],
        ['an offensive word in the name and the description', { name: 'Parqueadero gonorrea', description: 'Un sitio hp' }, ['description', 'name']],
        ['no description', { description: '   ' }, ['description']],
        ['a description of 501 characters', { description: 'a'.repeat(501) }, ['description']],
    ])('%s answers 400 with the field, and saves nothing', async (_, cambios, fields) => {
        // Arrange
        const cuenta = await createUser();

        // Act
        const res = await enviar(cuenta, solicitud(cambios));

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((e) => e.path).sort()).toEqual(fields);
        expect(await ZoneRequest.count({ where: { userId: cuenta.usuario.id } })).toBe(0);
    });

    test('the rules of a zone apply: types, hours and coordinates', async () => {
        // Arrange
        const cuenta = await createUser();

        // Act
        const sinTipos = await enviar(cuenta, solicitud({ vehicleTypes: [] }));
        const sinHorario = await enviar(cuenta, solicitud({ schedule: [] }));
        const fuera = await enviar(cuenta, solicitud({ latitude: 40.4, longitude: -3.7 }));

        // Assert
        expect([sinTipos.status, sinTipos.body.code]).toEqual([400, 'VALIDATION_ERROR']);
        expect([sinHorario.status, sinHorario.body.code]).toEqual([400, 'VALIDATION_ERROR']);
        expect([fuera.status, fuera.body.code]).toEqual([400, 'COORDINATES_OUTSIDE_COLOMBIA']);
    });

    test('the name of a zone that exists answers 409 ZONE_NAME_TAKEN', async () => {
        // Arrange
        const zona = await createZone(2);

        // Act
        const res = await enviar(await createUser(), solicitud({ name: zona.name }));

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('ZONE_NAME_TAKEN');
    });

    test('a zone administrator with a user session can ask for one more zone; the super admin cannot', async () => {
        // Arrange
        const deZona = await createUser();
        await deZona.usuario.update({ roleId: await roleId('zone_admin') });
        const conSesion = { token: createSessionToken(deZona.usuario, 'zone_admin', 'user') };
        const conSesionDeAdmin = { token: createSessionToken(deZona.usuario, 'zone_admin', 'admin') };

        // Act
        const admin = await enviar({ token: await adminToken() }, solicitud());
        const deAdmin = await enviar(conSesionDeAdmin, solicitud());
        const ok = await enviar(conSesion, solicitud());

        // Assert
        expect([admin.status, admin.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect([deAdmin.status, deAdmin.body.code]).toEqual([403, 'WRONG_SESSION']);
        expect(ok.status).toBe(201);
    });
});

describe('The requests of the super admin (HU-33 AC-05)', () => {
    test('filters by status, counts the Pending ones and shows who sent each one', async () => {
        // Arrange
        const { cuenta, id } = await conSolicitud();

        // Act
        const pendientes = await request(app).get('/api/admin/zone-requests').query({ status: 'Pending', limit: 100 }).set(bearer(await adminToken()));
        const rechazadas = await request(app).get('/api/admin/zone-requests').query({ status: 'Rejected', limit: 100 }).set(bearer(await adminToken()));

        // Assert
        expect(pendientes.status).toBe(200);
        const fila = pendientes.body.requests.find((r) => r.id === id);
        expect(fila.user).toEqual({ id: cuenta.usuario.id, fullName: cuenta.usuario.fullName, email: cuenta.usuario.email, phone: null });
        expect(fila.vehicleTypes).toHaveLength(2);
        expect(fila.schedule).toHaveLength(2);
        expect(pendientes.body.requests.every((r) => r.status === 'Pending')).toBe(true);
        expect(pendientes.body.pendingCount).toBe(await ZoneRequest.count({ where: { status: 'Pending' } }));
        expect(pendientes.body.total).toBe(pendientes.body.pendingCount);
        expect(rechazadas.body.requests.some((r) => r.id === id)).toBe(false);
    });

    test('a zone administrator and a user get 403', async () => {
        // Arrange
        const cuenta = await createUser();

        // Act
        const res = await request(app).get('/api/admin/zone-requests').set(bearer(cuenta.token));

        // Assert
        expect([res.status, res.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
    });
});

describe('Approving a request (HU-33 AC-06 and AC-08)', () => {
    test('creates the zone with its types, spots, hours and phone, and makes the user its administrator', async () => {
        // Arrange: a user with a reservation, a car and a request
        const otra = await createZone(2);
        const { cuenta, id, name } = await conSolicitud({ contactPhone: '3109876543' });
        const reserva = await reserve(cuenta, otra, inMinutes(60), inMinutes(120));
        const admin = await Usuario.findOne({ where: { isPrimaryAdmin: true } });

        // Act
        const res = await aprobar(id);

        // Assert
        expect(res.status).toBe(200);
        const zona = await Zona.findOne({ where: { name } });
        expect(res.body).toEqual({ message: 'Request approved', request: { id, status: 'Approved', zoneId: zona.id } });
        expect(zona).toMatchObject({ contactPhone: '3109876543', open24h: false, isActive: true });
        const tipos = await ZoneVehicleType.findAll({ where: { zoneId: zona.id }, order: [['vehicleType', 'ASC']] });
        expect(tipos.map((t) => [t.vehicleType, t.totalSlots, Number(t.hourlyRate)])).toEqual([['car', 3, 3000], ['motorcycle', 2, 1500]]);
        expect(await ParkingSpot.count({ where: { zoneId: zona.id } })).toBe(5);
        const dias = await ZoneSchedule.findAll({ where: { zoneId: zona.id }, order: [['dayOfWeek', 'ASC']] });
        expect(dias.map((d) => [d.dayOfWeek, d.opensAt, d.closesAt])).toEqual([[1, '06:00', '20:00'], [2, '07:00', '19:30']]);
        expect((await ZoneAdmin.findAll({ where: { userId: cuenta.usuario.id }, raw: true })).map((f) => [f.zoneId, f.addedBy])).toEqual([[zona.id, admin.id]]);
        expect(await roleOf(cuenta.usuario.id)).toBe('zone_admin');
        expect(await ZoneRequest.findByPk(id)).toMatchObject({ status: 'Approved', zoneId: zona.id, reviewedBy: admin.id });
        expect((await AdminActionLog.findAll({ where: { targetUserId: cuenta.usuario.id }, raw: true })).map((l) => [l.action, l.targetZoneId, l.details]))
            .toEqual([['request_approved', zona.id, `Request approved: zone "${name}"`]]);
        // The reservation and the car of the person stay as they were
        expect((await Reserva.findByPk(reserva.body.reservation.id)).status).toBe('Pending');
        expect(await cuenta.vehiculo.reload()).toBeTruthy();
        expect(aprobada).toHaveBeenCalledWith(cuenta.usuario.email, 'Usuario', name, 'http://localhost:5173/admin/login');
    });

    test('a zone administrator gets one more zone and keeps the role', async () => {
        // Arrange
        const primera = await createZone(2);
        const { cuenta, id, name } = await conSolicitud();
        await cuenta.usuario.update({ roleId: await roleId('zone_admin') });
        await ZoneAdmin.create({ zoneId: primera.id, userId: cuenta.usuario.id });

        // Act
        const res = await aprobar(id);

        // Assert
        expect(res.status).toBe(200);
        expect(await roleOf(cuenta.usuario.id)).toBe('zone_admin');
        const zonas = (await ZoneAdmin.findAll({ where: { userId: cuenta.usuario.id } })).map((f) => f.zoneId).sort();
        expect(zonas).toEqual([primera.id, (await Zona.findOne({ where: { name } })).id].sort());
    });

    test('the request of an account made super admin after sending it answers 409 and changes nothing, and can be rejected', async () => {
        // Arrange
        const { cuenta, id, name } = await conSolicitud();
        await cuenta.usuario.update({ roleId: await roleId('admin') });

        // Act
        const res = await aprobar(id);
        const rechazo = await rechazar(id, REASON);

        // Assert
        expect(res.status).toBe(409);
        expect(res.body).toEqual({ code: 'ZONE_REQUEST_ACCOUNT_IS_ADMIN', message: 'The account of this request is an administrator' });
        expect(await Zona.count({ where: { name } })).toBe(0);
        expect(await ZoneAdmin.count({ where: { userId: cuenta.usuario.id } })).toBe(0);
        expect(await roleOf(cuenta.usuario.id)).toBe('admin');
        expect(rechazo.status).toBe(200);
        expect(aprobada).not.toHaveBeenCalled();
    });

    test('two approvals at the same moment create one zone, and the other answers 409', async () => {
        // Arrange
        const { cuenta, id, name } = await conSolicitud();
        const token = await adminToken();

        // Act
        const respuestas = await Promise.all([aprobar(id, token), aprobar(id, token)]);

        // Assert
        expect(respuestas.map((res) => res.status).sort()).toEqual([200, 409]);
        expect(respuestas.find((res) => res.status === 409).body.code).toBe('ZONE_REQUEST_ALREADY_REVIEWED');
        expect(await Zona.count({ where: { name } })).toBe(1);
        expect(await ZoneAdmin.count({ where: { userId: cuenta.usuario.id } })).toBe(1);
        expect(await AdminActionLog.count({ where: { targetUserId: cuenta.usuario.id } })).toBe(1);
    });

    test('approving and rejecting at the same moment: one wins and the other answers 409', async () => {
        // Arrange
        const { id, name } = await conSolicitud();
        const token = await adminToken();

        // Act
        const [si, no] = await Promise.all([aprobar(id, token), rechazar(id, REASON, token)]);

        // Assert
        expect([si.status, no.status].sort()).toEqual([200, 409]);
        const final = await ZoneRequest.findByPk(id);
        expect(await Zona.count({ where: { name } })).toBe(final.status === 'Approved' ? 1 : 0);
    });

    test('a request already answered, of a deactivated account, or that does not exist changes nothing', async () => {
        // Arrange
        const respondida = await conSolicitud();
        await rechazar(respondida.id, REASON);
        const desactivada = await conSolicitud();
        await desactivada.cuenta.usuario.update({ isActive: false });

        // Act
        const otraVez = await aprobar(respondida.id);
        const inactiva = await aprobar(desactivada.id);
        const noExiste = await aprobar('00000000-0000-4000-8000-000000000000');

        // Assert
        expect([otraVez.status, otraVez.body.code]).toEqual([409, 'ZONE_REQUEST_ALREADY_REVIEWED']);
        expect([inactiva.status, inactiva.body.code]).toEqual([409, 'ZONE_REQUEST_ACCOUNT_DEACTIVATED']);
        expect([noExiste.status, noExiste.body.code]).toEqual([404, 'ZONE_REQUEST_NOT_FOUND']);
        expect(await Zona.count({ where: { name: [respondida.name, desactivada.name] } })).toBe(0);
        expect((await ZoneRequest.findByPk(desactivada.id)).status).toBe('Pending');
        expect(aprobada).not.toHaveBeenCalled();
    });

    test('a name taken after the request answers 409 ZONE_NAME_TAKEN, and nothing changes', async () => {
        // Arrange
        const { cuenta, id, name } = await conSolicitud();
        await Zona.create({ name, address: 'Otra', latitude: 4.8, longitude: -75.6, open24h: true });

        // Act
        const res = await aprobar(id);

        // Assert
        expect([res.status, res.body.code]).toEqual([409, 'ZONE_NAME_TAKEN']);
        expect(await Zona.count({ where: { name } })).toBe(1);
        expect(await roleOf(cuenta.usuario.id)).toBe('user');
        expect((await ZoneRequest.findByPk(id)).status).toBe('Pending');
    });

    test('if one step fails, nothing changes', async () => {
        // Arrange: the row of zone_admins fails, after the zone, its types and its spots
        const { cuenta, id, name } = await conSolicitud();
        jest.spyOn(ZoneAdmin, 'create').mockRejectedValueOnce(new Error('the database stopped'));
        jest.spyOn(console, 'error').mockImplementation(() => {});

        // Act
        const res = await aprobar(id);

        // Assert
        expect(res.status).toBe(500);
        expect(await Zona.count({ where: { name } })).toBe(0);
        expect(await roleOf(cuenta.usuario.id)).toBe('user');
        expect((await ZoneRequest.findByPk(id)).status).toBe('Pending');
        expect(await AdminActionLog.count({ where: { targetUserId: cuenta.usuario.id } })).toBe(0);
        expect(aprobada).not.toHaveBeenCalled();
    });
});

describe('Rejecting a request (HU-33 AC-07 and AC-08)', () => {
    // #544: like the form (#526), the characters that show nothing do not
    // count for the 20 (utils/visibleText.js), and the 500 are counted on the
    // text received, without the spaces around it
    test.each([
        ['without a reason', undefined],
        ['with 19 characters', 'a'.repeat(19)],
        ['with 501 characters', 'a'.repeat(501)],
        ['with 19 characters and spaces around', `  ${'a'.repeat(19)}  `],
        ['with 20 zero width spaces (#544)', '\u200B'.repeat(20)],
        ['with 20 blank braille characters (#544)', '\u2800'.repeat(20)],
        ['with 20 Hangul fillers (#544)', '\u3164'.repeat(20)],
        ['with 19 letters and a control character (#544)', `${'a'.repeat(19)}\u0007`],
        ['with 19 letters joined by zero width joiners (#544)', 'a\u200D'.repeat(19)],
        ['with 19 letters on two lines (#544)', `${'a'.repeat(10)}\n\n${'a'.repeat(9)}`],
        ['with 481 letters and 20 zero width spaces, 501 characters received (#544)', `${'a'.repeat(481)}${'\u200B'.repeat(20)}`],
    ])('%s answers 400, and the request stays Pending, with no log and no email', async (_, reason) => {
        // Arrange
        const { cuenta, id, name } = await conSolicitud();

        // Act
        const res = await rechazar(id, reason);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ code: 'VALIDATION_ERROR', errors: [{ path: 'reason', msg: 'reason must be 20 to 500 characters' }] });
        expect(await ZoneRequest.findByPk(id)).toMatchObject({ status: 'Pending', rejectionReason: null, reviewedBy: null });
        expect(await AdminActionLog.count({ where: { targetUserId: cuenta.usuario.id } })).toBe(0);
        // No email of this request (an email of an earlier test can still arrive late)
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(rechazada.mock.calls.filter(([, , zone]) => zone === name)).toEqual([]);
    });

    test.each([
        ['20 letters with zero width spaces between them', 'b\u200B'.repeat(20)],
        ['20 letters on two lines', `${'b'.repeat(10)}\n${'b'.repeat(10)}`],
        ['500 letters', 'c'.repeat(500)],
        ['500 emojis, one character each', '\u{1F600}'.repeat(500)],
        ['480 letters and 20 zero width spaces, 500 characters received', `${'d'.repeat(480)}${'\u200B'.repeat(20)}`],
    ])('#544: a reason of %s is accepted and saved as it came', async (_, reason) => {
        // Arrange
        const { cuenta, id, name } = await conSolicitud();

        // Act
        const res = await rechazar(id, `  ${reason}  `);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.request).toEqual({ id, status: 'Rejected', rejectionReason: reason });
        expect((await ZoneRequest.findByPk(id)).rejectionReason).toBe(reason);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(rechazada).toHaveBeenCalledWith(cuenta.usuario.email, 'Usuario', name, reason, 'http://localhost:5173/parking-request');
    });

    test('with 20 characters it is rejected, logged and emailed with the reason', async () => {
        // Arrange
        const { cuenta, id, name } = await conSolicitud();
        const reason = 'b'.repeat(20);
        const admin = await Usuario.findOne({ where: { isPrimaryAdmin: true } });

        // Act
        const res = await rechazar(id, reason);
        const mias = await request(app).get('/api/zone-requests/mine').set(bearer(cuenta.token));

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: 'Request rejected', request: { id, status: 'Rejected', rejectionReason: reason } });
        expect(mias.body.requests[0]).toMatchObject({ id, status: 'Rejected', rejectionReason: reason, zoneId: null });
        expect(await ZoneRequest.findByPk(id)).toMatchObject({ reviewedBy: admin.id });
        expect((await AdminActionLog.findAll({ where: { targetUserId: cuenta.usuario.id }, raw: true })).map((l) => [l.action, l.targetZoneId, l.details]))
            .toEqual([['request_rejected', null, `Request rejected: zone "${name}"`]]);
        await new Promise((resolve) => setImmediate(resolve));
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(rechazada).toHaveBeenCalledWith(cuenta.usuario.email, 'Usuario', name, reason, 'http://localhost:5173/parking-request');
    });

    test('a request that does not exist answers 404', async () => {
        // Act
        const res = await rechazar('00000000-0000-4000-8000-000000000000', REASON);

        // Assert
        expect([res.status, res.body.code]).toEqual([404, 'ZONE_REQUEST_NOT_FOUND']);
    });
});

describe('The phone of a zone (HU-33 AC-09)', () => {
    const NUEVA = (cambios) => ({
        name: `Zona ${unique()}`, address: 'Calle 3 # 4-5', latitude: 4.81, longitude: -75.69, open24h: true,
        vehicleTypes: [{ vehicleType: 'car', totalSlots: 2, hourlyRate: 2000 }], ...cambios,
    });
    const crear = async (body) => request(app).post('/api/zones').set(bearer(await adminToken())).send(body);

    test('POST /zones saves a valid phone, and without one it is null', async () => {
        // Act
        const con = await crear(NUEVA({ contactPhone: '3205556677' }));
        const sin = await crear(NUEVA());

        // Assert
        expect([con.status, con.body.zone.contactPhone]).toEqual([201, '3205556677']);
        expect((await Zona.findByPk(con.body.zone.id)).contactPhone).toBe('3205556677');
        expect([sin.status, sin.body.zone.contactPhone]).toEqual([201, null]);
    });

    test('POST /zones with a landline answers 400 with the field, and creates nothing', async () => {
        // Arrange
        const body = NUEVA({ contactPhone: '6012345678' });

        // Act
        const res = await crear(body);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body).toEqual({
            code: 'VALIDATION_ERROR',
            errors: [{ path: 'contactPhone', msg: 'contactPhone must be a Colombian mobile number: 10 digits starting with 3' }],
        });
        expect(await Zona.count({ where: { name: body.name } })).toBe(0);
    });

    test('the zone sends it, and the super admin and its administrator change or remove it', async () => {
        // Arrange
        const zona = await createZone(2);
        const deZona = await createUser();
        await deZona.usuario.update({ roleId: await roleId('zone_admin') });
        await ZoneAdmin.create({ zoneId: zona.id, userId: deZona.usuario.id });
        const tokenDeZona = createSessionToken(deZona.usuario, 'zone_admin', 'admin');
        const EDIT = { vehicleTypes: [{ vehicleType: 'car', totalSlots: 2, hourlyRate: 2000 }], open24h: true };
        const editar = (token, body) => request(app).put(`/api/zones/${zona.id}`).set(bearer(token)).send(body);
        const telefono = async () => (await request(app).get(`/api/zones/${zona.id}`)).body.zone.contactPhone;

        // Act and assert
        expect(await telefono()).toBeNull();
        expect((await editar(tokenDeZona, { ...EDIT, contactPhone: '3001112233' })).status).toBe(200);
        expect(await telefono()).toBe('3001112233');
        expect((await editar(tokenDeZona, EDIT)).status).toBe(200);
        expect(await telefono()).toBe('3001112233');
        const malo = await editar(tokenDeZona, { ...EDIT, contactPhone: '12345' });
        expect([malo.status, malo.body.errors?.[0]?.path]).toEqual([400, 'contactPhone']);
        expect((await editar(await adminToken(), {
            ...EDIT, name: zona.name, address: zona.address, latitude: Number(zona.latitude), longitude: Number(zona.longitude), contactPhone: null,
        })).status).toBe(200);
        expect(await telefono()).toBeNull();
    });
});

describe('An answer that waited while another super admin changed this one (#348)', () => {
    // Another super admin, with the token of the administrator login
    async function otroAdmin() {
        const cuenta = await createUser();
        await cuenta.usuario.update({ roleId: await roleId('admin') });
        return { usuario: cuenta.usuario, token: createSessionToken(cuenta.usuario, 'admin', 'admin') };
    }

    test.each([
        ['loses the role', 'approve', async (u, t) => u.update({ roleId: await roleId('user') }, { transaction: t }), 'FORBIDDEN_ROLE'],
        ['is deactivated', 'approve', (u, t) => u.update({ isActive: false }, { transaction: t }), 'ACCOUNT_DEACTIVATED'],
        ['loses the role', 'reject', async (u, t) => u.update({ roleId: await roleId('user') }, { transaction: t }), 'FORBIDDEN_ROLE'],
        ['is deactivated', 'reject', (u, t) => u.update({ isActive: false }, { transaction: t }), 'ACCOUNT_DEACTIVATED'],
    ])('a super admin who %s while the %s waits gets 403, and the request stays Pending', async (_, accion, cambio, code) => {
        // Arrange: the other change holds the row of this super admin
        const { id, name } = await conSolicitud();
        const admin = await otroAdmin();
        const t = await sequelize.transaction();
        const fila = await Usuario.findByPk(admin.usuario.id, { transaction: t, lock: t.LOCK.UPDATE });

        // Act
        const respuesta = accion === 'approve' ? aprobar(id, admin.token) : rechazar(id, REASON, admin.token);
        await new Promise((resolve) => setTimeout(resolve, 300));
        await cambio(fila, t);
        await t.commit();
        const res = await respuesta;

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe(code);
        expect((await ZoneRequest.findByPk(id)).status).toBe('Pending');
        expect(await Zona.count({ where: { name } })).toBe(0);
    });
});
