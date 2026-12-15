const { Op } = require('sequelize');
const { Zona, ZonePhoto, ZoneRequest, ZoneRequestPhoto, Usuario, AdminActionLog, sequelize } = require('../models');
const ErrorCodes = require('../constants/errorCodes');
const { managesZone } = require('../services/zoneAdmins');
const { photoOf } = require('../utils/photoUpload');
const { safeRollback } = require('../utils/transaction');

// HU-35 (#489): the photo of a zone. Its administrator adds, changes or
// removes it in "Mi parqueadero", the super admin can remove it (logged as
// zone_photo_removed), and anyone sees it and its small version.

const ZONA_NO_ENCONTRADA = { code: ErrorCodes.ZONE_NOT_FOUND, message: 'Zone not found' };
const SIN_FOTO = { code: ErrorCodes.PHOTO_NOT_FOUND, message: 'This zone has no photo' };

// A year: the address of a photo carries its version, so what it sends never
// changes
const UN_ANO = 365 * 24 * 60 * 60;

// The account is locked as the first read of the transaction, like a request
// to register a parking lot (HU-33), so the reads after it see what an
// administrator changed while this one waited (#348): an account that was
// deactivated, that changed its role or that left the zone. Returns the
// error to answer, or null.
async function bloquearCuenta(req, t) {
    const cuenta = await Usuario.findByPk(req.usuario.id, { attributes: ['id', 'isActive', 'roleId'], transaction: t, lock: t.LOCK.UPDATE });
    if (!cuenta || !cuenta.isActive) {
        return { status: 403, body: { code: ErrorCodes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' } };
    }
    if (cuenta.roleId !== req.usuario.roleId) {
        return { status: 403, body: { code: ErrorCodes.FORBIDDEN_ROLE, message: 'You do not have permission for this action' } };
    }
    return null;
}

// Then the zone, locked so two changes of its photo wait for each other and
// each one adds one to the version. HU-32: a zone of someone else answers
// like one that does not exist, and is never locked.
async function bloquearZona(req, id, t) {
    if (req.usuario.rol === 'zone_admin' && !(await managesZone(req.usuario.id, id, { transaction: t }))) {
        return { error: { status: 404, body: ZONA_NO_ENCONTRADA } };
    }
    const zona = await Zona.findByPk(id, { attributes: ['id', 'name'], transaction: t, lock: t.LOCK.UPDATE });
    if (!zona) return { error: { status: 404, body: ZONA_NO_ENCONTRADA } };
    return { zona };
}

// The row of the photo, read with a lock: a plain read would see the moment
// of the first read of the transaction, before waiting at the lock of the
// zone, and a change saved while it waited would be lost
const leerFoto = (id, attributes, t) => ZonePhoto.findByPk(id, { attributes, transaction: t, lock: t.LOCK.UPDATE });

// PUT /api/zones/:id/photo — the administrator of the zone, with an
// administrator session. The body has the photo and its small version in
// base64 (utils/photoUpload.js); a new one replaces the one before.
async function subirFoto(req, res, next) {
    const foto = photoOf(req.body);
    if (foto.errors) {
        return res.status(400).json({ code: ErrorCodes.VALIDATION_ERROR, errors: foto.errors });
    }

    const { id } = req.params;
    let version;
    try {
        const t = await sequelize.transaction();
        try {
            const error = await bloquearCuenta(req, t);
            const bloqueada = error ? { error } : await bloquearZona(req, id, t);
            if (bloqueada.error) {
                await t.rollback();
                return res.status(bloqueada.error.status).json(bloqueada.error.body);
            }

            const datos = { ...foto.value, updatedBy: req.usuario.id };
            const actual = await leerFoto(id, ['zoneId', 'version'], t);
            if (actual) {
                await actual.update({ ...datos, version: actual.version + 1 }, { transaction: t });
                version = actual.version;
            } else {
                version = (await ZonePhoto.create({ zoneId: id, ...datos, version: 1 }, { transaction: t })).version;
            }
            await t.commit();
        } catch (err) {
            await safeRollback(t);
            throw err;
        }
    } catch (error) {
        return next(error);
    }
    return res.status(200).json({ message: 'Photo saved successfully', zoneId: id, photoVersion: version });
}

// DELETE /api/zones/:id/photo — the administrator of the zone, or the super
// admin, with an administrator session. The row stays without the photo, so
// the version keeps counting. The super admin's removal goes to the change
// log (AC-01).
async function quitarFoto(req, res, next) {
    const { id } = req.params;
    try {
        const t = await sequelize.transaction();
        try {
            const error = await bloquearCuenta(req, t);
            const bloqueada = error ? { error } : await bloquearZona(req, id, t);
            if (bloqueada.error) {
                await t.rollback();
                return res.status(bloqueada.error.status).json(bloqueada.error.body);
            }

            const actual = await leerFoto(id, ['zoneId', 'version', 'contentType'], t);
            if (!actual || actual.contentType === null) {
                await t.rollback();
                return res.status(404).json(SIN_FOTO);
            }
            await actual.update({
                photo: null,
                thumbnail: null,
                contentType: null,
                version: actual.version + 1,
                updatedBy: req.usuario.id,
            }, { transaction: t });
            if (req.usuario.rol === 'admin') {
                await AdminActionLog.create({
                    adminId: req.usuario.id,
                    targetZoneId: id,
                    action: 'zone_photo_removed',
                    details: `Photo removed: zone "${bloqueada.zona.name}"`,
                }, { transaction: t });
            }
            await t.commit();
        } catch (err) {
            await safeRollback(t);
            throw err;
        }
    } catch (error) {
        return next(error);
    }
    return res.status(200).json({ message: 'Photo removed successfully', zoneId: id, photoVersion: null });
}

// Sends `bytes` as the file it is. X-Content-Type-Options: nosniff comes
// from helmet (app.js), so a browser never reads it as another type.
function enviarArchivo(res, bytes, contentType, cacheControl) {
    res.set({ 'Content-Type': contentType, 'Cache-Control': cacheControl });
    return res.status(200).send(bytes);
}

// GET /api/zones/:id/photo?v= and /photo/thumbnail?v= — public, like the
// zone. With the version of the current photo it is kept for a year
// (AC-05: a new photo has a new address). Without it, or with an old one, it
// sends the current photo, which the browser must check again every time.
const verArchivoDeZona = (campo) => async (req, res, next) => {
    try {
        const foto = await ZonePhoto.findOne({
            where: { zoneId: req.params.id, contentType: { [Op.ne]: null } },
            attributes: ['version', 'contentType', campo],
        });
        if (!foto) {
            return res.status(404).json(SIN_FOTO);
        }
        // A version sent twice (?v=1&v=1) comes as a list, which is not it
        const actual = req.query.v === String(foto.version);
        // helmet lets only the address of the API load its answers
        // (same-origin): the web is on another address, and its <img> must
        // load the photo
        res.set('Cross-Origin-Resource-Policy', 'cross-origin');
        return enviarArchivo(res, foto[campo], foto.contentType, actual ? `public, max-age=${UN_ANO}, immutable` : 'no-cache');
    } catch (error) {
        return next(error);
    }
};

// GET /api/zone-requests/:id/photo and /photo/thumbnail — the account that
// sent the request, with a user session. GET /api/admin/zone-requests/:id/photo
// and /photo/thumbnail — the super admin. A request has its photo only while
// it is Pending. It is private: it is never kept by the browser, and the web
// asks for it with the token (axios) and shows it from a data: address. The
// request of someone else answers like one without a photo.
const verArchivoDeSolicitud = (campo, { soloPropia }) => async (req, res, next) => {
    try {
        const foto = await ZoneRequestPhoto.findOne({
            where: { requestId: req.params.id },
            attributes: ['contentType', campo],
            include: soloPropia ? [{ model: ZoneRequest, as: 'request', attributes: [], where: { userId: req.usuario.id } }] : [],
        });
        if (!foto) {
            return res.status(404).json({ code: ErrorCodes.PHOTO_NOT_FOUND, message: 'This request has no photo' });
        }
        return enviarArchivo(res, foto[campo], foto.contentType, 'no-store');
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    subirFoto,
    quitarFoto,
    verFoto: verArchivoDeZona('photo'),
    verMiniatura: verArchivoDeZona('thumbnail'),
    verFotoDeMiSolicitud: verArchivoDeSolicitud('photo', { soloPropia: true }),
    verMiniaturaDeMiSolicitud: verArchivoDeSolicitud('thumbnail', { soloPropia: true }),
    verFotoDeSolicitud: verArchivoDeSolicitud('photo', { soloPropia: false }),
    verMiniaturaDeSolicitud: verArchivoDeSolicitud('thumbnail', { soloPropia: false }),
};
