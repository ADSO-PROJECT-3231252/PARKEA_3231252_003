// HU-35 (#489): the photo of a zone against a real MySQL database. Its
// administrator uploads, changes and removes it, the super admin removes it
// (and it is logged), anyone sees it with its type and its cache, and a
// changed photo never shows old.
const request = require('supertest');
const { Usuario, Rol, ZoneAdmin, ZonePhoto, AdminActionLog, sequelize } = require('../../src/models');
const { createSessionToken } = require('../../src/utils/sessionToken');
const { app, unique, createUser, adminToken, createZone } = require('./helpers');

const KB = 1024;
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const roleId = async (name) => (await Rol.findOne({ where: { name } })).id;

// Real files of 2 x 2 px, and files of `size` bytes that start like each type
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDnKKKK+/PhD//Z', 'base64');
const WEBP = Buffer.from('UklGRjoAAABXRUJQVlA4IC4AAAAQAgCdASoCAAIAAUAmJaACdLoB+AH4AAPIAP7tTd/9QWCsy/ew/+jBcBwPeEAA', 'base64');
const jpegOf = (size) => Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(size - 4, 0x41)]);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const body = (photo, thumbnail) => ({ photo: photo.toString('base64'), thumbnail: thumbnail.toString('base64') });
const upload = (token, id, sent = body(JPEG, JPEG)) => request(app).put(`/api/zones/${id}/photo`).set(bearer(token)).send(sent);
const remove = (token, id) => request(app).delete(`/api/zones/${id}/photo`).set(bearer(token));
// The photo as a browser gets it: supertest gives the bytes of an image as they came
const see = (id, query = '', file = 'photo') => request(app).get(`/api/zones/${id}/${file === 'photo' ? 'photo' : 'photo/thumbnail'}${query}`);
const rowOf = (id) => ZonePhoto.findByPk(id);

// A user (createUser) who becomes the administrator of `zonas`, with the
// token of the administrator login (#481)
async function createZoneAdmin(zonas = []) {
    const cuenta = await createUser();
    await cuenta.usuario.update({ roleId: await roleId('zone_admin') });
    for (const zona of zonas) {
        await ZoneAdmin.create({ zoneId: zona.id, userId: cuenta.usuario.id });
    }
    return { ...cuenta, token: createSessionToken(cuenta.usuario, 'zone_admin', 'admin') };
}

// A zone with its administrator
async function zoneWithAdmin() {
    const zona = await createZone(2);
    return { zona, dueno: await createZoneAdmin([zona]) };
}

