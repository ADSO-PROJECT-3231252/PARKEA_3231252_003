// HU-38 (#494): the invitations to administer a zone against a real MySQL
// database: who can invite and to which zone, the same answer for any email,
// the 7 days, the answers of the invited account, the approval of the super
// admin, the lists, removing an administrator from one zone, and the change
// log, also with requests that arrive at the same moment.
const crypto = require('crypto');
const request = require('supertest');
const { Usuario, Rol, ZoneAdmin, ZoneAdminInvitation, AdminActionLog, sequelize } = require('../../src/models');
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

// An invitation saved through the API, as a zone administrator (needs
// approval) or as the super admin
async function invited({ zona, by, invitee }) {
    const send = by.usuario.isPrimaryAdmin !== undefined && (await roleOf(by.usuario.id)) === 'admin' ? inviteAsAdmin : inviteAsZoneAdmin;
    const res = await send(by.token, zona.id, invitee.usuario.email);
    if (res.status !== 202) throw new Error(`Not invited: ${res.status}`);
    await waitForInvitations();
    // The open one: an older one of the same second can only be closed
    return ZoneAdminInvitation.findOne({ where: { zoneId: zona.id, invitedUserId: invitee.usuario.id, status: ['Pending', 'Accepted'] } });
}

// Moves the dates of an invitation `days` back, keeping its 7 days
async function ageBy(invitation, days) {
    await invitation.update({
        createdAt: new Date(invitation.createdAt.getTime() - days * DAY_MS),
        expiresAt: new Date(invitation.expiresAt.getTime() - days * DAY_MS),
    });
}

const answer = (token, id, what) => request(app).post(`/api/zone-invitations/${id}/${what}`).set(bearer(token));
const summary = (token, zoneId) => request(app).get(`/api/my-parking/zones/${zoneId}/summary`).set(bearer(token));
// The lines of a zone in the change log, in the order of the ENUM of
// action (several share a second): added, invited, accepted, rejected
const logsOf = async (zoneId) => (await AdminActionLog.findAll({ where: { targetZoneId: zoneId }, order: [['action', 'ASC']], raw: true }))
    .map(({ adminId, targetUserId, action }) => ({ adminId, targetUserId, action }));

