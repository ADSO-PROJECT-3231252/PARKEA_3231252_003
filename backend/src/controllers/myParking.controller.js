const { Zona, sequelize } = require('../models');
const ErrorCodes = require('../constants/errorCodes');
const { managesZone } = require('../services/zoneAdmins');
const { summaryOf, todaysReservations, todayInColombia } = require('../services/zonePanel');
const { searchTermOf } = require('../utils/vehicleSearch');

// HU-34: "Mi parqueadero", the panel of a zone administrator, with an
// administrator session (the routes check it). The list of their zones is
// GET /zones/all, which already gives each one its state and its free spots
// now (HU-32). These routes give the rest of one of their zones.

// HU-32 AC-08: a zone of someone else answers as if it did not exist
const NO_ENCONTRADA = { status: 404, body: { code: ErrorCodes.ZONE_NOT_FOUND, message: 'Zone not found' } };

// The zone `id` when the account administers it, or null. The rows of
// zone_admins are read on every request, so a zone they leave is closed to
// them at once.
async function zonaPropia(req, transaction) {
    const { id } = req.params;
    if (!(await managesZone(req.usuario.id, id, { transaction }))) return null;
    return Zona.findByPk(id, { attributes: ['id', 'name', 'isActive'], transaction });
}

// Everything of one answer is read in one transaction, so the counts are of
// the same moment
async function enUnMomento(req, res, next, work) {
    try {
        const now = new Date();
        const respuesta = await sequelize.transaction(async (transaction) => {
            const zona = await zonaPropia(req, transaction);
            return zona ? { status: 200, body: await work(zona, { transaction, now }) } : NO_ENCONTRADA;
        });
        return res.status(respuesta.status).json(respuesta.body);
    } catch (error) {
        return next(error);
    }
}

// GET /api/my-parking/zones/:id/summary — HU-34 AC-02: the spots taken now
// of each vehicle type, the reservations of today and the income of today
function resumen(req, res, next) {
    return enUnMomento(req, res, next, (zona, opciones) => summaryOf(zona, opciones));
}

// GET /api/my-parking/zones/:id/reservations?search= — HU-34 AC-03 and
// AC-04: "Reservas de hoy", with the search by plate or by the serial of a
// bicycle
function reservasDeHoy(req, res, next) {
    const busqueda = searchTermOf(req.query.search);
    if (busqueda.error) {
        return res.status(400).json({ code: ErrorCodes.VALIDATION_ERROR, errors: [busqueda.error] });
    }
    return enUnMomento(req, res, next, async (zona, { transaction, now }) => ({
        zone: { id: zona.id, name: zona.name },
        date: todayInColombia(now).date,
        search: busqueda.term,
        reservations: busqueda.nothing ? [] : await todaysReservations(zona.id, { term: busqueda.term, transaction, now }),
    }));
}

module.exports = { resumen, reservasDeHoy };