describe('Uploading the photo of a zone (HU-35 AC-01, AC-02)', () => {
    test('its administrator uploads a JPEG with its small version, and anyone sees both as they were sent', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        const thumbnail = jpegOf(3 * KB);

        // Act
        const res = await upload(dueno.token, zona.id, body(JPEG, thumbnail));
        const photo = await see(zona.id, '?v=1');
        const small = await see(zona.id, '?v=1', 'thumbnail');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: 'Photo saved successfully', zoneId: zona.id, photoVersion: 1 });
        const fila = await rowOf(zona.id);
        expect({ version: fila.version, contentType: fila.contentType, updatedBy: fila.updatedBy }).toEqual({ version: 1, contentType: 'image/jpeg', updatedBy: dueno.usuario.id });
        expect(photo.status).toBe(200);
        expect(photo.body.equals(JPEG)).toBe(true);
        expect(photo.headers).toMatchObject({
            'content-type': 'image/jpeg',
            'content-length': String(JPEG.length),
            'x-content-type-options': 'nosniff',
            'cross-origin-resource-policy': 'cross-origin',
            'cache-control': 'public, max-age=31536000, immutable',
        });
        expect(small.status).toBe(200);
        expect(small.body.equals(thumbnail)).toBe(true);
        expect(small.headers['content-type']).toBe('image/jpeg');
    });

    test('a WebP photo is sent as image/webp', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();

        // Act
        const res = await upload(dueno.token, zona.id, body(WEBP, WEBP));
        const photo = await see(zona.id, '?v=1');

        // Assert
        expect(res.status).toBe(200);
        expect(photo.headers['content-type']).toBe('image/webp');
        expect(photo.body.equals(WEBP)).toBe(true);
    });

    test('changing it adds one to the version: the old address gets the new photo, checked again every time (AC-05)', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        await upload(dueno.token, zona.id, body(JPEG, JPEG));

        // Act
        const res = await upload(dueno.token, zona.id, body(WEBP, WEBP));
        const old = await see(zona.id, '?v=1');
        const current = await see(zona.id, '?v=2');

        // Assert
        expect(res.body.photoVersion).toBe(2);
        expect(old.body.equals(WEBP)).toBe(true);
        expect(old.headers['cache-control']).toBe('no-cache');
        expect(current.body.equals(WEBP)).toBe(true);
        expect(current.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    });

    test('a photo of 400 KB with a small version of 40 KB is saved; one byte more of each is refused and nothing changes', async () => {
        // Arrange: the photo of before stays
        const { zona, dueno } = await zoneWithAdmin();
        await upload(dueno.token, zona.id);

        // Act
        const limits = await upload(dueno.token, zona.id, body(jpegOf(400 * KB), jpegOf(40 * KB)));
        const over = await upload(dueno.token, zona.id, body(jpegOf(400 * KB + 1), jpegOf(40 * KB + 1)));

        // Assert
        expect(limits.status).toBe(200);
        expect(over.status).toBe(400);
        expect(over.body).toEqual({
            code: 'VALIDATION_ERROR',
            errors: [
                { path: 'photo', msg: 'photo must be at most 400 KB' },
                { path: 'thumbnail', msg: 'thumbnail must be at most 40 KB' },
            ],
        });
        const fila = await rowOf(zona.id);
        expect([fila.version, fila.photo.length, fila.thumbnail.length]).toEqual([2, 400 * KB, 40 * KB]);
    });

    test.each([
        ['a PNG', () => body(PNG, PNG), ['photo', 'thumbnail']],
        ['an HTML page whose name says .jpg', () => body(Buffer.from('<html><script>alert(1)</script></html>'), JPEG), ['photo']],
        ['a data URL', () => ({ photo: `data:image/jpeg;base64,${JPEG.toString('base64')}`, thumbnail: JPEG.toString('base64') }), ['photo']],
        ['a JPEG with a WebP small version', () => body(JPEG, WEBP), ['thumbnail']],
        ['the photo without its small version', () => ({ photo: JPEG.toString('base64') }), ['thumbnail']],
        ['nothing', () => ({}), ['photo', 'thumbnail']],
    ])('%s answers 400 with its fields, and saves nothing', async (_case, makeBody, fields) => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();

        // Act
        const res = await upload(dueno.token, zona.id, makeBody());

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((error) => error.path)).toEqual(fields);
        expect(await rowOf(zona.id)).toBeNull();
    });

    test('a body of more than 700 kB answers 413, and saves nothing', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();

        // Act
        const res = await upload(dueno.token, zona.id, { photo: 'A'.repeat(701 * KB), thumbnail: 'A' });

        // Assert
        expect(res.status).toBe(413);
        expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
        expect(await rowOf(zona.id)).toBeNull();
    });

    test('the zone of someone else, or one that does not exist, answers 404 ZONE_NOT_FOUND and saves nothing', async () => {
        // Arrange
        const { zona } = await zoneWithAdmin();
        const otro = await zoneWithAdmin();

        // Act
        const ajena = await upload(otro.dueno.token, zona.id);
        const ninguna = await upload(otro.dueno.token, '00000000-0000-4000-8000-000000000000');

        // Assert
        expect([ajena.status, ajena.body.code]).toEqual([404, 'ZONE_NOT_FOUND']);
        expect([ninguna.status, ninguna.body.code]).toEqual([404, 'ZONE_NOT_FOUND']);
        expect(await rowOf(zona.id)).toBeNull();
    });

    test('only its administrator with an administrator session uploads it: the super admin, a user and a user session get 403', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        const usuario = await createUser();

        // Act
        const admin = await upload(await adminToken(), zona.id);
        const user = await upload(usuario.token, zona.id);
        const sesionDeUsuario = await upload(createSessionToken(dueno.usuario, 'zone_admin', 'user'), zona.id);
        const sinToken = await request(app).put(`/api/zones/${zona.id}/photo`).send(body(JPEG, JPEG));

        // Assert
        expect([admin.status, admin.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect([user.status, user.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect([sesionDeUsuario.status, sesionDeUsuario.body.code]).toEqual([403, 'WRONG_SESSION']);
        expect([sinToken.status, sinToken.body.code]).toEqual([401, 'NO_TOKEN']);
        expect(await rowOf(zona.id)).toBeNull();
    });

    test('an account uploads 30 every hour; the 31st answers 429, also after errors', async () => {
        // Arrange: 29 that are saved and one that is refused
        const { zona, dueno } = await zoneWithAdmin();
        const respuestas = [];
        for (let i = 0; i < 29; i++) {
            respuestas.push((await upload(dueno.token, zona.id)).status);
        }
        respuestas.push((await upload(dueno.token, zona.id, body(PNG, PNG))).status);

        // Act
        const otra = await upload(dueno.token, zona.id);
        const deOtraCuenta = await upload((await createZoneAdmin([zona])).token, zona.id);

        // Assert
        expect(respuestas).toEqual([...Array(29).fill(200), 400]);
        expect([otra.status, otra.body.code]).toEqual([429, 'TOO_MANY_REQUESTS']);
        expect(deOtraCuenta.body.photoVersion).toBe(30);
    });

    test('five uploads at the same moment wait for each other, and each one gets its own version', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();

        // Act
        const respuestas = await Promise.all(Array.from({ length: 5 }, () => upload(dueno.token, zona.id)));

        // Assert
        expect(respuestas.map((res) => res.status)).toEqual(Array(5).fill(200));
        expect(respuestas.map((res) => res.body.photoVersion).sort()).toEqual([1, 2, 3, 4, 5]);
        expect((await rowOf(zona.id)).version).toBe(5);
    });

    test('two administrators of the zone who upload its first photo at the same moment both save it, one after the other', async () => {
        // Arrange: the zone has no row of photo yet, so the lock of the zone
        // is the one that makes them wait
        const { zona, dueno } = await zoneWithAdmin();
        const otro = await createZoneAdmin([zona]);

        // Act
        const respuestas = await Promise.all([upload(dueno.token, zona.id), upload(otro.token, zona.id)]);

        // Assert
        expect(respuestas.map((res) => res.status)).toEqual([200, 200]);
        expect(respuestas.map((res) => res.body.photoVersion).sort()).toEqual([1, 2]);
    });

    test.each([
        ['is deactivated', (u, t) => u.update({ isActive: false }, { transaction: t }), 403, 'ACCOUNT_DEACTIVATED'],
        ['changes its role', async (u, t) => u.update({ roleId: await roleId('user') }, { transaction: t }), 403, 'FORBIDDEN_ROLE'],
        ['leaves the zone', (u, t) => ZoneAdmin.destroy({ where: { userId: u.id }, transaction: t }), 404, 'ZONE_NOT_FOUND'],
    ])('an account that %s while its upload waits at the lock gets its answer, and nothing is saved (#348)', async (_case, cambio, status, code) => {
        // Arrange: a super admin holds the row of the account to change it
        const { zona, dueno } = await zoneWithAdmin();
        const t = await sequelize.transaction();
        const fila = await Usuario.findByPk(dueno.usuario.id, { transaction: t, lock: t.LOCK.UPDATE });

        // Act: then() sends it now (supertest only sends a request when it is awaited)
        const envio = upload(dueno.token, zona.id).then((res) => res);
        await new Promise((resolve) => setTimeout(resolve, 300));
        await cambio(fila, t);
        await t.commit();
        const res = await envio;

        // Assert
        expect([res.status, res.body.code]).toEqual([status, code]);
        expect(await rowOf(zona.id)).toBeNull();
    });
});

