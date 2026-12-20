// #498 (Ley 1581 de 2012, art. 8 and 15): deletes the data of one account
// when the person asks for it, as the terms 2.0 promise (/terminos, "Cuánto
// tiempo guardamos tus datos"): the account is deactivated and its data
// deleted, also its parking requests, reviews, PQRS and the invitations it
// received (in the ones it sent, invited_by becomes NULL), except
// the reservations and payments that the zones need for their history, which
// lose the name, the email, the phone and the document, and the proof of the
// versions of the terms it accepted (terms_acceptances).
//
// The row of the account stays, without anything that identifies the person,
// because reservations, the change log and terms_acceptances point to it.
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { QueryTypes } = require('sequelize');
const { sequelize, Usuario, Rol } = require('../models');
const { hasOpenReservationsOrBalance } = require('./accountOpenItems');

const DELETED_NAME = 'Cuenta eliminada';
// A plate stays required for every type but the bicycle (CHECK
// vehicles_plate_unless_bicycle), so a vehicle that a reservation keeps gets
// this one instead of its own
const DELETED_PLATE = 'ELIMINADA';

// The email of a deleted account: unique like every email, and at a reserved
// domain (RFC 2606) that can never receive a message or confirm a sign-up
const deletedEmail = (id) => `eliminada-${id}@parkea.invalid`;

// Why an account is refused; nothing changes then
class AccountDeletionRefused extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}

const ids = (rows) => rows.map((row) => row.id);

// #502: the rows of the account are found with a plain read and changed by
// their id. A DELETE or UPDATE through the user_id index would lock gaps of
// that index, where a neighbor account may be inserting at the same moment.
async function select(sql, replacements, transaction) {
    return sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction });
}

async function run(sql, replacements, transaction) {
    if (replacements.ids && replacements.ids.length === 0) return 0;
    const [result] = await sequelize.query(sql, { replacements, transaction });
    return result.affectedRows;
}

