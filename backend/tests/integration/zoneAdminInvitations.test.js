// HU-38 (#494): the invitations to administer a zone against a real MySQL
// database: who can invite and to which zone, the same answer for any email,
// the 7 days, the answers of the invited account, the approval of the super
// admin, the lists, removing an administrator from one zone, and the change
// log, also with requests that arrive at the same moment.
const crypto = require('crypto');
const request = require('supertest');
const { Usuario, Rol, ZoneAdmin, ZoneAdminInvitation, AdminActionLog } = require('../../src/models');
const { TERMS_VERSION } = require('../../src/constants/terms');
const { createSessionToken } = require('../../src/utils/sessionToken');
const mailer = require('../../src/utils/mailer');
const { waitForInvitations } = require('../../src/controllers/zoneAdminInvitation.controller');
const { app, unique, createUser, createZone, holdCreatesUntil } = require('./helpers');

const SAME_ANSWER = { message: 'If the email belongs to an account that can administer this zone, it gets an invitation' };
const DAY_MS = 24 * 60 * 60 * 1000;
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const roleId = async (name) => (await Rol.findOne({ where: { name } })).id;
const roleOf = async (id) => (await Usuario.findByPk(id, { include: [{ model: Rol, as: 'role' }] })).role.name;
const invitationsOf = (where) => ZoneAdminInvitation.findAll({ where, order: [['createdAt', 'ASC']], raw: true });

// A user (createUser) who becomes the administrator of `zonas`, with the token
// of the administrator login (#481) and, apart, the one of the user login
async function createZoneAdmin(zonas = [], fullName = null) {
    const cuenta = await createUser();
    await cuenta.usuario.update({ roleId: await roleId('zone_admin'), ...(fullName ? { fullName } : {}) });
    for (const zona of zonas) {
        await ZoneAdmin.create({ zoneId: zona.id, userId: cuenta.usuario.id });
    }
    return {
        ...cuenta,
        token: createSessionToken(cuenta.usuario, 'zone_admin', 'admin'),
        userToken: createSessionToken(cuenta.usuario, 'zone_admin', 'user'),
    };
}

// A user with the token of the user login (#481)
async function createInvitee(fullName = null) {
    const cuenta = await createUser();
    if (fullName) await cuenta.usuario.update({ fullName });
    return { ...cuenta, token: createSessionToken(cuenta.usuario, 'user', 'user') };
}

// Another super admin, with the token of the administrator login
async function createAdmin() {
    const id = crypto.randomBytes(4).toString('hex');
    const usuario = await Usuario.create({
        fullName: `Admin ${id}`,
        email: `admin.${id}@correo.test`,
        password: 'not-used',
        documentType: 'CC',
        documentNumber: String(parseInt(id, 16)).padStart(10, '4').slice(0, 10),
        roleId: await roleId('admin'),
        emailVerifiedAt: new Date(),
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(),
    });
    return { usuario, token: createSessionToken(usuario, 'admin', 'admin') };
}

// Each test invites with its own accounts: the limit of 20 an hour is per account
const inviteAsZoneAdmin = (token, zoneId, email) => request(app)
    .post(`/api/my-parking/zones/${zoneId}/invitations`).set(bearer(token)).send({ email });
const inviteAsAdmin = (token, zoneId, email) => request(app)
    .post(`/api/admin/zones/${zoneId}/invitations`).set(bearer(token)).send({ email });

let sent;

beforeEach(() => {
    sent = jest.spyOn(mailer, 'enviarInvitacionZona').mockResolvedValue();
});

afterEach(async () => {
    await waitForInvitations();
    jest.restoreAllMocks();
});

