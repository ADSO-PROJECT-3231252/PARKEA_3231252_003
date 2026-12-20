// HU-35 (#489): the photo a request carries (HU-33) against a real MySQL
// database. It is optional, it is checked like the photo of a zone, only the
// account that sent it and the super admin see it, approving moves it to the
// zone as its first version and rejecting removes it.
const request = require('supertest');
const { Zona, ZonePhoto, ZoneRequest, ZoneRequestPhoto, Rol, sequelize } = require('../../src/models');
const mailer = require('../../src/utils/mailer');
const { createSessionToken } = require('../../src/utils/sessionToken');
const { app, unique, createUser, adminToken } = require('./helpers');

const KB = 1024;
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const roleId = async (name) => (await Rol.findOne({ where: { name } })).id;

const jpegOf = (size, fillByte = 0x41) => Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(size - 4, fillByte)]);
const webpOf = (size) => Buffer.concat([Buffer.from('RIFF\x24\x08\x00\x00WEBPVP8 ', 'latin1'), Buffer.alloc(size - 16, 0x42)]);
const PHOTO = jpegOf(150 * KB);
const THUMBNAIL = jpegOf(20 * KB, 0x43);
const conFoto = (photo = PHOTO, thumbnail = THUMBNAIL) => ({ photo: photo.toString('base64'), thumbnail: thumbnail.toString('base64') });

// A request like the one of "Registrar mi parqueadero"
const solicitud = (cambios = {}) => ({
    name: `Parqueadero ${unique()}`,
    address: 'Calle 10 # 5-20',
    latitude: 4.8133,
    longitude: -75.6961,
    open24h: true,
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 3, hourlyRate: 3000 }],
    description: 'Parqueadero cubierto con vigilancia todo el día.',
    ...cambios,
});
const enviar = (cuenta, body) => request(app).post('/api/zone-requests').set(bearer(cuenta.token)).send(body);
const mine = (cuenta) => request(app).get('/api/zone-requests/mine').set(bearer(cuenta.token));
const aprobar = async (id) => request(app).post(`/api/admin/zone-requests/${id}/approve`).set(bearer(await adminToken()));
const rechazar = async (id) => request(app).post(`/api/admin/zone-requests/${id}/reject`).set(bearer(await adminToken()))
    .send({ reason: 'La foto deja ver las placas de los carros.' });
// The photo of a request, as the account that sent it or the super admin
const suya = (cuenta, id, file = 'photo') => request(app).get(`/api/zone-requests/${id}/${file === 'photo' ? 'photo' : 'photo/thumbnail'}`).set(bearer(cuenta.token));
const delAdmin = async (id, file = 'photo') => request(app).get(`/api/admin/zone-requests/${id}/${file === 'photo' ? 'photo' : 'photo/thumbnail'}`).set(bearer(await adminToken()));

// A user with a Pending request with a photo
async function conSolicitud(body = { ...solicitud(), ...conFoto() }) {
    const cuenta = await createUser();
    const res = await enviar(cuenta, body);
    expect(res.status).toBe(201);
    return { cuenta, id: res.body.request.id, name: res.body.request.name };
}

beforeEach(() => {
    jest.spyOn(mailer, 'enviarCorreoSolicitudAprobada').mockResolvedValue();
    jest.spyOn(mailer, 'enviarCorreoSolicitudRechazada').mockResolvedValue();
});
afterEach(() => jest.restoreAllMocks());