describe('Removing the photo of a zone (HU-35 AC-01, AC-05)', () => {
    test('its administrator removes it: the row keeps its version without the photo, nobody sees it, and nothing is logged', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        await upload(dueno.token, zona.id);

        // Act
        const res = await remove(dueno.token, zona.id);
        const photo = await see(zona.id, '?v=1');
        const small = await see(zona.id, '', 'thumbnail');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: 'Photo removed successfully', zoneId: zona.id, photoVersion: null });
        const fila = await rowOf(zona.id);
        expect([fila.photo, fila.thumbnail, fila.contentType, fila.version, fila.updatedBy]).toEqual([null, null, null, 2, dueno.usuario.id]);
        expect([photo.status, photo.body]).toEqual([404, { code: 'PHOTO_NOT_FOUND', message: 'This zone has no photo' }]);
        expect(small.status).toBe(404);
        expect(await AdminActionLog.count({ where: { targetZoneId: zona.id, action: 'zone_photo_removed' } })).toBe(0);
    });

    test('the super admin removes it, and the change log says it with the zone (AC-01)', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        await upload(dueno.token, zona.id);
        const token = await adminToken();

        // Act
        const res = await remove(token, zona.id);
        const logs = await request(app).get('/api/admin/users/logs').set(bearer(token));

        // Assert
        expect(res.status).toBe(200);
        const fila = await rowOf(zona.id);
        expect([fila.photo, fila.version]).toEqual([null, 2]);
        const linea = await AdminActionLog.findOne({ where: { targetZoneId: zona.id, action: 'zone_photo_removed' } });
        expect({ targetUserId: linea.targetUserId, details: linea.details }).toEqual({ targetUserId: null, details: `Photo removed: zone "${zona.name}"` });
        expect(fila.updatedBy).toBe(linea.adminId);
        expect(logs.body.logs[0]).toMatchObject({ action: 'zone_photo_removed', targetUser: null, targetZone: { name: zona.name } });
    });

    test('a photo uploaded after a removal gets the next version, never one that was already used', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        await upload(dueno.token, zona.id, body(JPEG, JPEG));
        await remove(dueno.token, zona.id);

        // Act
        const res = await upload(dueno.token, zona.id, body(WEBP, WEBP));
        const old = await see(zona.id, '?v=1');

        // Assert
        expect(res.body.photoVersion).toBe(3);
        expect(old.body.equals(WEBP)).toBe(true);
        expect(old.headers['cache-control']).toBe('no-cache');
    });

    test('a zone without a photo answers 404 PHOTO_NOT_FOUND, also after removing it, and nothing is logged', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        const token = await adminToken();

        // Act
        const sinFoto = await remove(token, zona.id);
        await upload(dueno.token, zona.id);
        await remove(dueno.token, zona.id);
        const otraVez = await remove(dueno.token, zona.id);

        // Assert
        expect([sinFoto.status, sinFoto.body.code]).toEqual([404, 'PHOTO_NOT_FOUND']);
        expect([otraVez.status, otraVez.body.code]).toEqual([404, 'PHOTO_NOT_FOUND']);
        expect((await rowOf(zona.id)).version).toBe(2);
        expect(await AdminActionLog.count({ where: { targetZoneId: zona.id, action: 'zone_photo_removed' } })).toBe(0);
    });

    test('the zone of someone else answers 404 ZONE_NOT_FOUND, and a user or a user session gets 403; the photo stays', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        await upload(dueno.token, zona.id);
        const otro = await zoneWithAdmin();

        // Act
        const ajena = await remove(otro.dueno.token, zona.id);
        const user = await remove((await createUser()).token, zona.id);
        const sesionDeUsuario = await remove(createSessionToken(dueno.usuario, 'zone_admin', 'user'), zona.id);
        const ninguna = await remove(await adminToken(), '00000000-0000-4000-8000-000000000000');

        // Assert
        expect([ajena.status, ajena.body.code]).toEqual([404, 'ZONE_NOT_FOUND']);
        expect([user.status, user.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect([sesionDeUsuario.status, sesionDeUsuario.body.code]).toEqual([403, 'WRONG_SESSION']);
        expect([ninguna.status, ninguna.body.code]).toEqual([404, 'ZONE_NOT_FOUND']);
        expect((await rowOf(zona.id)).version).toBe(1);
    });

    test('removing and uploading at the same moment wait for each other, and the version counts both', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        await upload(dueno.token, zona.id);

        // Act
        const [quitada, subida] = await Promise.all([remove(await adminToken(), zona.id), upload(dueno.token, zona.id)]);

        // Assert: whichever went first, each one added one
        expect([quitada.status, subida.status]).toEqual([200, 200]);
        expect((await rowOf(zona.id)).version).toBe(3);
        expect([2, 3]).toContain(subida.body.photoVersion);
    });
});