// Deletes the data of the account with this email or id. With `apply` false
// it does everything in a transaction that is rolled back, so it only says
// what would change. Returns the counts of what changed, or { alreadyDeleted }
// for an account whose data was already deleted.
async function deleteAccountData({ email, id }, { apply = false, now = new Date() } = {}) {
    const transaction = await sequelize.transaction();
    try {
        // The first read of the transaction is the lock of the account, so
        // the plain reads after it see what other requests saved (#371), and
        // the account is read again after it (#348)
        const where = id ? { id } : { email: String(email).trim().toLowerCase() };
        const usuario = await Usuario.findOne({
            where,
            attributes: ['id', 'email', 'isActive', 'roleId'],
            lock: transaction.LOCK.UPDATE,
            transaction,
        });
        if (!usuario) throw new AccountDeletionRefused('ACCOUNT_NOT_FOUND', 'There is no account with that email or id');
        if (usuario.email === deletedEmail(usuario.id) && !usuario.isActive) {
            await transaction.rollback();
            return { id: usuario.id, alreadyDeleted: true };
        }

        const rol = await Rol.findByPk(usuario.roleId, { attributes: ['name'], transaction });
        if (rol.name !== 'user') {
            // An administrator or a zone administrator first goes back to
            // user ("Cambiar rol"), so its zones and its role are handled by
            // the screens that already do it
            throw new AccountDeletionRefused('ACCOUNT_NOT_USER', `The account has the role "${rol.name}": change it to "user" first`);
        }
        const [{ total: zones }] = await select(
            'SELECT COUNT(*) AS total FROM zone_admins WHERE user_id = :userId', { userId: usuario.id }, transaction,
        );
        if (zones > 0) throw new AccountDeletionRefused('ACCOUNT_NOT_USER', 'The account still administers a zone');
        if (await hasOpenReservationsOrBalance(usuario.id, { transaction, now })) {
            throw new AccountDeletionRefused(
                'USER_HAS_OPEN_RESERVATIONS',
                'The account has a reservation that holds a spot or a balance to pay: it must finish it first',
            );
        }

        const userId = usuario.id;
        const counts = {};

        // What has no history to keep is deleted
        const tokens = await select('SELECT id FROM email_verification_tokens WHERE user_id = :userId', { userId }, transaction);
        counts.emailVerificationTokens = await run('DELETE FROM email_verification_tokens WHERE id IN (:ids)', { ids: ids(tokens) }, transaction);
        const resets = await select('SELECT id FROM password_reset_tokens WHERE user_id = :userId', { userId }, transaction);
        counts.passwordResetTokens = await run('DELETE FROM password_reset_tokens WHERE id IN (:ids)', { ids: ids(resets) }, transaction);
        const pqrs = await select('SELECT id FROM pqrs WHERE user_id = :userId', { userId }, transaction);
        counts.pqrs = await run('DELETE FROM pqrs WHERE id IN (:ids)', { ids: ids(pqrs) }, transaction);
        const reviews = await select('SELECT id FROM zone_reviews WHERE user_id = :userId', { userId }, transaction);
        counts.zoneReviews = await run('DELETE FROM zone_reviews WHERE id IN (:ids)', { ids: ids(reviews) }, transaction);
        // Their photos, schedules and vehicle types go with them (CASCADE).
        // An approved request already made its zone, which stays.
        const requests = await select('SELECT id FROM zone_requests WHERE user_id = :userId', { userId }, transaction);
        counts.zoneRequests = await run('DELETE FROM zone_requests WHERE id IN (:ids)', { ids: ids(requests) }, transaction);
        // The invitations it received. The ones it sent are of other people
        // and stay, without who sent them (invited_by, like when an account
        // is deleted: SET NULL)
        const invitations = await select('SELECT id FROM zone_admin_invitations WHERE invited_user_id = :userId', { userId }, transaction);
        counts.zoneAdminInvitations = await run('DELETE FROM zone_admin_invitations WHERE id IN (:ids)', { ids: ids(invitations) }, transaction);
        const sent = await select('SELECT id FROM zone_admin_invitations WHERE invited_by = :userId', { userId }, transaction);
        counts.zoneAdminInvitationsSent = await run('UPDATE zone_admin_invitations SET invited_by = NULL WHERE id IN (:ids)', { ids: ids(sent) }, transaction);

        // A rejected request is deleted, but the change log keeps its line,
        // whose details have the name the person gave it: the line keeps only
        // what happened
        const rejected = await select(
            "SELECT id FROM admin_action_logs WHERE target_user_id = :userId AND action = 'request_rejected'", { userId }, transaction,
        );
        counts.rejectedRequestLines = await run(
            "UPDATE admin_action_logs SET details = 'Request rejected' WHERE id IN (:ids)", { ids: ids(rejected) }, transaction,
        );

        // A vehicle that a reservation keeps loses its plate, its serial and
        // its description and is removed from the account; the others are
        // deleted
        const vehicles = await select(
            `SELECT v.id, EXISTS (SELECT 1 FROM reservations r WHERE r.vehicle_id = v.id) AS kept
             FROM vehicles v WHERE v.user_id = :userId`,
            { userId }, transaction,
        );
        const kept = ids(vehicles.filter((v) => Number(v.kept) === 1));
        const unused = ids(vehicles.filter((v) => Number(v.kept) !== 1));
        counts.vehiclesDeleted = await run('DELETE FROM vehicles WHERE id IN (:ids)', { ids: unused }, transaction);
        counts.vehiclesAnonymized = await run(
            `UPDATE vehicles SET plate = IF(vehicle_type = 'bicycle', NULL, :plate), frame_serial = NULL,
                visual_description = NULL, is_default = FALSE, deleted_at = COALESCE(deleted_at, :now)
             WHERE id IN (:ids)`,
            { ids: kept, plate: DELETED_PLATE, now }, transaction,
        );

        // The payments keep their amounts for the history and the dashboard,
        // without the last digits of the card
        const payments = await select(
            `SELECT p.id FROM payments p JOIN reservations r ON r.id = p.reservation_id
             WHERE r.user_id = :userId AND p.card_last_four IS NOT NULL`,
            { userId }, transaction,
        );
        counts.paymentsAnonymized = await run('UPDATE payments SET card_last_four = NULL WHERE id IN (:ids)', { ids: ids(payments) }, transaction);

        // The account: deactivated, without its name, email, phone, document
        // and password. Its terms (version, dates and the declaration of the
        // legal representative) stay as proof of the authorization (art. 17
        // of the Ley 1581), and so does its row in terms_acceptances.
        const password = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
        counts.account = await run(
            `UPDATE users SET full_name = :name, email = :email, password = :password, phone = NULL,
                document_number = NULL, is_active = FALSE, password_version = password_version + 1
             WHERE id = :userId`,
            { userId, name: DELETED_NAME, email: deletedEmail(userId), password }, transaction,
        );

        if (apply) await transaction.commit();
        else await transaction.rollback();
        return { id: userId, applied: apply, counts };
    } catch (error) {
        if (!transaction.finished) await transaction.rollback();
        throw error;
    }
}

module.exports = { deleteAccountData, AccountDeletionRefused, deletedEmail, DELETED_NAME, DELETED_PLATE };
