const request = require('supertest');
const { app, createUser, adminToken, createZone } = require('./helpers');
const { Pqrs, Rol, Usuario } = require('../../src/models');
const { createSessionToken } = require('../../src/utils/sessionToken');
const mailer = require('../../src/utils/mailer');

jest.mock('../../src/utils/mailer', () => ({ enviarRespuestaPqrs: jest.fn() }));

const payload = { type: 'Complaint', subject: 'Acceso', message: 'La entrada estaba cerrada.' };
const api = (method, path, token) => request(app)[method](`/api/${path}`).set('Authorization', `Bearer ${token}`);

describe('PQRS (#492)', () => {
    let owner, other, admin;
    beforeAll(async () => {
        [owner, other, admin] = await Promise.all([createUser(), createUser(), adminToken()]);
    });
    beforeEach(() => mailer.enviarRespuestaPqrs.mockReset().mockResolvedValue(undefined));

    async function submit(extra = {}) {
        const res = await api('post', 'pqrs', owner.token).send({ ...payload, ...extra }).expect(201);
        return res.body.pqrs;
    }

    test('derives ownership and initial state from the session and accepts an optional zone', async () => {
        // Arrange
        const zone = await createZone(1);
        // Act
        const item = await submit({ zoneId: zone.id, userId: other.usuario.id, status: 'Answered', answer: 'forged' });
        // Assert
        expect(item).toMatchObject({ status: 'New', userId: owner.usuario.id, zoneId: zone.id });
        const mine = await api('get', 'pqrs/mine', owner.token).expect(200);
        expect(mine.body.pqrs).toContainEqual(expect.objectContaining({ id: item.id, answer: null }));
        const theirs = await api('get', 'pqrs/mine', other.token).query({ userId: owner.usuario.id }).expect(200);
        expect(theirs.body.pqrs).not.toContainEqual(expect.objectContaining({ id: item.id }));
    });

    test.each([
        ['type', 'unknown'], ['subject', '   '], ['subject', 'x'.repeat(101)],
        ['message', {}], ['message', 'x'.repeat(2001)], ['zoneId', 'invalid'],
    ])('reports a field error for invalid %s', async (field, value) => {
        // Arrange
        const data = { ...payload, [field]: value };
        // Act
        const res = await api('post', 'pqrs', owner.token).send(data).expect(400);
        // Assert
        expect(res.body.errors).toContainEqual(expect.objectContaining({ path: field }));
    });

    test('accepts the exact text limits without a zone', async () => {
        // Arrange
        const data = { subject: '🙂'.repeat(100), message: '🙂'.repeat(2000) };
        // Act
        const item = await submit(data);
        // Assert
        expect(item.zoneId).toBeNull();
        expect(item).toMatchObject(data);
    });

    test('checks zone existence and filters the inbox by a valid status', async () => {
        // Arrange
        const id = '00000000-0000-4000-8000-000000000001';
        // Act
        await api('post', 'pqrs', owner.token).send({ ...payload, zoneId: id }).expect(404);
        await api('get', 'admin/pqrs?status=Other', admin).expect(400);
        await api('patch', `admin/pqrs/${id}/review`, admin).expect(404);
        const item = await submit();
        await api('patch', `admin/pqrs/${item.id}/review`, admin).expect(200);
        const inbox = await api('get', 'admin/pqrs?status=InReview', admin).expect(200);
        // Assert
        expect(inbox.body.pqrs).toContainEqual(expect.objectContaining({ id: item.id, status: 'InReview' }));
        expect(inbox.body.pqrs.every((row) => row.status === 'InReview')).toBe(true);
        const answer = await api('patch', `admin/pqrs/${item.id}/answer`, admin).send({ answer: 'Listo' }).expect(200);
        expect(answer.body.pqrs.status).toBe('Answered');
    });

    test('requires a real answer, records its author and sends one email for concurrent answers', async () => {
        // Arrange
        const item = await submit();
        const path = `admin/pqrs/${item.id}/answer`;
        // Act
        await api('patch', path, admin).send({ answer: '   ' }).expect(400);
        // Assert
        expect(mailer.enviarRespuestaPqrs).not.toHaveBeenCalled();
        const responses = await Promise.all(['Primera', 'Segunda'].map(answer => api('patch', path, admin).send({ answer })));
        expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
        const stored = await Pqrs.findByPk(item.id);
        expect(stored).toMatchObject({ status: 'Answered', answeredBy: expect.any(String), answeredAt: expect.any(Date) });
        expect(mailer.enviarRespuestaPqrs).toHaveBeenCalledTimes(1);
        expect(mailer.enviarRespuestaPqrs).toHaveBeenCalledWith(
            owner.usuario.email, 'Usuario', payload.subject, stored.answer,
            `${(process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '')}/pqrs`,
        );
        await api('patch', `admin/pqrs/${item.id}/review`, admin).expect(409);
        const mine = await api('get', 'pqrs/mine', owner.token).expect(200);
        expect(mine.body.pqrs).toContainEqual(expect.objectContaining({ id: item.id, answer: stored.answer }));
    });

    test('a mail failure leaves the request available for retry', async () => {
        // Arrange
        const item = await submit();
        const path = `admin/pqrs/${item.id}/answer`;
        mailer.enviarRespuestaPqrs.mockRejectedValueOnce(new Error('Mail unavailable'));
        // Act
        await api('patch', path, admin).send({ answer: 'Respuesta' }).expect(500);
        // Assert
        expect(await Pqrs.findByPk(item.id)).toMatchObject({ status: 'New', answer: null });
        await api('patch', path, admin).send({ answer: 'Respuesta' }).expect(200);
    });

    test('restricts the inbox and accepts zone administrators in user sessions', async () => {
        // Arrange
        const id = (await submit()).id;
        // Act
        await request(app).get('/api/pqrs/mine').expect(401);
        // Assert
        await api('post', 'pqrs', admin).send(payload).expect(403);
        await api('get', 'admin/pqrs', owner.token).expect(403);
        await api('patch', `admin/pqrs/${id}/answer`, owner.token).send({ answer: 'test' }).expect(403);
        const account = await createUser();
        const role = await Rol.findOne({ where: { name: 'zone_admin' } });
        await account.usuario.update({ roleId: role.id });
        await api('post', 'pqrs', account.token).send(payload).expect(201);
        await api('get', 'admin/pqrs', account.token).expect(403);
        const adminSession = createSessionToken(account.usuario, 'zone_admin', 'admin');
        const denied = await api('get', 'pqrs/mine', adminSession).expect(403);
        expect(denied.body.code).toBe('WRONG_SESSION');
    });

    test('limits submissions per account independently of reads and other users', async () => {
        // Arrange
        const account = await createUser();
        // Act
        for (let i = 0; i < 30; i++) await api('post', 'pqrs', account.token).send({}).expect(400);
        // Assert
        await api('post', 'pqrs', account.token).send(payload).expect(429);
        await api('get', 'pqrs/mine', account.token).expect(200);
        await api('post', 'pqrs', other.token).send(payload).expect(201);
    });
});

