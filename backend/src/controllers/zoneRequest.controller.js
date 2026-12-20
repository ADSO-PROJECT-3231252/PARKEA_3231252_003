const { ZoneRequest, ZoneRequestVehicleType, ZoneRequestSchedule, ZoneRequestPhoto, ZonePhoto, Usuario, Rol, Zona, ZoneAdmin, AdminActionLog, sequelize } = require('../models');
const ErrorCodes = require('../constants/errorCodes');
const { validarZona, validarHorario, esNombreRepetido } = require('./zona.controller');
const { vehicleTypesOf } = require('../utils/zoneVehicleTypes');
const { contactPhoneOf } = require('../utils/contactPhone');
const { normalizeNit } = require('../utils/nitRules');
const { hasOffensiveWord } = require('../utils/offensiveWords');
const { crearZonaCompleta, filasHorario } = require('../services/zoneCreation');
const { safeRollback } = require('../utils/transaction');
const { photoOf } = require('../utils/photoUpload');
const { visibleLength } = require('../utils/visibleText');
const mailer = require('../utils/mailer');

// HU-33: the requests to register a parking lot as a zone. A user (or a zone
// administrator who wants one more zone) sends one with a user session, and
// the super admin approves or rejects it.

const STATUSES = ['Pending', 'Approved', 'Rejected'];
const DESCRIPTION_MAX = 500;
const REASON_MIN = 20;
const REASON_MAX = 500;

// Every request is sent with its vehicle types and its opening hours. HU-35:
// and whether it carries a photo, read without the photo
const CON_DETALLE = [
    { model: ZoneRequestVehicleType, as: 'vehicleTypes' },
    { model: ZoneRequestSchedule, as: 'schedules' },
    { model: ZoneRequestPhoto, as: 'photo', attributes: ['requestId'] },
];

const NOMBRE_REPETIDO = { code: ErrorCodes.ZONE_NAME_TAKEN, message: 'A zone with this name already exists' };
const PENDIENTE = { code: ErrorCodes.ZONE_REQUEST_PENDING, message: 'This account already has a Pending request' };
const NO_ENCONTRADA = { code: ErrorCodes.ZONE_REQUEST_NOT_FOUND, message: 'Request not found' };
const YA_REVISADA = { code: ErrorCodes.ZONE_REQUEST_ALREADY_REVIEWED, message: 'This request was already approved or rejected' };

const vacio = (value) => value == null || (typeof value === 'string' && value.trim() === '');
const largo = (text) => [...text].length;

// The rules of a zone (HU-29, HU-31, coordinates), and then the fields of the
// request: the phone and the NIT or RUT are optional (AC-02), the description
// is required, and the name and the description pass the filter of offensive
// words (#281). The errors of these fields come together, each with its field.
function validarSolicitud(body) {
    const error = validarZona(body) || validarHorario(body);
    if (error) return error;

    const errors = [];
    const telefono = contactPhoneOf(body);
    if (telefono.error) errors.push(telefono.error);
    if (!vacio(body.nit) && !normalizeNit(body.nit)) {
        errors.push({ path: 'nit', msg: 'nit must be a NIT or RUT with its check digit, like 900123456-8' });
    }
    if (typeof body.description !== 'string' || body.description.trim() === '') {
        errors.push({ path: 'description', msg: 'description is required' });
    } else if (largo(body.description.trim()) > DESCRIPTION_MAX) {
        errors.push({ path: 'description', msg: `description must be at most ${DESCRIPTION_MAX} characters` });
    } else if (hasOffensiveWord(body.description)) {
        errors.push({ path: 'description', msg: 'description contains a word that is not allowed' });
    }
    if (hasOffensiveWord(body.name)) {
        errors.push({ path: 'name', msg: 'name contains a word that is not allowed' });
    }
    return errors.length > 0 ? { status: 400, body: { code: ErrorCodes.VALIDATION_ERROR, errors } } : null;
}

// #304: the unique index of one Pending request per account (two requests
// sent at the same moment, if the lock of the account ever missed one)
function esOtraPendiente(err) {
    return err.name === 'SequelizeUniqueConstraintError'
        && Object.keys(err.fields ?? {}).some((field) => field.split('.').pop().includes('pending'));
}