describe('Seeing the photo of a zone (HU-35 AC-05)', () => {
    test('without the version, or with a version sent twice, it is checked again every time; the browser keeps it while it does not change', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        await upload(dueno.token, zona.id);

        // Act
        const sinVersion = await see(zona.id);
        const dosVeces = await see(zona.id, '?v=1&v=1');
        const igual = await see(zona.id).set('If-None-Match', sinVersion.headers.etag);

        // Assert
        expect(sinVersion.headers['cache-control']).toBe('no-cache');
        expect(dosVeces.headers['cache-control']).toBe('no-cache');
        expect(sinVersion.headers.etag).toBeTruthy();
        expect(igual.status).toBe(304);
    });

    test('a zone that never had a photo, or that does not exist, answers 404 PHOTO_NOT_FOUND', async () => {
        // Arrange
        const zona = await createZone(1);

        // Act
        const respuestas = await Promise.all([see(zona.id), see(zona.id, '', 'thumbnail'), see(`no-existe-${unique()}`)]);

        // Assert
        expect(respuestas.map((res) => [res.status, res.body.code])).toEqual(Array(3).fill([404, 'PHOTO_NOT_FOUND']));
    });

    test('the photo of a zone that is turned off is still seen, like the zone', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();
        await upload(dueno.token, zona.id);
        await zona.update({ isActive: false });

        // Act
        const photo = await see(zona.id, '?v=1');

        // Assert
        expect(photo.status).toBe(200);
        expect(photo.body.equals(JPEG)).toBe(true);
    });
});

