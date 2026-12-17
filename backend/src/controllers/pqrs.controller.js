const { Pqrs, Zona, Usuario, sequelize } = require('../models');
const codes = require('../constants/errorCodes');
const mailer = require('../utils/mailer');

const order = [['createdAt', 'DESC'], ['id', 'DESC']];
const zone = { model: Zona, as: 'zone', attributes: ['id', 'name'] };
const missing = { code: codes.PQRS_NOT_FOUND, message: 'PQRS not found' };
const closed = { code: codes.PQRS_ALREADY_ANSWERED, message: 'PQRS already answered' };

const primerNombre = (fullName) => (fullName || '').trim().split(/\s+/)[0];
const frontendUrl = () => (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');

// Authentication happens before the transaction. Lock and recheck the actor
// before writing a request or deciding on one.
async function checkAccount(actor, transaction) {
    const account = await Usuario.findByPk(actor.id, {
        attributes: ['isActive', 'roleId'], transaction, lock: transaction.LOCK.UPDATE,
    });
    if (!account?.isActive) {
        return { status: 403, body: { code: codes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' } };
    }
    if (account.roleId !== actor.roleId) {
        return { status: 403, body: { code: codes.FORBIDDEN_ROLE, message: 'You do not have permission for this action' } };
    }
    return null;
}

async function create(req, res) {
    const { type, subject, message, zoneId = null } = req.body;
    const result = await sequelize.transaction(async (transaction) => {
        const denied = await checkAccount(req.usuario, transaction);
        if (denied) return denied;

        if (zoneId && !await Zona.findByPk(zoneId, { attributes: ['id'], transaction })) {
            return { status: 404, body: { code: codes.ZONE_NOT_FOUND, message: 'Zone not found' } };
        }
        const pqrs = await Pqrs.create({ userId: req.usuario.id, type, subject, message, zoneId }, { transaction });
        return { status: 201, body: { pqrs } };
    });
    return res.status(result.status).json(result.body);
}

async function mine(req, res) {
    const pqrs = await Pqrs.findAll({
        where: { userId: req.usuario.id }, attributes: { exclude: ['answeredBy'] }, include: [zone], order,
    });
    return res.json({ pqrs });
}

async function inbox(req, res) {
    const where = req.query.status ? { status: req.query.status } : {};
    const pqrs = await Pqrs.findAll({
        where, order, include: [{ model: Usuario, as: 'user', attributes: ['fullName', 'email'] }, zone],
    });
    return res.json({ pqrs });
}

// Serialize decisions for the same request. A failed mail submission rolls
// the answer back so the administrator can retry it.
async function decide(req, res, answer) {
    const result = await sequelize.transaction(async (transaction) => {
        const denied = await checkAccount(req.usuario, transaction);
        if (denied) return denied;

        const pqrs = await Pqrs.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!pqrs) return { status: 404, body: missing };
        if (pqrs.status === 'Answered') return { status: 409, body: closed };

        if (answer === undefined) {
            await pqrs.update({ status: 'InReview' }, { transaction });
        } else {
            const user = await Usuario.findByPk(pqrs.userId, { attributes: ['fullName', 'email'], transaction });
            await pqrs.update({ status: 'Answered', answer, answeredBy: req.usuario.id, answeredAt: new Date() }, { transaction });
            await mailer.enviarRespuestaPqrs(user.email, primerNombre(user.fullName), pqrs.subject, answer, `${frontendUrl()}/pqrs`);
        }
        return { status: 200, body: { pqrs } };
    });
    return res.status(result.status).json(result.body);
}

module.exports = {
    create, mine, inbox,
    review: (req, res) => decide(req, res),
    answer: (req, res) => decide(req, res, req.body.answer),
};