// Answering a request writes rows that point to the two accounts (the change
// log, zone_admins), so both are locked first, in the order of their id, like
// "Cambiar rol" (#348) does: two answers, or an answer and a change of role,
// wait for each other instead of locking each other. Then the request.
async function bloquear(req, id, t) {
    // Out of the transaction, to know whose account to lock (it never
    // changes): the first read of the transaction must be a lock, so the
    // plain reads after it see what the other answers saved (#371)
    const leida = await ZoneRequest.findByPk(id, { attributes: ['id', 'userId'] });
    if (!leida) return { error: { status: 404, body: NO_ENCONTRADA } };

    const adminId = req.usuario.id;
    const cuentas = {};
    for (const cuentaId of [...new Set([adminId, leida.userId])].sort()) {
        cuentas[cuentaId] = await Usuario.findByPk(cuentaId, {
            attributes: ['id', 'isActive', 'roleId', 'email', 'fullName'],
            transaction: t,
            lock: t.LOCK.UPDATE,
        });
    }
    // #348: another super admin may have deactivated this one or removed
    // their role while this answer waited at the lock
    const admin = cuentas[adminId];
    if (!admin || !admin.isActive) {
        return { error: { status: 403, body: { code: ErrorCodes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' } } };
    }
    if (admin.roleId !== req.usuario.roleId) {
        return { error: { status: 403, body: { code: ErrorCodes.FORBIDDEN_ROLE, message: 'You do not have permission for this action' } } };
    }

    const solicitud = await ZoneRequest.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (solicitud.status !== 'Pending') return { error: { status: 409, body: YA_REVISADA } };
    return { solicitud, usuario: cuentas[leida.userId] };
}

const primerNombre = (fullName) => (fullName || '').trim().split(/\s+/)[0];
const frontendUrl = () => process.env.FRONTEND_URL || 'http://localhost:5173';

// POST /api/zone-requests — a user session (user or zone_admin)
async function crearSolicitud(req, res, next) {
    const body = req.body ?? {};
    const error = validarSolicitud(body);
    if (error) {
        return res.status(error.status).json(error.body);
    }
    // HU-35: an optional photo with its small version (app.js reads its body
    // of up to 700 kB)
    const foto = photoOf(body, { required: false });
    if (foto.errors) {
        return res.status(400).json({ code: ErrorCodes.VALIDATION_ERROR, errors: foto.errors });
    }

    const userId = req.usuario.id;
    const datos = {
        userId,
        name: body.name.trim(),
        address: body.address.trim(),
        latitude: body.latitude,
        longitude: body.longitude,
        open24h: body.open24h,
        contactPhone: contactPhoneOf(body).value ?? null,
        nit: vacio(body.nit) ? null : normalizeNit(body.nit),
        description: body.description.trim(),
    };
    const tipos = vehicleTypesOf(body.vehicleTypes);

    const t = await sequelize.transaction();
    let solicitud;
    try {
        // HU-33 AC-03: the account is locked first, so two requests sent at
        // the same moment wait for each other, and the second one sees the
        // first. The first plain read comes after the lock, so it sees it too.
        const cuenta = await Usuario.findByPk(userId, { attributes: ['id', 'isActive', 'roleId'], transaction: t, lock: t.LOCK.UPDATE });
        // #348: the session was checked when the request arrived, but an
        // admin may have deactivated the account or changed its role while
        // this one waited at the lock: the locked read is the account now
        if (!cuenta || !cuenta.isActive) {
            await t.rollback();
            return res.status(403).json({ code: ErrorCodes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' });
        }
        if (cuenta.roleId !== req.usuario.roleId) {
            await t.rollback();
            return res.status(403).json({ code: ErrorCodes.FORBIDDEN_ROLE, message: 'You do not have permission for this action' });
        }
        const pendiente = await ZoneRequest.findOne({ where: { userId, status: 'Pending' }, attributes: ['id'], transaction: t });
        if (pendiente) {
            await t.rollback();
            return res.status(409).json(PENDIENTE);
        }
        // #304: the name of a zone that exists. Two requests can ask for the
        // same name: approving checks it again.
        if (await Zona.findOne({ where: { name: datos.name }, attributes: ['id'], transaction: t })) {
            await t.rollback();
            return res.status(409).json(NOMBRE_REPETIDO);
        }

        solicitud = await ZoneRequest.create(datos, { transaction: t });
        await ZoneRequestVehicleType.bulkCreate(
            tipos.map((tipo) => ({ requestId: solicitud.id, ...tipo })),
            { transaction: t }
        );
        await ZoneRequestSchedule.bulkCreate(
            filasHorario(solicitud.id, body).map(({ zoneId: requestId, ...fila }) => ({ requestId, ...fila })),
            { transaction: t }
        );
        if (foto.value) {
            await ZoneRequestPhoto.create({ requestId: solicitud.id, ...foto.value }, { transaction: t });
        }
        await t.commit();
    } catch (err) {
        await safeRollback(t);
        if (esOtraPendiente(err)) {
            return res.status(409).json(PENDIENTE);
        }
        return next(err);
    }

    try {
        const guardada = await ZoneRequest.findByPk(solicitud.id, { include: CON_DETALLE, attributes: { exclude: ['reviewedBy'] } });
        return res.status(201).json({ message: 'Request sent successfully', request: guardada });
    } catch (err) {
        return next(err);
    }
}

// GET /api/zone-requests/mine — the requests of the account, newest first
// (HU-33 AC-04: the status and the reason of a rejection)
async function misSolicitudes(req, res, next) {
    try {
        const requests = await ZoneRequest.findAll({
            where: { userId: req.usuario.id },
            include: CON_DETALLE,
            attributes: { exclude: ['reviewedBy'] },
            order: [['created_at', 'DESC']],
        });
        return res.status(200).json({ requests });
    } catch (error) {
        return next(error);
    }
}

// GET /api/admin/zone-requests?status=&page=&limit= — HU-33 AC-05: the
// requests, newest first, with the account that sent each one and the count
// of the Pending ones. Another status is left out, like in GET /admin/users.
async function listarSolicitudes(req, res, next) {
    try {
        const { status } = req.query;
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));

        const [{ rows, count }, pendingCount] = await Promise.all([
            ZoneRequest.findAndCountAll({
                where: STATUSES.includes(status) ? { status } : {},
                include: [
                    ...CON_DETALLE,
                    { model: Usuario, as: 'user', attributes: ['id', 'fullName', 'email', 'phone'] },
                ],
                order: [['created_at', 'DESC']],
                limit,
                offset: (page - 1) * limit,
                distinct: true,
            }),
            ZoneRequest.count({ where: { status: 'Pending' } }),
        ]);
        return res.status(200).json({ requests: rows, total: count, page, limit, pendingCount });
    } catch (error) {
        return next(error);
    }
}

// POST /api/admin/zone-requests/:id/approve — HU-33 AC-06, in one
// transaction: the zone with its types, spots, hours and phone, the account
// as its administrator (user becomes zone_admin), the request Approved, and
// the line of the change log (AC-08). If one step fails, nothing changes.
async function aprobarSolicitud(req, res, next) {
    const { id } = req.params;
    const adminId = req.usuario.id;
    let solicitud;
    let zona;
    let usuario;

    try {
        const t = await sequelize.transaction();
        try {
            // Another super admin who answers it at the same moment waits at
            // the locks, and then finds it answered (409)
            const bloqueada = await bloquear(req, id, t);
            if (bloqueada.error) {
                await t.rollback();
                return res.status(bloqueada.error.status).json(bloqueada.error.body);
            }
            ({ solicitud, usuario } = bloqueada);
            if (!usuario.isActive) {
                await t.rollback();
                return res.status(409).json({ code: ErrorCodes.ZONE_REQUEST_ACCOUNT_DEACTIVATED, message: 'The account of this request is deactivated' });
            }
            // Only a user or a zone administrator is in zone_admins (HU-32):
            // an account made super admin after sending the request cannot
            // get a zone, because going back to user would not remove it.
            // The request can still be rejected.
            const [rolUsuario, rolDeZona, rolAdmin] = await Promise.all(['user', 'zone_admin', 'admin'].map(
                (name) => Rol.findOne({ where: { name }, attributes: ['id'], transaction: t })
            ));
            if (usuario.roleId === rolAdmin.id) {
                await t.rollback();
                return res.status(409).json({ code: ErrorCodes.ZONE_REQUEST_ACCOUNT_IS_ADMIN, message: 'The account of this request is an administrator' });
            }
            const [tipos, horario] = await Promise.all([
                ZoneRequestVehicleType.findAll({ where: { requestId: id }, transaction: t }),
                ZoneRequestSchedule.findAll({ where: { requestId: id }, transaction: t }),
            ]);
            zona = await crearZonaCompleta({
                name: solicitud.name,
                address: solicitud.address,
                latitude: solicitud.latitude,
                longitude: solicitud.longitude,
                open24h: solicitud.open24h,
                schedule: horario.map((dia) => ({ day: dia.dayOfWeek, opensAt: dia.opensAt, closesAt: dia.closesAt })),
                contactPhone: solicitud.contactPhone,
                tipos: tipos.map((tipo) => ({ vehicleType: tipo.vehicleType, totalSlots: tipo.totalSlots, hourlyRate: tipo.hourlyRate })),
            }, { transaction: t });
            await ZoneAdmin.create({ zoneId: zona.id, userId: usuario.id, addedBy: adminId }, { transaction: t });
            // HU-35: the photo of the request moves to the zone, as its first
            // version, uploaded by the account that sent it
            const foto = await ZoneRequestPhoto.findByPk(id, { transaction: t });
            if (foto) {
                await ZonePhoto.create({
                    zoneId: zona.id,
                    photo: foto.photo,
                    thumbnail: foto.thumbnail,
                    contentType: foto.contentType,
                    version: 1,
                    updatedBy: usuario.id,
                }, { transaction: t });
                await foto.destroy({ transaction: t });
            }

            // A user becomes a zone administrator; a zone administrator only
            // gets one more zone. Vehicles, reservations and sessions stay.
            if (usuario.roleId === rolUsuario.id) {
                await usuario.update({ roleId: rolDeZona.id }, { transaction: t });
            }

            await solicitud.update({ status: 'Approved', reviewedBy: adminId, reviewedAt: new Date(), zoneId: zona.id }, { transaction: t });
            await AdminActionLog.create({
                adminId,
                targetUserId: usuario.id,
                targetZoneId: zona.id,
                action: 'request_approved',
                details: `Request approved: zone "${zona.name}"`,
            }, { transaction: t });
            await t.commit();
        } catch (err) {
            await safeRollback(t);
            // #304: a zone took the name after the request was sent. The
            // unique index of zones.name refuses it, and nothing is kept.
            if (esNombreRepetido(err)) {
                return res.status(409).json(NOMBRE_REPETIDO);
            }
            throw err;
        }
    } catch (error) {
        return next(error);
    }

    // After the commit: an email that fails only goes to the log
    mailer.enviarCorreoSolicitudAprobada(usuario.email, primerNombre(usuario.fullName), zona.name, `${frontendUrl()}/admin/login`)
        .catch((error) => console.error('Could not send the email of an approved request:', error.message));
    return res.status(200).json({ message: 'Request approved', request: { id: solicitud.id, status: solicitud.status, zoneId: zona.id } });
}

// POST /api/admin/zone-requests/:id/reject — HU-33 AC-07: with a reason of
// 20 to 500 characters, which the email sends. #544: like the form (#526),
// the characters that show nothing do not count for the 20, and the 500 are
// counted on the text received, without the spaces around it
async function rechazarSolicitud(req, res, next) {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (visibleLength(reason) < REASON_MIN || largo(reason) > REASON_MAX) {
        return res.status(400).json({
            code: ErrorCodes.VALIDATION_ERROR,
            errors: [{ path: 'reason', msg: `reason must be ${REASON_MIN} to ${REASON_MAX} characters` }],
        });
    }

    const { id } = req.params;
    const adminId = req.usuario.id;
    let solicitud;
    try {
        const t = await sequelize.transaction();
        try {
            const bloqueada = await bloquear(req, id, t);
            if (bloqueada.error) {
                await t.rollback();
                return res.status(bloqueada.error.status).json(bloqueada.error.body);
            }
            ({ solicitud } = bloqueada);
            await solicitud.update({ status: 'Rejected', rejectionReason: reason, reviewedBy: adminId, reviewedAt: new Date() }, { transaction: t });
            // HU-35: its photo is no longer needed, and it can be the reason
            // (people or plates can be seen in it), so it is removed
            await ZoneRequestPhoto.destroy({ where: { requestId: id }, transaction: t });
            await AdminActionLog.create({
                adminId,
                targetUserId: solicitud.userId,
                action: 'request_rejected',
                details: `Request rejected: zone "${solicitud.name}"`,
            }, { transaction: t });
            await t.commit();
        } catch (err) {
            await safeRollback(t);
            throw err;
        }
    } catch (error) {
        return next(error);
    }

    // After the commit: an email that fails only goes to the log
    Usuario.findByPk(solicitud.userId, { attributes: ['email', 'fullName'] })
        .then((usuario) => mailer.enviarCorreoSolicitudRechazada(
            usuario.email, primerNombre(usuario.fullName), solicitud.name, reason, `${frontendUrl()}/parking-request`
        ))
        .catch((error) => console.error('Could not send the email of a rejected request:', error.message));
    return res.status(200).json({ message: 'Request rejected', request: { id: solicitud.id, status: solicitud.status, rejectionReason: reason } });
}

module.exports = { crearSolicitud, misSolicitudes, listarSolicitudes, aprobarSolicitud, rechazarSolicitud };
