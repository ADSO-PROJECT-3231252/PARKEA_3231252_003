// HU-34: what "Mi parqueadero" shows of one zone to its zone administrator:
// the occupied spots, the reservations and the income of today, and
// "Reservas de hoy", to receive the people who arrive.
//
// "Today" is the day in Colombia (UTC-5), from midnight to midnight, computed
// with colombiaDay: the database keeps the dates in UTC and the tests run in
// UTC (#298), so nothing here depends on the time zone of the server.
//
// The panel shows only the reservations that are paid (Active) and the stays
// that ended today: a Pending one is only the hold of 15 minutes waiting for
// its payment (HU-26). Of each client it shows the name already shortened and
// the phone, never the full name, the document or the email (AC-05).
const { Op, fn, col, literal, where: sqlWhere } = require('sequelize');
const { Reserva, Pago, ParkingSpot, Vehiculo, Usuario, sequelize } = require('../models');
const { colombiaDay } = require('../utils/zoneHours');
const { shortName } = require('../utils/shortName');
const { withVehicleTypes } = require('./zoneVehicleTypes');

const DAY_MS = 24 * 60 * 60 * 1000;

const sql = (value) => sequelize.escape(value);

// Today in Colombia: from its midnight to the next one, and its date
// ("2026-12-11"). Midnight in Colombia is 05:00 UTC of the same date.
function todayInColombia(now) {
    const { midnight } = colombiaDay(now);
    return { from: new Date(midnight), to: new Date(midnight + DAY_MS), date: new Date(midnight).toISOString().slice(0, 10) };
}

// The paid reservations of the zone whose stay is today, in one query:
// - inProgress: in the spot now;
// - upcoming: they start later today;
// - finished: they ended today, before now. A stay whose exit time passed
//   counts here even if the job has not marked it Finished yet.
async function reservationsToday(zoneId, { transaction, now }) {
    const { from, to } = todayInColombia(now);
    const sum = (condition) => literal(`COALESCE(SUM(CASE WHEN ${condition} THEN 1 ELSE 0 END), 0)`);
    const counts = await Reserva.findOne({
        attributes: [
            [sum(`status = 'Active' AND start_time <= ${sql(now)} AND end_time > ${sql(now)}`), 'inProgress'],
            [sum(`status = 'Active' AND start_time > ${sql(now)} AND start_time < ${sql(to)}`), 'upcoming'],
            [sum(`status IN ('Active', 'Finished') AND end_time >= ${sql(from)} AND end_time <= ${sql(now)}`), 'finished'],
        ],
        where: { zoneId },
        raw: true,
        transaction,
    });
    const today = {
        inProgress: Number(counts.inProgress),
        upcoming: Number(counts.upcoming),
        finished: Number(counts.finished),
    };
    return { ...today, total: today.inProgress + today.upcoming + today.finished };
}

// The income of today: the payments Paid of the reservations of the zone
// whose paid_at is today (the initial one, the extensions and the balances).
// A refunded payment is no longer Paid. The payments are simulated (HU-17),
// and the screen says so (HU-34 AC-02).
async function incomeToday(zoneId, { transaction, now }) {
    const { from, to } = todayInColombia(now);
    const total = await Pago.sum('amount', {
        include: [{ model: Reserva, as: 'reservation', attributes: [], where: { zoneId } }],
        where: { paymentStatus: 'Paid', paidAt: { [Op.gte]: from, [Op.lt]: to } },
        transaction,
    });
    // DECIMAL(10, 2) is read as text, and SUM of no rows is null
    return Number(total ?? 0);
}