describe('Answering an invitation (AC-02 to AC-04)', () => {
    test('"Mis invitaciones" lists the open ones of the account, with who invited, and leaves out the expired, answered and other ones', async () => {
        // Arrange
        const [z1, z2, z3, z4] = await Promise.all([createZone(3), createZone(3), createZone(3), createZone(3)]);
        const owner = await createZoneAdmin([z1, z3, z4], 'Laura Gómez');
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const other = await createInvitee();
        const fromOwner = await invited({ zona: z1, by: owner, invitee });
        const fromAdmin = await invited({ zona: z2, by: admin, invitee });
        const expired = await invited({ zona: z3, by: owner, invitee });
        await ageBy(expired, 8);
        const accepted = await invited({ zona: z4, by: owner, invitee });
        await answer(invitee.token, accepted.id, 'accept');
        await invited({ zona: z1, by: owner, invitee: other });
        await accepted.reload();

        // Act
        const res = await request(app).get('/api/zone-invitations').set(bearer(invitee.token));

        // Assert
        expect(res.status).toBe(200);
        const zoneOf = (zona) => ({ id: zona.id, name: zona.name, address: zona.address });
        const sorted = [...res.body.invitations].sort((a, b) => a.zone.name.localeCompare(b.zone.name));
        const expected = [
            { invitation: fromOwner, zona: z1, inviterName: 'Laura G.', requiresApproval: true, status: 'Pending', respondedAt: null },
            { invitation: fromAdmin, zona: z2, inviterName: null, requiresApproval: false, status: 'Pending', respondedAt: null },
            { invitation: accepted, zona: z4, inviterName: 'Laura G.', requiresApproval: true, status: 'Accepted', respondedAt: accepted.respondedAt.toISOString() },
        ].map(({ invitation, zona, ...rest }) => ({
            id: invitation.id,
            zone: zoneOf(zona),
            createdAt: invitation.createdAt.toISOString(),
            expiresAt: invitation.expiresAt.toISOString(),
            ...rest,
        })).sort((a, b) => a.zone.name.localeCompare(b.zone.name));
        expect(sorted).toEqual(expected);
        // Reading it never saves Expired
        expect((await expired.reload()).status).toBe('Pending');
    });

    test('accepting the invitation of a zone administrator gives no access until the super admin approves it', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: owner, invitee });

        // Act
        const res = await answer(invitee.token, invitation.id, 'accept');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: 'Invitation accepted', invitation: { id: invitation.id, status: 'Accepted' } });
        await invitation.reload();
        expect(invitation.status).toBe('Accepted');
        expect(invitation.respondedAt).not.toBeNull();
        expect(await ZoneAdmin.count({ where: { zoneId: zona.id, userId: invitee.usuario.id } })).toBe(0);
        expect(await roleOf(invitee.usuario.id)).toBe('user');
        const panel = await summary(createSessionToken(invitee.usuario, 'user', 'admin'), zona.id);
        expect([panel.status, panel.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect(await logsOf(zona.id)).toEqual([
            { adminId: owner.usuario.id, targetUserId: invitee.usuario.id, action: 'zone_admin_invited' },
            { adminId: invitee.usuario.id, targetUserId: invitee.usuario.id, action: 'zone_admin_invitation_accepted' },
        ]);
    });

    test('accepting the invitation of the super admin is enough: the user becomes an administrator of the zone and a zone administrator', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: admin, invitee });

        // Act
        const res = await answer(invitee.token, invitation.id, 'accept');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: 'Invitation accepted', invitation: { id: invitation.id, status: 'Approved' } });
        await invitation.reload();
        expect([invitation.status, invitation.reviewedAt]).toEqual(['Approved', null]);
        const rows = await ZoneAdmin.findAll({ where: { userId: invitee.usuario.id }, raw: true });
        expect(rows.map(({ zoneId, addedBy }) => ({ zoneId, addedBy }))).toEqual([{ zoneId: zona.id, addedBy: admin.usuario.id }]);
        expect(await roleOf(invitee.usuario.id)).toBe('zone_admin');
        const panel = await summary(createSessionToken(invitee.usuario, 'zone_admin', 'admin'), zona.id);
        expect(panel.status).toBe(200);
        expect(await logsOf(zona.id)).toEqual([
            { adminId: admin.usuario.id, targetUserId: invitee.usuario.id, action: 'zone_admin_added' },
            { adminId: admin.usuario.id, targetUserId: invitee.usuario.id, action: 'zone_admin_invited' },
            { adminId: invitee.usuario.id, targetUserId: invitee.usuario.id, action: 'zone_admin_invitation_accepted' },
        ]);
    });

    test('a zone administrator who accepts one more zone keeps the ones they had', async () => {
        // Arrange
        const [mine, more] = await Promise.all([createZone(3), createZone(3)]);
        const admin = await createAdmin();
        const owner = await createZoneAdmin([mine]);
        const invitation = await invited({ zona: more, by: admin, invitee: owner });

        // Act
        const res = await answer(owner.userToken, invitation.id, 'accept');

        // Assert
        expect(res.status).toBe(200);
        expect((await ZoneAdmin.findAll({ where: { userId: owner.usuario.id } })).map((row) => row.zoneId).sort()).toEqual([mine.id, more.id].sort());
        expect(await roleOf(owner.usuario.id)).toBe('zone_admin');
    });

    test('a rejected invitation cannot be accepted or rejected again, and an accepted one cannot be accepted twice', async () => {
        // Arrange
        const [z1, z2] = await Promise.all([createZone(3), createZone(3)]);
        const owner = await createZoneAdmin([z1, z2]);
        const invitee = await createInvitee();
        const rejected = await invited({ zona: z1, by: owner, invitee });
        const accepted = await invited({ zona: z2, by: owner, invitee });

        // Act
        const first = await answer(invitee.token, rejected.id, 'reject');
        const thenAccept = await answer(invitee.token, rejected.id, 'accept');
        const thenReject = await answer(invitee.token, rejected.id, 'reject');
        await answer(invitee.token, accepted.id, 'accept');
        const twice = await answer(invitee.token, accepted.id, 'accept');

        // Assert
        expect(first.status).toBe(200);
        expect(first.body).toEqual({ message: 'Invitation rejected', invitation: { id: rejected.id, status: 'Rejected' } });
        const already = { code: 'ZONE_INVITATION_ALREADY_ANSWERED', message: 'This invitation was already answered' };
        for (const res of [thenAccept, thenReject, twice]) {
            expect(res.status).toBe(409);
            expect(res.body).toEqual(already);
        }
        expect((await rejected.reload()).status).toBe('Rejected');
        expect(await ZoneAdmin.count({ where: { userId: invitee.usuario.id } })).toBe(0);
        expect((await logsOf(z1.id)).map((log) => log.action)).toEqual(['zone_admin_invited', 'zone_admin_invitation_rejected']);
    });

    test('an invitation past its 7 days cannot be accepted: it is saved as Expired then', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: admin, invitee });
        await ageBy(invitation, 7);

        // Act
        const first = await answer(invitee.token, invitation.id, 'accept');
        const again = await answer(invitee.token, invitation.id, 'reject');

        // Assert
        for (const res of [first, again]) {
            expect(res.status).toBe(409);
            expect(res.body).toEqual({ code: 'ZONE_INVITATION_EXPIRED', message: 'This invitation has expired' });
        }
        await invitation.reload();
        expect([invitation.status, invitation.respondedAt]).toEqual(['Expired', null]);
        expect(await ZoneAdmin.count({ where: { userId: invitee.usuario.id } })).toBe(0);
    });

    test('one second before its date it can still be accepted', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: admin, invitee });
        await invitation.update({
            createdAt: new Date(Math.floor(Date.now() / 1000) * 1000 + 2000 - 7 * DAY_MS),
            expiresAt: new Date(Math.floor(Date.now() / 1000) * 1000 + 2000),
        });

        // Act
        const res = await answer(invitee.token, invitation.id, 'accept');

        // Assert
        expect(res.status).toBe(200);
    });

    test('the invitation of another account, or one that does not exist, answers as if it did not exist', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const invitee = await createInvitee();
        const someoneElse = await createInvitee();
        const invitation = await invited({ zona, by: owner, invitee });

        // Act
        const answers = await Promise.all([
            answer(someoneElse.token, invitation.id, 'accept'),
            answer(someoneElse.token, invitation.id, 'reject'),
            answer(invitee.token, '00000000-0000-4000-8000-000000000000', 'accept'),
        ]);

        // Assert
        answers.forEach((res) => {
            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 'ZONE_INVITATION_NOT_FOUND', message: 'Invitation not found' });
        });
        expect((await invitation.reload()).status).toBe('Pending');
    });

    test('it is answered only with a user session, and never by the super admin', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const owner = await createZoneAdmin([]);
        const invitation = await invited({ zona, by: admin, invitee: owner });

        // Act
        const [adminSession, superAdmin, list] = await Promise.all([
            answer(owner.token, invitation.id, 'accept'),
            answer(admin.token, invitation.id, 'accept'),
            request(app).get('/api/zone-invitations').set(bearer(owner.token)),
        ]);

        // Assert
        expect([adminSession.status, adminSession.body.code]).toEqual([403, 'WRONG_SESSION']);
        expect([superAdmin.status, superAdmin.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect([list.status, list.body.code]).toEqual([403, 'WRONG_SESSION']);
        expect((await invitation.reload()).status).toBe('Pending');
    });

    test('accepting and rejecting at the same moment: one wins, the other finds it answered', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: admin, invitee });

        // Act
        const answers = await Promise.all([answer(invitee.token, invitation.id, 'accept'), answer(invitee.token, invitation.id, 'reject')]);

        // Assert
        expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
        await invitation.reload();
        const won = answers.find((res) => res.status === 200).body.invitation.status;
        expect(invitation.status).toBe(won);
        expect(await ZoneAdmin.count({ where: { userId: invitee.usuario.id } })).toBe(won === 'Approved' ? 1 : 0);
    });

    test('accepting while the super admin makes the account an administrator never leaves an administrator in zone_admins', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: admin, invitee });

        // Act
        const [accepted, changed] = await Promise.all([
            answer(invitee.token, invitation.id, 'accept'),
            request(app).patch(`/api/admin/users/${invitee.usuario.id}/role`).set(bearer(admin.token)).send({ role: 'admin' }),
        ]);

        // Assert: one of them happened first, and the other one saw it
        const role = await roleOf(invitee.usuario.id);
        const rows = await ZoneAdmin.count({ where: { userId: invitee.usuario.id } });
        if (role === 'admin') {
            expect([changed.status, accepted.status, accepted.body.code, rows]).toEqual([200, 403, 'FORBIDDEN_ROLE', 0]);
        } else {
            expect([accepted.status, changed.status, role, rows]).toEqual([200, 400, 'zone_admin', 1]);
        }
    });
});