describe('The version of the photo in every answer with the zone (HU-35)', () => {
    // The version of the photo of `zona` in each answer that sends it
    async function versionsOf(zona, dueno) {
        const admin = await adminToken();
        const [lista, detalle, todas, suyas] = await Promise.all([
            request(app).get('/api/zones'),
            request(app).get(`/api/zones/${zona.id}`),
            request(app).get('/api/zones/all').set(bearer(admin)),
            request(app).get('/api/zones/all').set(bearer(dueno.token)),
        ]);
        const de = (zones) => zones.find((z) => z.id === zona.id).photoVersion;
        return [de(lista.body.zones), detalle.body.zone.photoVersion, de(todas.body.zones), de(suyas.body.zones)];
    }

    test('the lists, the detail and the zones of the administrators send null, then each new version, and null again after a removal', async () => {
        // Arrange
        const { zona, dueno } = await zoneWithAdmin();

        // Act
        const sinFoto = await versionsOf(zona, dueno);
        await upload(dueno.token, zona.id);
        const conFoto = await versionsOf(zona, dueno);
        await remove(dueno.token, zona.id);
        const quitada = await versionsOf(zona, dueno);
        await upload(dueno.token, zona.id);
        const otraVez = await versionsOf(zona, dueno);

        // Assert
        expect([sinFoto, conFoto, quitada, otraVez]).toEqual([[null, null, null, null], [1, 1, 1, 1], [null, null, null, null], [3, 3, 3, 3]]);
    });

    test('creating, editing and turning off a zone answer with the version of its photo', async () => {
        // Arrange
        const admin = await adminToken();
        const creada = await request(app).post('/api/zones').set(bearer(admin)).send({
            name: `Zona ${unique()}`,
            address: 'Calle 1 # 2-3',
            latitude: 4.8133,
            longitude: -75.6961,
            vehicleTypes: [{ vehicleType: 'car', totalSlots: 2, hourlyRate: 2000 }],
            open24h: true,
        });
        const dueno = await createZoneAdmin([{ id: creada.body.zone.id }]);
        await upload(dueno.token, creada.body.zone.id);
        await upload(dueno.token, creada.body.zone.id);

        // Act
        const editada = await request(app).put(`/api/zones/${creada.body.zone.id}`).set(bearer(dueno.token))
            .send({ vehicleTypes: [{ vehicleType: 'car', totalSlots: 3, hourlyRate: 2500 }], open24h: true });
        const apagada = await request(app).patch(`/api/zones/${creada.body.zone.id}/toggle`).set(bearer(dueno.token)).send({ isActive: false });

        // Assert
        expect(creada.status).toBe(201);
        expect(creada.body.zone.photoVersion).toBeNull();
        expect(editada.status).toBe(200);
        expect(editada.body.zone).toMatchObject({ totalSlots: 3, photoVersion: 2 });
        expect(apagada.status).toBe(200);
        expect(apagada.body.zone).toMatchObject({ isActive: false, photoVersion: 2 });
    });
});