describe('Inviting an account (AC-01, AC-02)', () => {
    test('a zone administrator invites a user to their zone: one Pending invitation for 7 days that needs approval, its line in the log and its email', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona], 'Laura Marcela Gómez Ruiz');
        const invitee = await createInvitee('Andrés Pérez');
        const before = Date.now();

        // Act
        const res = await inviteAsZoneAdmin(owner.token, zona.id, invitee.usuario.email);
        await waitForInvitations();

        // Assert
        expect(res.status).toBe(202);
        expect(res.body).toEqual(SAME_ANSWER);
        const [invitation, ...others] = await invitationsOf({ zoneId: zona.id });
        expect(others).toEqual([]);
        expect(invitation).toEqual(expect.objectContaining({
            zoneId: zona.id,
            invitedUserId: invitee.usuario.id,
            invitedBy: owner.usuario.id,
            requiresApproval: 1,
            status: 'Pending',
            respondedAt: null,
            reviewedBy: null,
            reviewedAt: null,
        }));
        expect(invitation.expiresAt.getTime() - invitation.createdAt.getTime()).toBe(7 * DAY_MS);
        expect(invitation.createdAt.getTime()).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000);
        expect(invitation.createdAt.getTime()).toBeLessThanOrEqual(Date.now());
        const logs = await AdminActionLog.findAll({ where: { targetZoneId: zona.id }, raw: true });
        expect(logs.map(({ adminId, targetUserId, action, details }) => ({ adminId, targetUserId, action, details }))).toEqual([{
            adminId: owner.usuario.id,
            targetUserId: invitee.usuario.id,
            action: 'zone_admin_invited',
            details: `Invited to administer zone "${zona.name}"`,
        }]);
        expect(sent).toHaveBeenCalledTimes(1);
        expect(sent).toHaveBeenCalledWith(
            invitee.usuario.email,
            'Andrés',
            zona.name,
            'Laura G.',
            new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' }).format(invitation.expiresAt),
            'http://localhost:5173/zone-invitations',
        );
    });

    test('the super admin invites to any zone, and the invitation needs no approval', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const invitee = await createInvitee();

        // Act
        const res = await inviteAsAdmin(admin.token, zona.id, invitee.usuario.email);
        await waitForInvitations();

        // Assert
        expect(res.status).toBe(202);
        expect(res.body).toEqual(SAME_ANSWER);
        const invitations = await invitationsOf({ zoneId: zona.id });
        expect(invitations).toHaveLength(1);
        expect(invitations[0]).toEqual(expect.objectContaining({ invitedBy: admin.usuario.id, requiresApproval: 0, status: 'Pending' }));
        expect(sent).toHaveBeenCalledTimes(1);
        expect(sent.mock.calls[0][3]).toBeNull();
    });

    test('the email is found with capitals and spaces around it', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const invitee = await createInvitee();

        // Act
        const res = await inviteAsZoneAdmin(owner.token, zona.id, `  ${invitee.usuario.email.toUpperCase()}  `);
        await waitForInvitations();

        // Assert
        expect(res.status).toBe(202);
        expect((await invitationsOf({ zoneId: zona.id })).map((row) => row.invitedUserId)).toEqual([invitee.usuario.id]);
    });

    test('the same answer for an email without an account, a deactivated account, a super admin, an administrator of the zone and an account already invited: nothing is saved or sent', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const coAdmin = await createZoneAdmin([zona]);
        const deactivated = await createInvitee();
        await deactivated.usuario.update({ isActive: false });
        const superAdmin = await createAdmin();
        const invited = await createInvitee();
        await inviteAsZoneAdmin(owner.token, zona.id, invited.usuario.email);
        await waitForInvitations();
        sent.mockClear();

        // Act
        const answers = [];
        for (const email of [`nadie.${unique()}@correo.test`, deactivated.usuario.email, superAdmin.usuario.email, coAdmin.usuario.email, invited.usuario.email]) {
            const res = await inviteAsZoneAdmin(owner.token, zona.id, email);
            answers.push({ status: res.status, body: res.body });
        }
        await waitForInvitations();

        // Assert
        expect(answers).toEqual(Array(5).fill({ status: 202, body: SAME_ANSWER }));
        expect(await invitationsOf({ zoneId: zona.id })).toHaveLength(1);
        expect(sent).not.toHaveBeenCalled();
        expect(await AdminActionLog.count({ where: { targetZoneId: zona.id } })).toBe(1);
    });

    test('a zone of someone else, or one that does not exist, answers 404 and saves nothing', async () => {
        // Arrange
        const [mine, other] = await Promise.all([createZone(3), createZone(3)]);
        const owner = await createZoneAdmin([mine]);
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const missing = '00000000-0000-4000-8000-000000000000';

        // Act
        const answers = await Promise.all([
            inviteAsZoneAdmin(owner.token, other.id, invitee.usuario.email),
            inviteAsZoneAdmin(owner.token, missing, invitee.usuario.email),
            inviteAsAdmin(admin.token, missing, invitee.usuario.email),
        ]);
        await waitForInvitations();

        // Assert
        answers.forEach((res) => {
            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 'ZONE_NOT_FOUND', message: 'Zone not found' });
        });
        expect(await invitationsOf({ invitedUserId: invitee.usuario.id })).toEqual([]);
    });

    test('inviting oneself answers 400, also with capitals and spaces', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const admin = await createAdmin();

        // Act
        const answers = await Promise.all([
            inviteAsZoneAdmin(owner.token, zona.id, ` ${owner.usuario.email.toUpperCase()} `),
            inviteAsAdmin(admin.token, zona.id, admin.usuario.email),
        ]);

        // Assert
        answers.forEach((res) => {
            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 'ZONE_INVITATION_SELF', message: 'You cannot invite yourself' });
        });
        expect(await invitationsOf({ zoneId: zona.id })).toEqual([]);
    });

    test.each([
        ['no email', undefined, 'Email is required'],
        ['an empty one', '', 'Email is required'],
        ['only spaces', '   ', 'Email is required'],
        ['not an email', 'laura@', 'Invalid email'],
        ['a number', 12345, 'Email must be text'],
        ['a list', ['a@b.co'], 'Email must be text'],
        ['more than 100 characters', `a@${'b'.repeat(50)}.${'c'.repeat(50)}.co`, 'Email must be at most 100 characters'],
    ])('%s answers 400 with the rule', async (_, email, msg) => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);

        // Act
        const res = await inviteAsZoneAdmin(owner.token, zona.id, email);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors.map((error) => error.msg)).toEqual([msg]);
    });

    test('only a zone administrator with an administrator session, or the super admin, can invite', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const admin = await createAdmin();
        const user = await createInvitee();
        const email = `nadie.${unique()}@correo.test`;

        // Act
        const [wrongSession, asUser, adminOnZoneAdminRoute, zoneAdminOnAdminRoute, noToken] = await Promise.all([
            inviteAsZoneAdmin(owner.userToken, zona.id, email),
            inviteAsZoneAdmin(user.token, zona.id, email),
            inviteAsZoneAdmin(admin.token, zona.id, email),
            inviteAsAdmin(owner.token, zona.id, email),
            request(app).post(`/api/admin/zones/${zona.id}/invitations`).send({ email }),
        ]);

        // Assert
        expect([wrongSession.status, wrongSession.body.code]).toEqual([403, 'WRONG_SESSION']);
        expect([asUser.status, asUser.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect([adminOnZoneAdminRoute.status, adminOnZoneAdminRoute.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect([zoneAdminOnAdminRoute.status, zoneAdminOnAdminRoute.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect(noToken.status).toBe(401);
    });

    test('a Pending invitation past its 7 days gives way to a new one, and only then is it saved as Expired', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const invitee = await createInvitee();
        await inviteAsZoneAdmin(owner.token, zona.id, invitee.usuario.email);
        await waitForInvitations();
        const [old] = await invitationsOf({ zoneId: zona.id });
        await ZoneAdminInvitation.update(
            { createdAt: new Date(old.createdAt.getTime() - 7 * DAY_MS), expiresAt: old.createdAt },
            { where: { id: old.id } },
        );
        sent.mockClear();

        // Act
        const res = await inviteAsZoneAdmin(owner.token, zona.id, invitee.usuario.email);
        await waitForInvitations();

        // Assert
        expect(res.status).toBe(202);
        const rows = await invitationsOf({ zoneId: zona.id });
        expect(rows.map((row) => [row.id === old.id, row.status])).toEqual([[true, 'Expired'], [false, 'Pending']]);
        expect(sent).toHaveBeenCalledTimes(1);
    });

    test('the 21st request of an account in one hour answers 429, also with emails without an account, and another account can still invite', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const other = await createZoneAdmin([zona]);

        // Act
        const statuses = [];
        for (let i = 0; i < 21; i += 1) {
            statuses.push((await inviteAsZoneAdmin(owner.token, zona.id, `nadie.${unique()}@correo.test`)).status);
        }
        const otherAccount = await inviteAsZoneAdmin(other.token, zona.id, `nadie.${unique()}@correo.test`);

        // Assert
        expect(statuses).toEqual([...Array(20).fill(202), 429]);
        expect(otherAccount.status).toBe(202);
    });

    test('two administrators of the zone who invite the same account at the same moment leave one invitation and send one email', async () => {
        // Arrange
        const zona = await createZone(3);
        const [first, second] = await Promise.all([createZoneAdmin([zona]), createZoneAdmin([zona])]);
        const invitee = await createInvitee();
        const hold = holdCreatesUntil(ZoneAdminInvitation, 2);

        // Act
        const answers = await Promise.all([
            inviteAsZoneAdmin(first.token, zona.id, invitee.usuario.email),
            inviteAsZoneAdmin(second.token, zona.id, invitee.usuario.email),
        ]);
        await waitForInvitations();

        // Assert: the second one waited at the lock of the account, so it
        // never reached its insert
        expect(answers.map((res) => res.status)).toEqual([202, 202]);
        expect(hold.waiting()).toBe(1);
        expect(await invitationsOf({ zoneId: zona.id })).toHaveLength(1);
        expect(sent).toHaveBeenCalledTimes(1);
    });

    test('six accounts invited to the same zone at the same moment, held until all reach their insert, get one invitation each', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const invitees = await Promise.all(Array.from({ length: 6 }, () => createInvitee()));
        const hold = holdCreatesUntil(ZoneAdminInvitation, 6);

        // Act
        const answers = await Promise.all(invitees.map((invitee) => inviteAsZoneAdmin(owner.token, zona.id, invitee.usuario.email)));
        await waitForInvitations();

        // Assert
        expect(answers.map((res) => res.status)).toEqual(Array(6).fill(202));
        expect(hold.waiting()).toBe(6);
        expect((await invitationsOf({ zoneId: zona.id })).map((row) => row.invitedUserId).sort())
            .toEqual(invitees.map((invitee) => invitee.usuario.id).sort());
        expect(sent).toHaveBeenCalledTimes(6);
    });

    test('a zone administrator removed from the zone after the answer, before the invitation is saved, saves nothing', async () => {
        // Arrange: the first lock of the invitation waits until the super
        // admin has removed the zone administrator
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const invitee = await createInvitee();
        const findByPk = Usuario.findByPk.bind(Usuario);
        let reached;
        const atLock = new Promise((resolve) => { reached = resolve; });
        let letGo;
        const gate = new Promise((resolve) => { letGo = resolve; });
        jest.spyOn(Usuario, 'findByPk').mockImplementation(async (...args) => {
            if (args[1]?.lock) {
                reached();
                await gate;
            }
            return findByPk(...args);
        });

        // Act
        const res = await inviteAsZoneAdmin(owner.token, zona.id, invitee.usuario.email);
        await atLock;
        await ZoneAdmin.destroy({ where: { zoneId: zona.id, userId: owner.usuario.id } });
        letGo();
        await waitForInvitations();

        // Assert
        expect(res.status).toBe(202);
        expect(await invitationsOf({ zoneId: zona.id })).toEqual([]);
        expect(sent).not.toHaveBeenCalled();
    });

    test('a role read in the token is not enough: the role of the account now decides', async () => {
        // Arrange: the zone administrator went back to user after the token
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        await owner.usuario.update({ roleId: await roleId('user') });
        const invitee = await createInvitee();

        // Act
        const res = await inviteAsZoneAdmin(owner.token, zona.id, invitee.usuario.email);

        // Assert
        expect([res.status, res.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect(await roleOf(owner.usuario.id)).toBe('user');
    });
});