const toReview = (token, query = '') => request(app).get(`/api/admin/zone-invitations${query}`).set(bearer(token));
const decide = (token, id, what) => request(app).post(`/api/admin/zone-invitations/${id}/${what}`).set(bearer(token));

// An invitation of a zone administrator that the account accepted
async function acceptedInvitation() {
    const zona = await createZone(3);
    const owner = await createZoneAdmin([zona], 'Laura Gómez');
    const invitee = await createInvitee('Andrés Pérez');
    const invitation = await invited({ zona, by: owner, invitee });
    const res = await answer(invitee.token, invitation.id, 'accept');
    if (res.status !== 200) throw new Error(`Not accepted: ${res.status}`);
    return { zona, owner, invitee, invitation: await invitation.reload() };
}

describe('"Unirse a una zona": the super admin approves or rejects (AC-03, AC-04)', () => {
    test('the list shows the accepted invitations of zone administrators with the people and the zone, and counts the ones to approve', async () => {
        // Arrange: one to approve, and others that never reach it
        const admin = await createAdmin();
        const { zona, owner, invitee, invitation } = await acceptedInvitation();
        const z2 = await createZone(3);
        const byAdmin = await invited({ zona: z2, by: admin, invitee: await createInvitee() });
        const pending = await invited({ zona, by: owner, invitee: await createInvitee() });

        // Act
        const res = await toReview(admin.token, '?status=Accepted&limit=100');

        // Assert
        expect(res.status).toBe(200);
        const mine = res.body.invitations.find((row) => row.id === invitation.id);
        expect(mine).toEqual({
            id: invitation.id,
            status: 'Accepted',
            zone: { id: zona.id, name: zona.name },
            invitedUser: { id: invitee.usuario.id, fullName: 'Andrés Pérez', email: invitee.usuario.email },
            inviter: { id: owner.usuario.id, fullName: 'Laura Gómez' },
            reviewer: null,
            createdAt: invitation.createdAt.toISOString(),
            respondedAt: invitation.respondedAt.toISOString(),
            reviewedAt: null,
        });
        const ids = res.body.invitations.map((row) => row.id);
        expect(ids).not.toContain(byAdmin.id);
        expect(ids).not.toContain(pending.id);
        expect(res.body.invitations.every((row) => row.status === 'Accepted')).toBe(true);
        expect(res.body.pendingCount).toBe(await ZoneAdminInvitation.count({ where: { requiresApproval: true, status: 'Accepted' } }));
        expect(res.body.total).toBe(res.body.pendingCount);
        expect([res.body.page, res.body.limit]).toEqual([1, 100]);
    });

    test('approving adds the account to the zone as a zone administrator, with the super admin in added_by and the log', async () => {
        // Arrange
        const admin = await createAdmin();
        const { zona, owner, invitee, invitation } = await acceptedInvitation();

        // Act
        const res = await decide(admin.token, invitation.id, 'approve');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: 'Invitation approved', invitation: { id: invitation.id, status: 'Approved' } });
        await invitation.reload();
        expect([invitation.status, invitation.reviewedBy, invitation.reviewedAt === null]).toEqual(['Approved', admin.usuario.id, false]);
        const rows = await ZoneAdmin.findAll({ where: { userId: invitee.usuario.id }, raw: true });
        expect(rows.map(({ zoneId, addedBy }) => ({ zoneId, addedBy }))).toEqual([{ zoneId: zona.id, addedBy: admin.usuario.id }]);
        expect(await roleOf(invitee.usuario.id)).toBe('zone_admin');
        expect((await summary(createSessionToken(invitee.usuario, 'zone_admin', 'admin'), zona.id)).status).toBe(200);
        expect(await logsOf(zona.id)).toEqual([
            { adminId: admin.usuario.id, targetUserId: invitee.usuario.id, action: 'zone_admin_added' },
            { adminId: owner.usuario.id, targetUserId: invitee.usuario.id, action: 'zone_admin_invited' },
            { adminId: invitee.usuario.id, targetUserId: invitee.usuario.id, action: 'zone_admin_invitation_accepted' },
            { adminId: admin.usuario.id, targetUserId: invitee.usuario.id, action: 'zone_admin_invitation_approved' },
        ]);
        // Approved: it shows in the filter of approved ones
        const approved = await toReview(admin.token, '?status=Approved&limit=100');
        expect(approved.body.invitations.find((row) => row.id === invitation.id).reviewer).toEqual({ id: admin.usuario.id, fullName: admin.usuario.fullName });
    });

    test('rejecting closes it without access, and the zone can invite the account again', async () => {
        // Arrange
        const admin = await createAdmin();
        const { zona, owner, invitee, invitation } = await acceptedInvitation();

        // Act
        const res = await decide(admin.token, invitation.id, 'reject');
        const again = await invited({ zona, by: owner, invitee });

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: 'Invitation rejected', invitation: { id: invitation.id, status: 'Rejected' } });
        await invitation.reload();
        expect([invitation.status, invitation.reviewedBy]).toEqual(['Rejected', admin.usuario.id]);
        expect(await ZoneAdmin.count({ where: { userId: invitee.usuario.id } })).toBe(0);
        expect(await roleOf(invitee.usuario.id)).toBe('user');
        expect(again.id).not.toBe(invitation.id);
        expect(again.status).toBe('Pending');
        const rejected = await toReview(admin.token, '?status=Rejected&limit=100');
        expect(rejected.body.invitations.map((row) => row.id)).toContain(invitation.id);
    });

    test('an invitation answered by a super admin, or not accepted, cannot be answered again', async () => {
        // Arrange
        const admin = await createAdmin();
        const { invitation } = await acceptedInvitation();
        await decide(admin.token, invitation.id, 'approve');
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const pending = await invited({ zona, by: owner, invitee: await createInvitee() });
        const byAdmin = await invited({ zona, by: admin, invitee: await createInvitee() });

        // Act
        const [twice, rejectApproved, notAccepted, notInRequests, missing] = await Promise.all([
            decide(admin.token, invitation.id, 'approve'),
            decide(admin.token, invitation.id, 'reject'),
            decide(admin.token, pending.id, 'approve'),
            decide(admin.token, byAdmin.id, 'approve'),
            decide(admin.token, '00000000-0000-4000-8000-000000000000', 'reject'),
        ]);

        // Assert
        for (const res of [twice, rejectApproved]) {
            expect(res.status).toBe(409);
            expect(res.body).toEqual({ code: 'ZONE_INVITATION_ALREADY_REVIEWED', message: 'This invitation was already reviewed' });
        }
        for (const res of [notAccepted, notInRequests, missing]) {
            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 'ZONE_INVITATION_NOT_FOUND', message: 'Invitation not found' });
        }
        expect((await pending.reload()).status).toBe('Pending');
    });

    test('a deactivated account, or one that became a super admin, cannot be approved, but can be rejected', async () => {
        // Arrange
        const admin = await createAdmin();
        const first = await acceptedInvitation();
        const second = await acceptedInvitation();
        await first.invitee.usuario.update({ isActive: false });
        await second.invitee.usuario.update({ roleId: await roleId('admin') });

        // Act
        const deactivated = await decide(admin.token, first.invitation.id, 'approve');
        const isAdmin = await decide(admin.token, second.invitation.id, 'approve');
        const rejected = await decide(admin.token, second.invitation.id, 'reject');

        // Assert
        expect([deactivated.status, deactivated.body]).toEqual([409, { code: 'ZONE_INVITATION_ACCOUNT_DEACTIVATED', message: 'The account of this invitation is deactivated' }]);
        expect([isAdmin.status, isAdmin.body]).toEqual([409, { code: 'ZONE_INVITATION_ACCOUNT_IS_ADMIN', message: 'The account of this invitation is an administrator' }]);
        expect(rejected.status).toBe(200);
        expect(await ZoneAdmin.count({ where: { userId: [first.invitee.usuario.id, second.invitee.usuario.id] } })).toBe(0);
        expect((await first.invitation.reload()).status).toBe('Accepted');
    });

    test('the invitation goes on if the zone administrator who sent it left the zone', async () => {
        // Arrange
        const admin = await createAdmin();
        const { zona, owner, invitee, invitation } = await acceptedInvitation();
        await ZoneAdmin.destroy({ where: { zoneId: zona.id, userId: owner.usuario.id } });

        // Act
        const res = await decide(admin.token, invitation.id, 'approve');

        // Assert
        expect(res.status).toBe(200);
        expect(await ZoneAdmin.count({ where: { zoneId: zona.id, userId: invitee.usuario.id } })).toBe(1);
    });

    test('a zone administrator cannot approve, not even the invitations of their own zone', async () => {
        // Arrange
        const { owner, invitation } = await acceptedInvitation();

        // Act
        const [approve, list] = await Promise.all([decide(owner.token, invitation.id, 'approve'), toReview(owner.token)]);

        // Assert
        expect([approve.status, approve.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect([list.status, list.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect((await invitation.reload()).status).toBe('Accepted');
    });

    test('two super admins who approve at the same moment add the account once', async () => {
        // Arrange
        const [first, second] = await Promise.all([createAdmin(), createAdmin()]);
        const { zona, invitee, invitation } = await acceptedInvitation();

        // Act
        const answers = await Promise.all([decide(first.token, invitation.id, 'approve'), decide(second.token, invitation.id, 'approve')]);

        // Assert
        expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
        expect(await ZoneAdmin.count({ where: { zoneId: zona.id, userId: invitee.usuario.id } })).toBe(1);
        expect((await logsOf(zona.id)).filter((log) => log.action === 'zone_admin_added')).toHaveLength(1);
    });

    test('approving and rejecting at the same moment: one wins, and the other finds it reviewed', async () => {
        // Arrange
        const [first, second] = await Promise.all([createAdmin(), createAdmin()]);
        const { zona, invitee, invitation } = await acceptedInvitation();

        // Act
        const answers = await Promise.all([decide(first.token, invitation.id, 'approve'), decide(second.token, invitation.id, 'reject')]);

        // Assert
        expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
        const won = answers.find((res) => res.status === 200).body.invitation.status;
        expect((await invitation.reload()).status).toBe(won);
        expect(await ZoneAdmin.count({ where: { zoneId: zona.id, userId: invitee.usuario.id } })).toBe(won === 'Approved' ? 1 : 0);
    });

    test('approving while the super admin makes the account an administrator never leaves an administrator in zone_admins', async () => {
        // Arrange
        const [first, second] = await Promise.all([createAdmin(), createAdmin()]);
        const { invitee, invitation } = await acceptedInvitation();

        // Act
        const [approved, changed] = await Promise.all([
            decide(first.token, invitation.id, 'approve'),
            request(app).patch(`/api/admin/users/${invitee.usuario.id}/role`).set(bearer(second.token)).send({ role: 'admin' }),
        ]);

        // Assert
        const role = await roleOf(invitee.usuario.id);
        const rows = await ZoneAdmin.count({ where: { userId: invitee.usuario.id } });
        if (role === 'admin') {
            expect([changed.status, approved.status, approved.body.code, rows]).toEqual([200, 409, 'ZONE_INVITATION_ACCOUNT_IS_ADMIN', 0]);
        } else {
            expect([approved.status, changed.status, role, rows]).toEqual([200, 400, 'zone_admin', 1]);
        }
    });
});

const adminsForZoneAdmin = (token, zoneId) => request(app).get(`/api/my-parking/zones/${zoneId}/admins`).set(bearer(token));
const adminsForAdmin = (token, zoneId) => request(app).get(`/api/admin/zones/${zoneId}/admins`).set(bearer(token));

describe('"Administradores" of a zone', () => {
    test('a zone administrator sees the administrators by short name, and only the accepted invitations, never an email or the Pending ones', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona], 'Laura Gómez');
        const coAdmin = await createZoneAdmin([zona], 'Carlos Rodríguez');
        const waiting = await createInvitee('Andrés Pérez');
        const invitation = await invited({ zona, by: owner, invitee: waiting });
        await answer(waiting.token, invitation.id, 'accept');
        await invitation.reload();
        await invited({ zona, by: owner, invitee: await createInvitee('Sofía Gómez') });
        const rows = await ZoneAdmin.findAll({ where: { zoneId: zona.id }, order: [['created_at', 'ASC'], ['user_id', 'ASC']] });

        // Act
        const res = await adminsForZoneAdmin(owner.token, zona.id);

        // Assert
        expect(res.status).toBe(200);
        const names = { [owner.usuario.id]: 'Laura G.', [coAdmin.usuario.id]: 'Carlos R.' };
        expect(res.body).toEqual({
            admins: rows.map((row) => ({ id: row.userId, name: names[row.userId], you: row.userId === owner.usuario.id, since: row.created_at.toISOString() })),
            awaitingApproval: [{ id: invitation.id, name: 'Andrés P.', acceptedAt: invitation.respondedAt.toISOString() }],
        });
        expect(JSON.stringify(res.body)).not.toMatch(/@/);
    });

    test('the super admin sees full names, emails and the open invitations, and not the expired, answered or other zones ones', async () => {
        // Arrange
        const [zona, other] = await Promise.all([createZone(3), createZone(3)]);
        const admin = await createAdmin();
        const owner = await createZoneAdmin([zona, other], 'Laura Gómez');
        const pendingInvitee = await createInvitee('Sofía Gómez');
        const pending = await invited({ zona, by: admin, invitee: pendingInvitee });
        const { invitation: waiting } = await (async () => {
            const invitee = await createInvitee('Andrés Pérez');
            const inv = await invited({ zona, by: owner, invitee });
            await answer(invitee.token, inv.id, 'accept');
            return { invitation: await inv.reload() };
        })();
        const expired = await invited({ zona, by: owner, invitee: await createInvitee() });
        await ageBy(expired, 8);
        const rejecter = await createInvitee();
        const rejected = await invited({ zona, by: owner, invitee: rejecter });
        await answer(rejecter.token, rejected.id, 'reject');
        await invited({ zona: other, by: owner, invitee: await createInvitee() });

        // Act
        const res = await adminsForAdmin(admin.token, zona.id);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.zone).toEqual({ id: zona.id, name: zona.name });
        const [row] = await ZoneAdmin.findAll({ where: { zoneId: zona.id } });
        expect(res.body.admins).toEqual([{ id: owner.usuario.id, fullName: 'Laura Gómez', email: owner.usuario.email, since: row.created_at.toISOString() }]);
        const waitingUser = await Usuario.findByPk(waiting.invitedUserId);
        expect([...res.body.invitations].sort((a, b) => a.status.localeCompare(b.status))).toEqual([
            {
                id: waiting.id,
                status: 'Accepted',
                requiresApproval: true,
                invitedUser: { id: waitingUser.id, fullName: 'Andrés Pérez', email: waitingUser.email },
                inviter: { id: owner.usuario.id, fullName: 'Laura Gómez' },
                createdAt: waiting.createdAt.toISOString(),
                expiresAt: waiting.expiresAt.toISOString(),
                respondedAt: waiting.respondedAt.toISOString(),
            },
            {
                id: pending.id,
                status: 'Pending',
                requiresApproval: false,
                invitedUser: { id: pendingInvitee.usuario.id, fullName: 'Sofía Gómez', email: pendingInvitee.usuario.email },
                inviter: { id: admin.usuario.id, fullName: admin.usuario.fullName },
                createdAt: pending.createdAt.toISOString(),
                expiresAt: pending.expiresAt.toISOString(),
                respondedAt: null,
            },
        ]);
        // Reading never saves Expired
        expect((await expired.reload()).status).toBe('Pending');
    });

    test('a zone without administrators lists none, a zone of someone else or one that does not exist answers 404', async () => {
        // Arrange
        const [empty, mine] = await Promise.all([createZone(3), createZone(3)]);
        const admin = await createAdmin();
        const owner = await createZoneAdmin([mine]);
        const missing = '00000000-0000-4000-8000-000000000000';

        // Act
        const [none, notMine, gone, adminGone] = await Promise.all([
            adminsForAdmin(admin.token, empty.id),
            adminsForZoneAdmin(owner.token, empty.id),
            adminsForZoneAdmin(owner.token, missing),
            adminsForAdmin(admin.token, missing),
        ]);

        // Assert
        expect(none.status).toBe(200);
        expect([none.body.admins, none.body.invitations]).toEqual([[], []]);
        for (const res of [notMine, gone, adminGone]) {
            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 'ZONE_NOT_FOUND', message: 'Zone not found' });
        }
    });

    test('each list is only for its role and session', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const owner = await createZoneAdmin([zona]);
        const user = await createInvitee();

        // Act
        const [userSession, asUser, adminOnPanel, zoneAdminOnAdmin] = await Promise.all([
            adminsForZoneAdmin(owner.userToken, zona.id),
            adminsForZoneAdmin(user.token, zona.id),
            adminsForZoneAdmin(admin.token, zona.id),
            adminsForAdmin(owner.token, zona.id),
        ]);

        // Assert
        expect([userSession.status, userSession.body.code]).toEqual([403, 'WRONG_SESSION']);
        for (const res of [asUser, adminOnPanel, zoneAdminOnAdmin]) {
            expect([res.status, res.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        }
    });
});

