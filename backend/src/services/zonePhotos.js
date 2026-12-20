const { Op } = require('sequelize');
const { ZonePhoto } = require('../models');

// HU-35: the version of the photo of each zone, as the API sends it. With
// it the web builds the address of the photo (?v=) without asking for the
// photo first, and a changed photo has a new address.

// Adds `photoVersion` to each zone (Zona toJSON sends it): the version of
// its photo, or null when it has none. One query for all the zones, which
// reads only the versions, never the photos.
async function withPhotoVersions(zonas, { transaction } = {}) {
    const ids = zonas.map((zona) => zona.id);
    if (ids.length === 0) return zonas;

    const fotos = await ZonePhoto.findAll({
        where: { zoneId: ids, contentType: { [Op.ne]: null } },
        attributes: ['zoneId', 'version'],
        transaction,
    });
    const versiones = new Map(fotos.map((foto) => [foto.zoneId, foto.version]));
    for (const zona of zonas) {
        zona.setDataValue('photoVersion', versiones.get(zona.id) ?? null);
    }
    return zonas;
}

module.exports = { withPhotoVersions };
