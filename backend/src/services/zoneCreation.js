const { Zona, ParkingSpot, ZoneSchedule, ZoneVehicleType } = require('../models');

// The rows of zone_schedules for a custom schedule (none when open 24 hours)
function filasHorario(zoneId, { open24h, schedule }) {
    if (open24h) return [];
    return schedule.map(({ day, opensAt, closesAt }) => ({ zoneId, dayOfWeek: day, opensAt, closesAt }));
}

// HU-20 and HU-33: a new zone with its opening hours (HU-29), its vehicle
// types (HU-31) and the spots of each type, inside `transaction`, so they are
// saved together or not at all. The super admin creates one (POST /zones),
// and approving a request creates the one it asked for. `tipos` comes from
// vehicleTypesOf, already checked.
async function crearZonaCompleta({ name, address, latitude, longitude, open24h, schedule, contactPhone, tipos }, { transaction }) {
    const zona = await Zona.create({ name, address, latitude, longitude, open24h, contactPhone }, { transaction });
    await ZoneSchedule.bulkCreate(filasHorario(zona.id, { open24h, schedule }), { transaction });

    // The types go before the spots, which must belong to one of them. The
    // spots of each type are numbered from 1.
    await ZoneVehicleType.bulkCreate(
        tipos.map((tipo) => ({ zoneId: zona.id, ...tipo, isAccepting: true })),
        { transaction }
    );
    const spots = tipos.flatMap((tipo) => Array.from({ length: tipo.totalSlots }, (_, i) => ({
        zoneId: zona.id,
        vehicleType: tipo.vehicleType,
        spotNumber: i + 1,
        status: 'Available',
    })));
    await ParkingSpot.bulkCreate(spots, { transaction });
    return zona;
}

module.exports = { crearZonaCompleta, filasHorario };