const removeAdmin = (token, zoneId, userId) => request(app).delete(`/api/admin/zones/${zoneId}/admins/${userId}`).set(bearer(token));

describe('Removing an administrator from one zone (AC-05)', () => {
    test('the super admin removes them from one zone: the other zones and the role stay, and the log says so', async () => {
        // Arrange
        const [zona, other] = await Promise.all([createZone(3), createZone(3)]);
        const admin = await createAdmin();
        const owner = await createZoneAdmin([zona, other]);

        // Act
        const res = await removeAdmin(admin.token, zona.id, owner.usuario.id);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: 'Zone administrator removed' });
        expect((await ZoneAdmin.findAll({ where: { userId: owner.usuario.id } })).map((row) => row.zoneId)).toEqual([other.id]);
        expect(await roleOf(owner.usuario.id)).toBe('zone_admin');
        expect(await logsOf(zona.id)).toEqual([{ adminId: admin.usuario.id, targetUserId: owner.usuario.id, action: 'zone_admin_removed' }]);
        const [line] = await AdminActionLog.findAll({ where: { targetZoneId: zona.id }, raw: true });
        expect(line.details).toBe(`Removed as zone administrator of zone "${zona.name}"`);
        // The zone is closed to them at once
        const panel = await summary(owner.token, zona.id);
        expect([panel.status, panel.body.code]).toEqual([404, 'ZONE_NOT_FOUND']);
    });

    test('with no zones left they stay a zone administrator, and their list of zones is empty', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const owner = await createZoneAdmin([zona]);

        // Act
        const res = await removeAdmin(admin.token, zona.id, owner.usuario.id);
        const zones = await request(app).get('/api/zones/all').set(bearer(owner.token));

        // Assert
        expect(res.status).toBe(200);
        expect(await roleOf(owner.usuario.id)).toBe('zone_admin');
        expect(zones.status).toBe(200);
        expect(zones.body.zones).toEqual([]);
    });

    test('an account that does not administer the zone, or a zone that does not exist, answers 404 and changes nothing', async () => {
        // Arrange
        const [zona, other] = await Promise.all([createZone(3), createZone(3)]);
        const admin = await createAdmin();
        const owner = await createZoneAdmin([other]);

        // Act
        const [notHere, noZone] = await Promise.all([
            removeAdmin(admin.token, zona.id, owner.usuario.id),
            removeAdmin(admin.token, '00000000-0000-4000-8000-000000000000', owner.usuario.id),
        ]);

        // Assert
        expect([notHere.status, notHere.body]).toEqual([404, { code: 'ZONE_ADMIN_NOT_FOUND', message: 'This account does not administer this zone' }]);
        expect([noZone.status, noZone.body]).toEqual([404, { code: 'ZONE_NOT_FOUND', message: 'Zone not found' }]);
        expect(await ZoneAdmin.count({ where: { userId: owner.usuario.id } })).toBe(1);
    });

    test('a zone administrator cannot remove anyone, not even from their own zone, and not with any session', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const coAdmin = await createZoneAdmin([zona]);

        // Act
        const [adminSession, userSession, panelRoute] = await Promise.all([
            removeAdmin(owner.token, zona.id, coAdmin.usuario.id),
            removeAdmin(owner.userToken, zona.id, coAdmin.usuario.id),
            request(app).delete(`/api/my-parking/zones/${zona.id}/admins/${coAdmin.usuario.id}`).set(bearer(owner.token)),
        ]);

        // Assert
        expect([adminSession.status, adminSession.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect([userSession.status, userSession.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
        expect(panelRoute.status).toBe(404);
        expect(await ZoneAdmin.count({ where: { zoneId: zona.id } })).toBe(2);
    });

    test('removing while the account accepts an invitation of the super admin to the same zone: both wait for each other and the end is consistent', async () => {
        // Arrange: the account was an administrator, was invited again after
        // being removed, and now accepts while it is removed once more
        const zona = await createZone(3);
        const admin = await createAdmin();
        const owner = await createZoneAdmin([]);
        const invitation = await invited({ zona, by: admin, invitee: owner });
        await ZoneAdmin.create({ zoneId: zona.id, userId: owner.usuario.id });

        // Act
        const [removed, accepted] = await Promise.all([
            removeAdmin(admin.token, zona.id, owner.usuario.id),
            answer(owner.userToken, invitation.id, 'accept'),
        ]);

        // Assert: removing first leaves the acceptance to add them again;
        // accepting first finds them there and adds nothing, then they are removed
        expect([removed.status, accepted.status]).toEqual([200, 200]);
        const rows = await ZoneAdmin.count({ where: { zoneId: zona.id, userId: owner.usuario.id } });
        const lines = (await logsOf(zona.id)).map((log) => log.action);
        expect(rows === 1 ? lines.includes('zone_admin_added') : !lines.includes('zone_admin_added')).toBe(true);
        expect(lines.filter((action) => action === 'zone_admin_removed')).toHaveLength(1);
    });

    test('removing and "Cambiar rol" at the same moment: they wait for each other, and the account ends with no zones', async () => {
        // Arrange
        const [zona, other] = await Promise.all([createZone(3), createZone(3)]);
        const [first, second] = await Promise.all([createAdmin(), createAdmin()]);
        const owner = await createZoneAdmin([zona, other]);

        // Act
        const [removed, changed] = await Promise.all([
            removeAdmin(first.token, zona.id, owner.usuario.id),
            request(app).patch(`/api/admin/users/${owner.usuario.id}/role`).set(bearer(second.token)).send({ role: 'user' }),
        ]);

        // Assert: if the role changed first, the row was already gone (404)
        expect(changed.status).toBe(200);
        expect([200, 404]).toContain(removed.status);
        expect(await ZoneAdmin.count({ where: { userId: owner.usuario.id } })).toBe(0);
        expect(await roleOf(owner.usuario.id)).toBe('user');
        expect((await logsOf(zona.id)).filter((log) => log.action === 'zone_admin_removed')).toHaveLength(1);
    });
});

describe('What the first mutation pass of #494 found untested', () => {
    test('approving an account that already administers the zone adds nothing and logs no second zone_admin_added', async () => {
        // Arrange: the account got the zone some other way meanwhile
        const admin = await createAdmin();
        const { zona, invitee, invitation } = await acceptedInvitation();
        await ZoneAdmin.create({ zoneId: zona.id, userId: invitee.usuario.id });

        // Act
        const res = await decide(admin.token, invitation.id, 'approve');

        // Assert
        expect(res.status).toBe(200);
        expect(await ZoneAdmin.count({ where: { zoneId: zona.id, userId: invitee.usuario.id } })).toBe(1);
        expect((await logsOf(zona.id)).filter((log) => log.action === 'zone_admin_added')).toEqual([]);
        expect((await invitation.reload()).status).toBe('Approved');
    });

    test('one rejected by a super admin cannot be approved after', async () => {
        // Arrange
        const admin = await createAdmin();
        const { invitee, invitation } = await acceptedInvitation();
        await decide(admin.token, invitation.id, 'reject');

        // Act
        const res = await decide(admin.token, invitation.id, 'approve');

        // Assert
        expect(res.status).toBe(409);
        expect(res.body).toEqual({ code: 'ZONE_INVITATION_ALREADY_REVIEWED', message: 'This invitation was already reviewed' });
        expect(await ZoneAdmin.count({ where: { userId: invitee.usuario.id } })).toBe(0);
    });

    test('an invitation of the super admin is never in "Solicitudes", also once accepted', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: admin, invitee });
        await answer(invitee.token, invitation.id, 'accept');

        // Act
        const [approve, all] = await Promise.all([decide(admin.token, invitation.id, 'approve'), toReview(admin.token, '?limit=100')]);

        // Assert
        expect([approve.status, approve.body.code]).toEqual([404, 'ZONE_INVITATION_NOT_FOUND']);
        expect(all.body.invitations.map((row) => row.id)).not.toContain(invitation.id);
    });

    test('"Todas" leaves out the Pending invitations and the ones the account rejected', async () => {
        // Arrange
        const admin = await createAdmin();
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const pending = await invited({ zona, by: owner, invitee: await createInvitee() });
        const rejecter = await createInvitee();
        const rejected = await invited({ zona, by: owner, invitee: rejecter });
        await answer(rejecter.token, rejected.id, 'reject');
        const { invitation: waiting } = await acceptedInvitation();

        // Act
        const all = await toReview(admin.token, '?limit=100');

        // Assert
        const ids = all.body.invitations.map((row) => row.id);
        expect(ids).toContain(waiting.id);
        expect(ids).not.toContain(pending.id);
        expect(ids).not.toContain(rejected.id);
    });

    test('two requests that lock the same two accounts lock them in the same order, so neither ends in a deadlock', async () => {
        // Arrange: each lock that is granted waits until the other request
        // got one too (or 2 seconds). In the order of the id, the second
        // request waits at MySQL for the first account and never gets a lock
        // while the first holds it; in any other order they would each hold
        // one account and wait for the other.
        const zona = await createZone(3);
        const admin = await createAdmin();
        const owner = await createZoneAdmin([]);
        const invitation = await invited({ zona, by: admin, invitee: owner });
        await ZoneAdmin.create({ zoneId: zona.id, userId: owner.usuario.id });
        const findByPk = Usuario.findByPk.bind(Usuario);
        let granted = 0;
        let bothHold;
        const both = new Promise((resolve) => { bothHold = resolve; setTimeout(resolve, 2000); });
        jest.spyOn(Usuario, 'findByPk').mockImplementation(async (...args) => {
            const row = await findByPk(...args);
            if (args[1]?.lock) {
                granted += 1;
                if (granted === 2) bothHold();
                await both;
            }
            return row;
        });

        // Act: removing locks the super admin and the account; accepting
        // locks the account and the super admin who invited
        const [removed, accepted] = await Promise.all([
            removeAdmin(admin.token, zona.id, owner.usuario.id),
            answer(owner.userToken, invitation.id, 'accept'),
        ]);

        // Assert
        expect([removed.status, accepted.status]).toEqual([200, 200]);
    });
});

