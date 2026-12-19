const { ZoneAdminInvitation, ZoneAdmin, Usuario, Rol, Zona, AdminActionLog, sequelize } = require('../models');
const ErrorCodes = require('../constants/errorCodes');
const { managesZone } = require('../services/zoneAdmins');
const { shortName } = require('../utils/shortName');
const mailer = require('../utils/mailer');

// HU-38 (#494): the invitations to administer a zone. A zone administrator
// (administrator session, their zones) or the super admin invites a
// registered account by its email. The account accepts or rejects it in a
// user session within 7 days. The invitation of a zone administrator then
// waits for the super admin ("Unirse a {zona}" in "Solicitudes"); the one of
// the super admin needs only the acceptance.

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const OPEN = ['Pending', 'Accepted'];
const ZONE_NOT_FOUND = { code: ErrorCodes.ZONE_NOT_FOUND, message: 'Zone not found' };

// AC-01: the same answer whether the email has an account or not, and whether
// that account can be invited or not
const NOT_FOUND = { code: ErrorCodes.ZONE_INVITATION_NOT_FOUND, message: 'Invitation not found' };
const EXPIRED = { code: ErrorCodes.ZONE_INVITATION_EXPIRED, message: 'This invitation has expired' };

const SAME_ANSWER = { message: 'If the email belongs to an account that can administer this zone, it gets an invitation' };

// A Pending invitation past its date counts as Expired. The row says so only
// after someone tries to answer it (or to invite that account again), never
// when it is read.
const isExpired = (invitation, now) => invitation.status === 'Pending' && invitation.expiresAt <= now;

// The dates of the table have no fraction of a second, and expires_at must be
// exactly created_at + 7 days (CHECK), so the moment is cut to the second
const thisSecond = () => new Date(Math.floor(Date.now() / 1000) * 1000);

const frontendUrl = () => process.env.FRONTEND_URL || 'http://localhost:5173';
const firstName = (fullName) => (fullName || '').trim().split(/\s+/)[0];

// The day an invitation expires, as the invited person reads it (Colombia)
const DAY_IN_COLOMBIA = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' });