// GET /my-parking/zones/:id/summary: `zona` is read with its id, name and
// state, inside `transaction`, so every count is of the same moment
async function summaryOf(zona, { transaction, now = new Date() }) {
    // HU-31: the types of the zone, with the free spots of GET /zones. A spot
    // is occupied when it is not free for the next 30 minutes, the rule of
    // the occupancy of the dashboard of the super admin (#373), so both
    // panels give the same number. HU-31 AC-05: a type the zone no longer
    // accepts keeps its stays, so it still shows with its occupied spots, as
    // in GET /zones/all (forAdmin); the totals are the ones of the types it
    // accepts, as in GET /zones/all and the dashboard.
    await withVehicleTypes([zona], { transaction, now, forAdmin: true });
    const totalSlots = zona.get('totalSlots');
    const availableSlots = zona.get('availableSlots');

    return {
        zone: { id: zona.id, name: zona.name, isActive: zona.isActive },
        date: todayInColombia(now).date,
        spots: {
            totalSlots,
            availableSlots,
            occupiedSlots: totalSlots - availableSlots,
            vehicleTypes: zona.get('vehicleTypes').map((tipo) => ({
                vehicleType: tipo.vehicleType,
                isAccepting: tipo.isAccepting,
                totalSlots: tipo.totalSlots,
                availableSlots: tipo.availableSlots,
                occupiedSlots: tipo.totalSlots - tipo.availableSlots,
            })),
        },
        reservationsToday: await reservationsToday(zona.id, { transaction, now }),
        incomeToday: await incomeToday(zona.id, { transaction, now }),
    };
}

// One reservation of "Reservas de hoy" as the panel sends it (AC-03). An
// open stay has no exit time: endTime is null and the screen shows
// "Estadía abierta". A bicycle has no plate, and maybe a serial.
function forPanel(reserva, now) {
    const vehiculo = reserva.vehicle;
    return {
        id: reserva.id,
        startTime: reserva.startTime,
        endTime: reserva.openEnded ? null : reserva.endTime,
        openEnded: reserva.openEnded,
        inProgress: new Date(reserva.startTime) <= new Date(now),
        vehicle: { vehicleType: vehiculo.vehicleType, plate: vehiculo.plate, frameSerial: vehiculo.frameSerial },
        // A reservation saved before parking_spot_id existed (migration
        // 20260808163328) has no spot of its own: its spot is of the type
        // of the vehicle
        spot: { number: reserva.spotNumber, vehicleType: reserva.parkingSpot?.vehicleType ?? vehiculo.vehicleType },
        client: { name: shortName(reserva.user.fullName), phone: reserva.user.phone || null },
    };
}

// GET /my-parking/zones/:id/reservations: the paid reservations whose stay
// is today (in progress now, or starting later today), the earliest first.
// With `term` (utils/vehicleSearch.js), only the ones whose plate, or the
// serial of a bicycle without its hyphens, contains it.
async function todaysReservations(zoneId, { term = null, transaction, now = new Date() }) {
    const { to } = todayInColombia(now);
    const busqueda = term && {
        [Op.or]: [
            { plate: { [Op.like]: `%${term}%` } },
            sqlWhere(fn('REPLACE', col('vehicle.frame_serial'), '-', ''), { [Op.like]: `%${term}%` }),
        ],
    };
    const reservas = await Reserva.findAll({
        attributes: ['id', 'startTime', 'endTime', 'openEnded', 'spotNumber'],
        where: { zoneId, status: 'Active', startTime: { [Op.lt]: to }, endTime: { [Op.gt]: now } },
        include: [
            // A deleted vehicle keeps its reservations (HU-13)
            { model: Vehiculo, as: 'vehicle', attributes: ['vehicleType', 'plate', 'frameSerial'], paranoid: false, ...(busqueda ? { where: busqueda } : {}) },
            // Only what the panel shows: the name is shortened in forPanel
            { model: Usuario, as: 'user', attributes: ['fullName', 'phone'] },
            { model: ParkingSpot, as: 'parkingSpot', attributes: ['vehicleType'] },
        ],
        order: [['startTime', 'ASC'], ['id', 'ASC']],
        transaction,
    });
    return reservas.map((reserva) => forPanel(reserva, now));
}

module.exports = { todayInColombia, summaryOf, todaysReservations, forPanel };