describe('PQRS content and list projections (#492)', () => {
    const data = { type: 'Petition', subject: 'Pregunta', message: 'Mensaje' };

    test.each(['\u200b', '\u2800', '\u0000', '\u2060'])('rejects invisible %j in all three fields', async value => {
        // Arrange
        const { token } = await createUser();
        const admin = await adminToken();
        const { body } = await api('post', 'pqrs', token).send(data).expect(201);
        const item = body.pqrs;
        mailer.enviarRespuestaPqrs.mockClear();

        // Act
        for (const field of ['subject', 'message']) {
            const res = await api('post', 'pqrs', token).send({ ...data, [field]: value });
            expect(res.status).toBe(400);
            expect(res.body.errors[0].path).toBe(field);
        }
        const res = await api('patch', `admin/pqrs/${item.id}/answer`, admin).send({ answer: value });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.errors[0].path).toBe('answer');
        expect(await Pqrs.findByPk(item.id)).toMatchObject({ status: 'New', answer: null });
        expect(mailer.enviarRespuestaPqrs).not.toHaveBeenCalled();
    });

    test('stores sanitized text and enforces the code-point limits before writing', async () => {
        // Arrange
        const { token } = await createUser();
        const admin = await adminToken();
        const answer = '🙂'.repeat(1996) + 'Ho\u0000la';

        // Act
        await api('post', 'pqrs', token).send({ ...data, subject: '❤️'.repeat(51) }).expect(400);
        await api('post', 'pqrs', token).send({ ...data, message: '❤️'.repeat(1001) }).expect(400);
        const created = await api('post', 'pqrs', token).send({ ...data, subject: 'Ho\u0000la', message: 'Ho\u0000la' }).expect(201);
        const path = `admin/pqrs/${created.body.pqrs.id}/answer`;
        await api('patch', path, admin).send({ answer: '🙂'.repeat(2001) }).expect(400);
        await api('patch', path, admin).send({ answer }).expect(200);

        // Assert
        expect(await Pqrs.findByPk(created.body.pqrs.id)).toMatchObject({
            subject: 'Hola', message: 'Hola', answer: '🙂'.repeat(1996) + 'Hola',
        });
    });

    test('both lists order requests from the same second by milliseconds before UUID', async () => {
        // Arrange
        const { usuario, token } = await createUser();
        const admin = await adminToken();
        const older = await Pqrs.create({ ...data, userId: usuario.id, id: 'ffffffff-0000-4000-8000-000000000001',
            createdAt: new Date('2026-01-01T10:00:00.100Z') });
        const newer = await Pqrs.create({ ...data, userId: usuario.id, id: '00000000-0000-4000-8000-000000000002',
            createdAt: new Date('2026-01-01T10:00:00.800Z') });

        // Act
        const mine = await api('get', 'pqrs/mine', token).expect(200);
        const inbox = await api('get', 'admin/pqrs', admin).expect(200);

        // Assert
        for (const response of [mine, inbox]) {
            const rows = response.body.pqrs.filter(row => row.userId === usuario.id);
            expect(rows.map(row => row.id)).toEqual([newer.id, older.id]);
            expect(rows.map(row => row.createdAt)).toEqual([newer.createdAt.toISOString(), older.createdAt.toISOString()]);
        }
    });

    test('orders both lists newest first and returns the fields needed by each audience', async () => {
        // Arrange
        const { usuario, token } = await createUser();
        const admin = await adminToken();
        const zone = await createZone(1);
        const first = await Pqrs.create({ ...data, userId: usuario.id, createdAt: new Date('2025-01-01Z') });
        const second = await Pqrs.create({ ...data, userId: usuario.id, zoneId: zone.id, createdAt: new Date('2025-02-01Z') });
        await api('patch', `admin/pqrs/${second.id}/answer`, admin).send({ answer: 'Respuesta' }).expect(200);

        // Act
        const mine = (await api('get', 'pqrs/mine', token).expect(200)).body.pqrs;
        const inbox = (await api('get', 'admin/pqrs', admin).expect(200)).body.pqrs.filter(row => row.userId === usuario.id);

        // Assert
        for (const list of [mine, inbox]) {
            expect(list.map(row => row.id)).toEqual([second.id, first.id]);
            expect(list[0].zone).toEqual({ id: zone.id, name: zone.name });
            expect(list[1].zone).toBeNull();
        }
        expect(mine[0]).not.toHaveProperty('answeredBy');
        expect(mine[0]).not.toHaveProperty('user');
        expect(inbox[0].user).toEqual({ fullName: usuario.fullName, email: usuario.email });
        expect(inbox[0].answeredBy).toEqual(expect.any(String));
    });
});