// Every write of these routes points to accounts (zone_admins, the change
// log, the invitation), so those accounts are locked first, in the order of
// their id, like "Cambiar rol" and the answers of the requests do (#348,
// #483): two of them wait for each other instead of locking each other.
// The first read of each transaction is this lock, so the plain reads after
// it see what the other requests saved (#371).
async function lockAccounts(ids, transaction) {
    const accounts = {};
    for (const id of [...new Set(ids.filter(Boolean))].sort()) {
        accounts[id] = await Usuario.findByPk(id, {
            attributes: ['id', 'isActive', 'roleId', 'email', 'fullName'],
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
    }
    return accounts;
}

// #348: another super admin may have deactivated the account that acts or
// changed its role while this request waited at the lock
const DEACTIVATED = { code: ErrorCodes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' };
const FORBIDDEN = { code: ErrorCodes.FORBIDDEN_ROLE, message: 'You do not have permission for this action' };

async function roleIds(transaction) {
    const roles = await Rol.findAll({ attributes: ['id', 'name'], transaction });
    return Object.fromEntries(roles.map((rol) => [rol.name, rol.id]));
}

// The invitations that are still being written after their answer went out
// (AC-01). Tests wait for them with waitForInvitations().
const inProgress = new Set();

function track(promise) {
    inProgress.add(promise);
    promise.finally(() => inProgress.delete(promise)).catch(() => {});
    return promise;
}

async function waitForInvitations() {
    await Promise.allSettled([...inProgress]);
}

// Saves the invitation and returns what its email needs, or null when that
// account cannot be invited now: then nothing is saved and nothing is sent.
async function saveInvitation({ actorId, actorRoleId, zoneId, invitedId, requiresApproval }) {
    return sequelize.transaction(async (transaction) => {
        const accounts = await lockAccounts([actorId, invitedId], transaction);
        const actor = accounts[actorId];
        const invited = accounts[invitedId];
        if (!actor || !actor.isActive || actor.roleId !== actorRoleId) return null;
        // A zone administrator who left the zone while this waited
        if (requiresApproval && !(await managesZone(actorId, zoneId, { transaction }))) return null;
        if (!invited || !invited.isActive || invited.id === actorId) return null;
        // Only a user or a zone administrator can be in zone_admins (HU-32)
        if (invited.roleId === (await roleIds(transaction)).admin) return null;
        if (await managesZone(invitedId, zoneId, { transaction })) return null;

        const now = thisSecond();
        // #502, #546: the account is locked, so a plain read finds the open
        // invitation and it is changed by its id
        const open = await ZoneAdminInvitation.findOne({
            where: { zoneId, invitedUserId: invitedId, status: OPEN },
            attributes: ['id', 'status', 'expiresAt'],
            transaction,
        });
        // One open invitation for each zone and account: the email is not
        // sent again. One past its date gives way to the new one.
        if (open && !isExpired(open, now)) return null;
        if (open) {
            await ZoneAdminInvitation.update({ status: 'Expired' }, { where: { id: open.id }, transaction });
        }

        const zone = await Zona.findByPk(zoneId, { attributes: ['id', 'name'], transaction });
        const invitation = await ZoneAdminInvitation.create({
            zoneId,
            invitedUserId: invitedId,
            invitedBy: actorId,
            requiresApproval,
            createdAt: now,
            expiresAt: new Date(now.getTime() + SEVEN_DAYS_MS),
        }, { transaction });
        await AdminActionLog.create({
            adminId: actorId,
            targetUserId: invitedId,
            targetZoneId: zoneId,
            action: 'zone_admin_invited',
            details: `Invited to administer zone "${zone.name}"`,
        }, { transaction });
        return { invited, zone, invitation, inviterName: requiresApproval ? shortName(actor.fullName) : null };
    });
}

// POST /api/my-parking/zones/:id/invitations (a zone administrator, for their
// zones) and POST /api/admin/zones/:id/invitations (the super admin) — AC-01
// and AC-02. The answer goes out before the invitation is saved, so it takes
// the same time whether the account exists or not; what fails after it only
// goes to the server log.
async function invite(req, res, next) {
    try {
        const zoneId = req.params.id;
        const asZoneAdmin = req.usuario.rol === 'zone_admin';
        // HU-32 AC-08: a zone of someone else answers as if it did not exist
        const visible = asZoneAdmin ? await managesZone(req.usuario.id, zoneId) : true;
        const zone = visible ? await Zona.findByPk(zoneId, { attributes: ['id'] }) : null;
        if (!zone) return res.status(404).json(ZONE_NOT_FOUND);

        const email = req.body.email;
        const actor = await Usuario.findByPk(req.usuario.id, { attributes: ['email'] });
        // The account of the session, which the person knows: telling them
        // reveals nothing
        if (actor && actor.email.trim().toLowerCase() === email.toLowerCase()) {
            return res.status(400).json({ code: ErrorCodes.ZONE_INVITATION_SELF, message: 'You cannot invite yourself' });
        }
        const invited = await Usuario.findOne({ where: { email }, attributes: ['id'] });

        res.status(202).json(SAME_ANSWER);
        if (!invited) return undefined;

        track(saveInvitation({
            actorId: req.usuario.id,
            actorRoleId: req.usuario.roleId,
            zoneId,
            invitedId: invited.id,
            requiresApproval: asZoneAdmin,
        }).then((saved) => saved && mailer.enviarInvitacionZona(
            saved.invited.email,
            firstName(saved.invited.fullName),
            saved.zone.name,
            saved.inviterName,
            DAY_IN_COLOMBIA.format(saved.invitation.expiresAt),
            `${frontendUrl()}/zone-invitations`,
        ))).catch((error) => console.error('Could not save or send a zone invitation:', error.message));
        return undefined;
    } catch (error) {
        return next(error);
    }
}

// AC-04: the account becomes an administrator of the zone, and a zone
// administrator if it was a user. Its vehicles, reservations and sessions
// stay. Nothing is added when it already administers the zone.
async function addAdministrator({ account, zone, addedBy, actorId, roles, transaction }) {
    const already = await ZoneAdmin.findOne({ where: { zoneId: zone.id, userId: account.id }, attributes: ['id'], transaction });
    if (already) return;
    await ZoneAdmin.create({ zoneId: zone.id, userId: account.id, addedBy }, { transaction });
    if (account.roleId === roles.user) {
        await account.update({ roleId: roles.zone_admin }, { transaction });
    }
    await AdminActionLog.create({
        adminId: actorId,
        targetUserId: account.id,
        targetZoneId: zone.id,
        action: 'zone_admin_added',
        details: `Added as zone administrator by invitation: zone "${zone.name}"`,
    }, { transaction });
}

// GET /api/zone-invitations — "Mis invitaciones": the invitations of the
// account that it can still answer (Pending, before their date) and the ones
// it accepted that wait for the super admin. Who invited goes as the short
// name of the zone administrator, or null when the super admin invited.
async function listMine(req, res, next) {
    try {
        const now = new Date();
        const rows = await ZoneAdminInvitation.findAll({
            where: { invitedUserId: req.usuario.id, status: OPEN },
            include: [
                { model: Zona, as: 'zone', attributes: ['id', 'name', 'address'] },
                { model: Usuario, as: 'inviter', attributes: ['fullName'] },
            ],
            order: [['created_at', 'DESC'], ['id', 'ASC']],
        });
        const invitations = rows.filter((row) => !isExpired(row, now)).map((row) => ({
            id: row.id,
            status: row.status,
            requiresApproval: row.requiresApproval,
            zone: { id: row.zone.id, name: row.zone.name, address: row.zone.address },
            inviterName: row.requiresApproval ? shortName(row.inviter?.fullName) : null,
            createdAt: row.createdAt,
            expiresAt: row.expiresAt,
            respondedAt: row.respondedAt,
        }));
        return res.status(200).json({ invitations });
    } catch (error) {
        return next(error);
    }
}

// POST /api/zone-invitations/:id/accept and /reject — AC-02 to AC-04, with a
// user session. Only the invited account sees its invitation: any other
// answers as if it did not exist. An invitation past its date is saved as
// Expired here, in the transaction of the answer, and cannot be accepted.
function answer(accept) {
    return async (req, res, next) => {
        const userId = req.usuario.id;
        try {
            // Out of the transaction, to know whose accounts to lock (they
            // never change)
            const known = await ZoneAdminInvitation.findByPk(req.params.id, { attributes: ['id', 'invitedUserId', 'invitedBy'] });
            if (!known || known.invitedUserId !== userId) return res.status(404).json(NOT_FOUND);

            const reply = await sequelize.transaction(async (transaction) => {
                // Accepting an invitation of the super admin adds the account
                // with that super admin in added_by, so both are locked
                const accounts = await lockAccounts([userId, accept ? known.invitedBy : null], transaction);
                const roles = await roleIds(transaction);
                // #348, but with the roles of this route: accepting an
                // invitation of the super admin makes a user a zone
                // administrator, and an answer that waited at the lock must
                // then find the invitation answered (409), not a 403 that
                // would end the session
                const me = accounts[userId];
                if (!me || !me.isActive) return { status: 403, body: DEACTIVATED };
                if (![roles.user, roles.zone_admin].includes(me.roleId)) return { status: 403, body: FORBIDDEN };

                const invitation = await ZoneAdminInvitation.findByPk(known.id, { transaction, lock: transaction.LOCK.UPDATE });
                if (!invitation) return { status: 404, body: NOT_FOUND };
                const now = thisSecond();
                if (isExpired(invitation, now)) {
                    await invitation.update({ status: 'Expired' }, { transaction });
                    return { status: 409, body: EXPIRED };
                }
                if (invitation.status === 'Expired') return { status: 409, body: EXPIRED };
                if (invitation.status !== 'Pending') {
                    return { status: 409, body: { code: ErrorCodes.ZONE_INVITATION_ALREADY_ANSWERED, message: 'This invitation was already answered' } };
                }

                const zone = await Zona.findByPk(invitation.zoneId, { attributes: ['id', 'name'], transaction });
                const log = (action, details) => AdminActionLog.create({
                    adminId: userId, targetUserId: userId, targetZoneId: zone.id, action, details,
                }, { transaction });

                if (!accept) {
                    await invitation.update({ status: 'Rejected', respondedAt: now }, { transaction });
                    await log('zone_admin_invitation_rejected', `Invitation to administer zone "${zone.name}" rejected`);
                    return { status: 200, body: { message: 'Invitation rejected', invitation: { id: invitation.id, status: invitation.status } } };
                }
                // AC-03: the invitation of a zone administrator now waits for
                // the super admin; the one of the super admin is enough
                await invitation.update({ status: invitation.requiresApproval ? 'Accepted' : 'Approved', respondedAt: now }, { transaction });
                await log('zone_admin_invitation_accepted', `Invitation to administer zone "${zone.name}" accepted`);
                if (!invitation.requiresApproval) {
                    await addAdministrator({
                        account: accounts[userId],
                        zone,
                        addedBy: invitation.invitedBy,
                        actorId: invitation.invitedBy ?? userId,
                        roles,
                        transaction,
                    });
                }
                return { status: 200, body: { message: 'Invitation accepted', invitation: { id: invitation.id, status: invitation.status } } };
            });
            return res.status(reply.status).json(reply.body);
        } catch (error) {
            return next(error);
        }
    };
}

module.exports = {
    invite,
    listMine,
    accept: answer(true),
    reject: answer(false),
    // Exported only for the tests: the work that runs after the answer
    waitForInvitations,
};