describe('Sending a request with a photo (HU-35 AC-01, AC-02)', () => {
    test('the request keeps it, and says it has one everywhere it is listed, without reading the photo', async () => {
        // Arrange: the SQL of the lists
        const { cuenta, id } = await conSolicitud();
        const consultas = [];
        sequelize.options.logging = (sql) => consultas.push(sql);

        // Act
        const token = await adminToken();
        const mias = await mine(cuenta);
        const lista = await request(app).get('/api/admin/zone-requests?status=Pending&limit=100').set(bearer(token));
        sequelize.options.logging = false;

        // Assert
        const fila = await ZoneRequestPhoto.findByPk(id);
        expect([fila.contentType, fila.photo.equals(PHOTO), fila.thumbnail.equals(THUMBNAIL)]).toEqual(['image/jpeg', true, true]);
        const enviada = mias.body.requests[0];
        expect(enviada).toMatchObject({ id, hasPhoto: true });
        expect(enviada).not.toHaveProperty('photo');
        expect(lista.body.requests.find((r) => r.id === id)).toMatchObject({ hasPhoto: true });
        expect(consultas.filter((sql) => sql.includes('`photo`.`request_id` AS `photo.requestId`'))).toHaveLength(2);
        expect(consultas.filter((sql) => /`photo`\.`(photo|thumbnail)`/.test(sql))).toEqual([]);
    });

    test('without a photo it is sent as before, and says it has none', async () => {
        // Act
        const cuenta = await createUser();
        const res = await enviar(cuenta, solicitud());
        const foto = await suya(cuenta, res.body.request.id);

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.request.hasPhoto).toBe(false);
        expect([foto.status, foto.body]).toEqual([404, { code: 'PHOTO_NOT_FOUND', message: 'This request has no photo' }]);
    });

    test('the account that sent it and the super admin see it, as a file that the browser never keeps', async () => {
        // Arrange
        const { cuenta, id } = await conSolicitud({ ...solicitud(), ...conFoto(webpOf(10 * KB), webpOf(2 * KB)) });

        // Act
        const [photo, small, admin, adminSmall] = await Promise.all([suya(cuenta, id), suya(cuenta, id, 'thumbnail'), delAdmin(id), delAdmin(id, 'thumbnail')]);

        // Assert
        for (const res of [photo, small, admin, adminSmall]) {
            expect(res.status).toBe(200);
            expect(res.headers).toMatchObject({ 'content-type': 'image/webp', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' });
        }
        expect(photo.body.equals(webpOf(10 * KB))).toBe(true);
        expect(small.body.equals(webpOf(2 * KB))).toBe(true);
        expect(admin.body.equals(webpOf(10 * KB))).toBe(true);
    });

    test('another account sees nothing of it, and a zone administrator with an administrator session or a user on the routes of the super admin get 403', async () => {
        // Arrange
        const { cuenta, id } = await conSolicitud();
        const otra = await createUser();
        await cuenta.usuario.update({ roleId: await roleId('zone_admin') });

        // Act
        const ajena = await suya(otra, id);
        const sesionDeAdmin = await suya({ token: createSessionToken(cuenta.usuario, 'zone_admin', 'admin') }, id);
        const comoAdmin = await request(app).get(`/api/admin/zone-requests/${id}/photo`).set(bearer(otra.token));

        // Assert
        expect([ajena.status, ajena.body.code]).toEqual([404, 'PHOTO_NOT_FOUND']);
        expect([sesionDeAdmin.status, sesionDeAdmin.body.code]).toEqual([403, 'WRONG_SESSION']);
        expect([comoAdmin.status, comoAdmin.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
    });

    test('a photo of 400 KB and a small version of 40 KB go with the longest request; more than 700 kB answers 413', async () => {
        // Arrange: every field at its longest, the hours of the seven days,
        // and a description of 500 characters that JSON sends as \u escapes
        const larga = solicitud({
            name: `Parqueadero ${unique()}`.padEnd(100, 'a'),
            address: 'Calle 10 # 5-20 '.padEnd(255, 'b'),
            open24h: false,
            schedule: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, opensAt: '06:00', closesAt: '22:00' })),
            vehicleTypes: ['car', 'motorcycle', 'bicycle', 'tricycle', 'truck'].map((vehicleType) => ({ vehicleType, totalSlots: 100, hourlyRate: 99999 })),
            contactPhone: '3001234567',
            nit: '900123456-8',
            description: 'ñ'.repeat(500),
        });
        const json = JSON.stringify({ ...larga, ...conFoto(jpegOf(400 * KB), jpegOf(40 * KB)) }).replace(/ñ/g, '\\u00f1');
        const cuenta = await createUser();

        // Act
        const res = await request(app).post('/api/zone-requests').set(bearer(cuenta.token)).set('Content-Type', 'application/json').send(json);
        const grande = await enviar(await createUser(), { ...solicitud(), photo: 'A'.repeat(701 * KB) });

        // Assert
        expect(Buffer.byteLength(json)).toBeGreaterThan(590 * KB);
        expect(res.status).toBe(201);
        expect(res.body.request).toMatchObject({ hasPhoto: true, description: 'ñ'.repeat(500) });
        expect((await ZoneRequestPhoto.findByPk(res.body.request.id)).photo.length).toBe(400 * KB);
        expect([grande.status, grande.body.code]).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    });

    test.each([
        ['a PNG', () => ({ photo: Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64'), thumbnail: THUMBNAIL.toString('base64') }), ['photo']],
        ['the photo without its small version', () => ({ photo: PHOTO.toString('base64') }), ['thumbnail']],
        ['the small version without the photo', () => ({ thumbnail: THUMBNAIL.toString('base64') }), ['photo']],
        ['a photo of 400 KB and one byte', () => conFoto(jpegOf(400 * KB + 1)), ['photo']],
        ['a JPEG with a WebP small version', () => conFoto(PHOTO, webpOf(KB)), ['thumbnail']],
    ])('%s answers 400 with its field, and nothing is saved', async (_case, foto, fields) => {
        // Arrange
        const cuenta = await createUser();

        // Act
        const res = await enviar(cuenta, { ...solicitud(), ...foto() });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((error) => error.path)).toEqual(fields);
        expect(await ZoneRequest.count({ where: { userId: cuenta.usuario.id } })).toBe(0);
    });

    test('the fields of the request are checked before the photo', async () => {
        // Act
        const res = await enviar(await createUser(), { ...solicitud({ description: ' ' }), photo: 'no es una foto' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors.map((error) => error.path)).toEqual(['description']);
    });
});

describe('Answering a request with a photo (HU-35 AC-01)', () => {
    test('approving moves the photo to the new zone as its first version, uploaded by the account that sent it', async () => {
        // Arrange
        const { cuenta, id, name } = await conSolicitud();

        // Act
        const res = await aprobar(id);
        const zona = await Zona.findOne({ where: { name } });
        const detalle = await request(app).get(`/api/zones/${zona.id}`);
        const photo = await request(app).get(`/api/zones/${zona.id}/photo?v=1`);
        const small = await request(app).get(`/api/zones/${zona.id}/photo/thumbnail?v=1`);
        const mias = await mine(cuenta);
        const deLaSolicitud = await delAdmin(id);

        // Assert
        expect(res.status).toBe(200);
        const fila = await ZonePhoto.findByPk(zona.id);
        expect([fila.version, fila.contentType, fila.updatedBy]).toEqual([1, 'image/jpeg', cuenta.usuario.id]);
        expect(detalle.body.zone.photoVersion).toBe(1);
        expect(photo.body.equals(PHOTO)).toBe(true);
        expect(small.body.equals(THUMBNAIL)).toBe(true);
        expect(await ZoneRequestPhoto.findByPk(id)).toBeNull();
        expect(mias.body.requests[0]).toMatchObject({ status: 'Approved', hasPhoto: false });
        expect(deLaSolicitud.status).toBe(404);
    });

    test('its new administrator then changes it, with the next version', async () => {
        // Arrange
        const { cuenta, id, name } = await conSolicitud();
        await aprobar(id);
        const zona = await Zona.findOne({ where: { name } });
        const token = createSessionToken(cuenta.usuario, 'zone_admin', 'admin');

        // Act
        const res = await request(app).put(`/api/zones/${zona.id}/photo`).set(bearer(token)).send(conFoto(webpOf(5 * KB), webpOf(KB)));

        // Assert
        expect([res.status, res.body.photoVersion]).toEqual([200, 2]);
    });

    test('a request without a photo gives a zone without a photo', async () => {
        // Arrange
        const { id, name } = await conSolicitud(solicitud());

        // Act
        await aprobar(id);
        const zona = await Zona.findOne({ where: { name } });
        const detalle = await request(app).get(`/api/zones/${zona.id}`);

        // Assert
        expect(detalle.body.zone.photoVersion).toBeNull();
        expect(await ZonePhoto.findByPk(zona.id)).toBeNull();
    });

    test('if moving the photo fails, nothing changes and the request keeps it', async () => {
        // Arrange
        const { id, name } = await conSolicitud();
        jest.spyOn(ZonePhoto, 'create').mockRejectedValueOnce(new Error('the database stopped'));
        jest.spyOn(console, 'error').mockImplementation(() => {});

        // Act
        const res = await aprobar(id);

        // Assert
        expect(res.status).toBe(500);
        expect(await Zona.count({ where: { name } })).toBe(0);
        expect((await ZoneRequest.findByPk(id)).status).toBe('Pending');
        expect((await ZoneRequestPhoto.findByPk(id)).photo.equals(PHOTO)).toBe(true);
    });

    test('rejecting removes the photo: it can be the reason, and it is no longer needed', async () => {
        // Arrange
        const { cuenta, id } = await conSolicitud();

        // Act
        const res = await rechazar(id);
        const mias = await mine(cuenta);
        const foto = await suya(cuenta, id);

        // Assert
        expect(res.status).toBe(200);
        expect(await ZoneRequestPhoto.findByPk(id)).toBeNull();
        expect(mias.body.requests[0]).toMatchObject({ status: 'Rejected', hasPhoto: false });
        expect(foto.status).toBe(404);
    });
});