describe('What the review with fresh eyes of #494 found untested', () => {
    test('"Mis invitaciones" comes newest first', async () => {
        // Arrange: three invitations, each one day older than the next
        const zones = await Promise.all([createZone(3), createZone(3), createZone(3)]);
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const rows = [];
        for (const [i, zona] of zones.entries()) {
            const invitation = await invited({ zona, by: admin, invitee });
            await ageBy(invitation, 3 - i);
            rows.push(invitation);
        }

        // Act
        const res = await request(app).get('/api/zone-invitations').set(bearer(invitee.token));

        // Assert
        expect(res.body.invitations.map((row) => row.id)).toEqual([rows[2].id, rows[1].id, rows[0].id]);
    });

    test('at the very second of its date it has expired', async () => {
        // Arrange: the clock of the API stops half a second after the date
        const zona = await createZone(3);
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: admin, invitee });
        const second = Math.floor(Date.now() / 1000) * 1000 + 60000;
        await invitation.update({ createdAt: new Date(second - 7 * DAY_MS), expiresAt: new Date(second) });
        jest.spyOn(Date, 'now').mockReturnValue(second + 500);

        // Act
        const res = await answer(invitee.token, invitation.id, 'accept');

        // Assert
        expect([res.status, res.body.code]).toEqual([409, 'ZONE_INVITATION_EXPIRED']);
    });

    test('rejecting one past its date also saves it as Expired', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: owner, invitee });
        await ageBy(invitation, 8);

        // Act
        const res = await answer(invitee.token, invitation.id, 'reject');

        // Assert
        expect([res.status, res.body.code]).toEqual([409, 'ZONE_INVITATION_EXPIRED']);
        await invitation.reload();
        expect([invitation.status, invitation.respondedAt]).toEqual(['Expired', null]);
        expect((await logsOf(zona.id)).map((log) => log.action)).toEqual(['zone_admin_invited']);
    });

    test('six expired invitations of one zone replaced at the same moment, held until all reach their insert, give six new ones', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const invitees = await Promise.all(Array.from({ length: 6 }, () => createInvitee()));
        for (const invitee of invitees) {
            await ageBy(await invited({ zona, by: owner, invitee }), 8);
        }
        const hold = holdCreatesUntil(ZoneAdminInvitation, 6);

        // Act
        const answers = await Promise.all(invitees.map((invitee) => inviteAsZoneAdmin(owner.token, zona.id, invitee.usuario.email)));
        await waitForInvitations();

        // Assert
        expect(answers.map((res) => res.status)).toEqual(Array(6).fill(202));
        expect(hold.waiting()).toBe(6);
        const rows = await invitationsOf({ zoneId: zona.id });
        expect(rows.filter((row) => row.status === 'Pending')).toHaveLength(6);
        expect(rows.filter((row) => row.status === 'Expired')).toHaveLength(6);
    });

    test('accepting the invitation of a zone administrator does not lock that administrator', async () => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: owner, invitee });
        const findByPk = Usuario.findByPk.bind(Usuario);
        const locked = [];
        jest.spyOn(Usuario, 'findByPk').mockImplementation(async (...args) => {
            if (args[1]?.lock) locked.push(args[0]);
            return findByPk(...args);
        });

        // Act
        const res = await answer(invitee.token, invitation.id, 'accept');

        // Assert
        expect(res.status).toBe(200);
        expect(locked).toEqual([invitee.usuario.id]);
    });
});

