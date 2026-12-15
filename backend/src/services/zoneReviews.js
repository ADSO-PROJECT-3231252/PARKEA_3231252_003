'use strict';

const { fn, col } = require('sequelize');
const { ZoneReview } = require('../models');

// HU-36: calculate the average rating and the number of visible
// reviews for all requested zones in a single grouped query.
async function withReviewStats(zones, { transaction } = {}) {
    const ids = zones.map((zone) => zone.id);

    if (ids.length === 0) return zones;

    const stats = await ZoneReview.findAll({
        attributes: [
            'zoneId',
            [fn('AVG', col('rating')), 'averageRating'],
            [fn('COUNT', col('id')), 'reviewCount'],
        ],
        where: {
            zoneId: ids,
            isHidden: false,
        },
        group: ['zone_id'],
        raw: true,
        transaction,
    });

    const statsByZone = new Map(
        stats.map((row) => [row.zoneId, row]),
    );

    for (const zone of zones) {
        const row = statsByZone.get(zone.id);

        zone.setDataValue(
            'averageRating',
            row ? Number(row.averageRating) : null,
        );

        zone.setDataValue(
            'reviewCount',
            row ? Number(row.reviewCount) : 0,
        );
    }

    return zones;
}

module.exports = {
    withReviewStats,
};
