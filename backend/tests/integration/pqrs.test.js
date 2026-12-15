const request = require('supertest');
const { app, createUser, adminToken, createZone } = require('./helpers');
const { Pqrs, Rol } = require('../../src/models');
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
        const zone = await createZone(1);
        const item = await submit({ zoneId: zone.id, userId: other.usuario.id, status: 'Answered', answer: 'forged' });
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
        const res = await api('post', 'pqrs', owner.token).send({ ...payload, [field]: value }).expect(400);
        expect(res.body.errors).toContainEqual(expect.objectContaining({ path: field }));
    });

    test('accepts the exact text limits without a zone', async () => {
        const item = await submit({ subject: 'a'.repeat(100), message: 'b'.repeat(2000) });
        expect(item.zoneId).toBeNull();
    });

    test('checks zone existence and filters the inbox by a valid status', async () => {
        const id = '00000000-0000-4000-8000-000000000001';
        await api('post', 'pqrs', owner.token).send({ ...payload, zoneId: id }).expect(404);
        await api('get', 'admin/pqrs?status=Other', admin).expect(400);
        await api('patch', `admin/pqrs/${id}/review`, admin).expect(404);
        const item = await submit();
        await api('patch', `admin/pqrs/${item.id}/review`, admin).expect(200);
        const inbox = await api('get', 'admin/pqrs?status=InReview', admin).expect(200);
        expect(inbox.body.pqrs).toContainEqual(expect.objectContaining({ id: item.id, status: 'InReview' }));
        expect(inbox.body.pqrs.every((row) => row.status === 'InReview')).toBe(true);
        const answer = await api('patch', `admin/pqrs/${item.id}/answer`, admin).send({ answer: 'Listo' }).expect(200);
        expect(answer.body.pqrs.status).toBe('Answered');
    });

    test('requires a real answer, records its author and sends one email for concurrent answers', async () => {
        const item = await submit();
        const path = `admin/pqrs/${item.id}/answer`;
        await api('patch', path, admin).send({ answer: '   ' }).expect(400);
        expect(mailer.enviarRespuestaPqrs).not.toHaveBeenCalled();
        const responses = await Promise.all(['Primera', 'Segunda'].map(answer => api('patch', path, admin).send({ answer })));
        expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
        const stored = await Pqrs.findByPk(item.id);
        expect(stored).toMatchObject({ status: 'Answered', answeredBy: expect.any(String), answeredAt: expect.any(Date) });
        expect(mailer.enviarRespuestaPqrs).toHaveBeenCalledTimes(1);
        expect(mailer.enviarRespuestaPqrs).toHaveBeenCalledWith(owner.usuario.email, owner.usuario.fullName, payload.subject, stored.answer);
        await api('patch', `admin/pqrs/${item.id}/review`, admin).expect(409);
        const mine = await api('get', 'pqrs/mine', owner.token).expect(200);
        expect(mine.body.pqrs).toContainEqual(expect.objectContaining({ id: item.id, answer: stored.answer }));
    });

    test('a mail failure leaves the request available for retry', async () => {
        const item = await submit();
        const path = `admin/pqrs/${item.id}/answer`;
        mailer.enviarRespuestaPqrs.mockRejectedValueOnce(new Error('Mail unavailable'));
        await api('patch', path, admin).send({ answer: 'Respuesta' }).expect(500);
        expect(await Pqrs.findByPk(item.id)).toMatchObject({ status: 'New', answer: null });
        await api('patch', path, admin).send({ answer: 'Respuesta' }).expect(200);
    });

    test('restricts the inbox and accepts zone administrators in user sessions', async () => {
        const id = (await submit()).id;
        await request(app).get('/api/pqrs/mine').expect(401);
        await api('post', 'pqrs', admin).send(payload).expect(403);
        await api('get', 'admin/pqrs', owner.token).expect(403);
        await api('patch', `admin/pqrs/${id}/answer`, owner.token).send({ answer: 'test' }).expect(403);
        const account = await createUser();
        const role = await Rol.findOne({ where: { name: 'zone_admin' } });
        await account.usuario.update({ roleId: role.id });
        await api('post', 'pqrs', account.token).send(payload).expect(201);
        await api('get', 'admin/pqrs', account.token).expect(403);
    });

    test('limits submissions per account independently of reads and other users', async () => {
        const account = await createUser();
        for (let i = 0; i < 30; i++) await api('post', 'pqrs', account.token).send({}).expect(400);
        await api('post', 'pqrs', account.token).send(payload).expect(429);
        await api('get', 'pqrs/mine', account.token).expect(200);
        await api('post', 'pqrs', other.token).send(payload).expect(201);
    });
});