describe('An account changed while the request waited at the lock (#348)', () => {
    const CHANGES = [
        ['loses the role', async (fila, t) => fila.update({ roleId: await roleId('user') }, { transaction: t }), 'FORBIDDEN_ROLE'],
        ['is deactivated', (fila, t) => fila.update({ isActive: false }, { transaction: t }), 'ACCOUNT_DEACTIVATED'],
    ];

    // Another change holds the row of the account: the request is sent,
    // waits at the lock and goes on once that change is saved
    async function whileHeld(cuenta, send, change) {
        const t = await sequelize.transaction();
        const fila = await Usuario.findByPk(cuenta.usuario.id, { transaction: t, lock: t.LOCK.UPDATE });
        // then() sends it now (supertest only sends a request when it is awaited)
        const pending = send().then((res) => res);
        await new Promise((resolve) => setTimeout(resolve, 300));
        await change(fila, t);
        await t.commit();
        return pending;
    }

    test.each(CHANGES)('a super admin who %s while removing an administrator gets 403, and the administrator stays', async (_, change, code) => {
        // Arrange
        const zona = await createZone(3);
        const owner = await createZoneAdmin([zona]);
        const admin = await createAdmin();

        // Act
        const res = await whileHeld(admin, () => removeAdmin(admin.token, zona.id, owner.usuario.id), change);

        // Assert
        expect([res.status, res.body.code]).toEqual([403, code]);
        expect(await ZoneAdmin.count({ where: { zoneId: zona.id, userId: owner.usuario.id } })).toBe(1);
    });

    test.each([
        ...CHANGES.map(([what, change, code]) => [what, 'approve', change, code]),
        ...CHANGES.map(([what, change, code]) => [what, 'reject', change, code]),
    ])('a super admin who %s while the %s waits gets 403, and the invitation stays Accepted', async (_, decision, change, code) => {
        // Arrange
        const { zona, invitee, invitation } = await acceptedInvitation();
        const admin = await createAdmin();

        // Act
        const res = await whileHeld(admin, () => decide(admin.token, invitation.id, decision), change);

        // Assert
        expect([res.status, res.body.code]).toEqual([403, code]);
        expect((await invitation.reload()).status).toBe('Accepted');
        expect(await ZoneAdmin.count({ where: { zoneId: zona.id, userId: invitee.usuario.id } })).toBe(0);
    });

    test.each(CHANGES)('a super admin who %s while the invitation waits saves nothing and sends no email', async (_, change) => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const invitee = await createInvitee();

        // Act: the answer goes out at once, and the invitation waits at the lock
        const res = await whileHeld(admin, () => inviteAsAdmin(admin.token, zona.id, invitee.usuario.email), change);
        await waitForInvitations();

        // Assert
        expect([res.status, res.body]).toEqual([202, SAME_ANSWER]);
        expect(await invitationsOf({ invitedUserId: invitee.usuario.id })).toEqual([]);
        expect(sent).not.toHaveBeenCalled();
    });

    test('an invited account deactivated while its answer waits gets 403 ACCOUNT_DEACTIVATED, and the invitation stays Pending', async () => {
        // Arrange
        const zona = await createZone(3);
        const admin = await createAdmin();
        const invitee = await createInvitee();
        const invitation = await invited({ zona, by: admin, invitee });
        const [, deactivate] = CHANGES[1];

        // Act
        const res = await whileHeld(invitee, () => answer(invitee.token, invitation.id, 'accept'), deactivate);

        // Assert
        expect([res.status, res.body.code]).toEqual([403, 'ACCOUNT_DEACTIVATED']);
        expect((await invitation.reload()).status).toBe('Pending');
        expect(await ZoneAdmin.count({ where: { userId: invitee.usuario.id } })).toBe(0);
    });
});