test.each(['ACCOUNT_DEACTIVATED', 'FORBIDDEN_ROLE'])('creation returns 403 %s if the account changes after authentication', async code => {
    // Arrange
    const { usuario, token } = await createUser();
    const admin = await Rol.findOne({ where: { name: 'admin' } });
    Usuario.addHook('afterFind', 'changePqrsSender', async (account, options) => {
        if (options.transaction || !account?.role) return;
        await usuario.update(code === 'ACCOUNT_DEACTIVATED' ? { isActive: false } : { roleId: admin.id });
    });

    try {
        // Act
        const response = await api('post', 'pqrs', token).send(payload);

        // Assert
        expect(response.status).toBe(403);
        expect(response.body.code).toBe(code);
        expect(await Pqrs.count({ where: { userId: usuario.id } })).toBe(0);
    } finally {
        Usuario.removeHook('afterFind', 'changePqrsSender');
    }
});

describe.each(['review', 'answer'])('account change during %s (#492)', action => {
    test.each(['ACCOUNT_DEACTIVATED', 'FORBIDDEN_ROLE'])('returns 403 %s after authentication', async code => {
        // Arrange
        const actor = (await createUser()).usuario;
        const userRoleId = actor.roleId;
        const role = await Rol.findOne({ where: { name: 'admin' } });
        await actor.update({ roleId: role.id });
        const token = createSessionToken(actor, 'admin', 'admin');
        const { usuario } = await createUser();
        const item = await Pqrs.create({ ...payload, userId: usuario.id });
        mailer.enviarRespuestaPqrs.mockClear();

        // Change the database after middleware reads the account, before the decision reads it.
        Usuario.addHook('afterFind', 'changePqrsActor', async (_result, options) => {
            if (options.transaction || !_result?.role) return;
            await actor.update(code === 'ACCOUNT_DEACTIVATED' ? { isActive: false } : { roleId: userRoleId });
        });

        try {
            // Act
            const result = await api('patch', `admin/pqrs/${item.id}/${action}`, token).send({ answer: 'Respuesta' });

            // Assert
            expect(result.status).toBe(403);
            expect(result.body.code).toBe(code);
            expect(await item.reload()).toMatchObject({ status: 'New', answer: null });
            expect(mailer.enviarRespuestaPqrs).not.toHaveBeenCalled();
        } finally {
            Usuario.removeHook('afterFind', 'changePqrsActor');
        }
    });
});
