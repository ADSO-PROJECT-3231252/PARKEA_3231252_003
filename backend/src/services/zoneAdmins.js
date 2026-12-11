const { ZoneAdmin } = require('../models');

// HU-32: the zones that a zone administrator manages. They are read on every
// request, never taken from the token, so a zone they leave is closed to them
// at once.

// The ids of the zones of an account
async function zoneIdsOf(userId, { transaction } = {}) {
    const filas = await ZoneAdmin.findAll({ where: { userId }, attributes: ['zoneId'], transaction });
    return filas.map((fila) => fila.zoneId);
}

// Whether the account manages that zone
async function managesZone(userId, zoneId, { transaction } = {}) {
    const fila = await ZoneAdmin.findOne({ where: { userId, zoneId }, attributes: ['id'], transaction });
    return fila !== null;
}

module.exports = { zoneIdsOf, managesZone };
