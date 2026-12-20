const { Op } = require('sequelize');
const { Reserva, Zona, Vehiculo, Pago, Usuario, ZoneSchedule, ParkingSpot, ZoneReview } = require('../models');
const { sequelize } = require('../models');
const ErrorCodes = require('../constants/errorCodes');
const { provisionalEndTime, openStayCharge, paidBeforeBalance, firstPaymentAmount, extensionCharge } = require('../utils/stayPricing');
const { validarMetodoPago, esRechazado, RECHAZADO } = require('../utils/simulatedPayment');
const { checkStay, latestExit, hoursOfStart } = require('../utils/zoneHours');
const { countsAsExpired, RESERVATION_EXPIRED } = require('../utils/reservationHold');
const { safeRollback } = require('../utils/transaction');
const { STAY_MAX_MS, checkStayTimes, outsideHoursError } = require('../utils/stayRequest');
const availability = require('../services/availability');
const { pendingBalance } = require('../services/accountOpenItems');
const { acceptedType } = require('../services/zoneVehicleTypes');

// HU-31: the type of the spot of a reservation, which the screens show with
// its number ("Cupo 3 · Moto"). Read with the reservation; a spot never
// changes its type.
const CON_TIPO_DE_CUPO = { model: ParkingSpot, as: 'parkingSpot', attributes: ['vehicleType'] };

// HU-36: only the review id is needed to know whether the reservation
// has already been reviewed. Hidden reviews still count because the
// user cannot publish another review for the same reservation.
const CON_RESENA = {
    model: ZoneReview,
    as: 'review',
    attributes: ['id'],
    required: false,
};
const tipoDeCupo = (reserva) => reserva.parkingSpot?.vehicleType ?? null;

const MAX_PENDING_RESERVATIONS = 2;

// HU-29: the zone is read with its opening hours
const CON_HORARIO = { model: ZoneSchedule, as: 'schedules' };

// HU-29 (AC-03, AC-05): a stay that does not fit the hours of its day, with
// the hours of that day (utils/stayRequest.js, shared with GET
// /zones/:id/availability, #375)
function fueraDeHorario(res, hours) {
    const { status, body } = outsideHoursError(hours);
    return res.status(status).json(body);
}

// #371: the answer to a reservation that is already saved (after the
// commit). Reading it again with its zone and vehicle is only for the answer:
// if that read fails, the answer still says it was created, with the saved
// reservation, and the error goes to the log, instead of a 500 for a
// reservation that exists.
// HU-31: with the type of its spot (spotVehicleType), which is the type of
// the vehicle it was made for.
async function responderReservaCreada(res, reserva, spotVehicleType) {
    let reservaCompleta = null;
    try {
        reservaCompleta = await Reserva.findByPk(reserva.id, {
            include: [
                // #391: the dates of the zone are not sent by the API
                { model: Zona, as: 'zone', attributes: { exclude: ['created_at', 'updated_at'] } },
                { model: Vehiculo, as: 'vehicle' },
            ],
        });
    } catch (error) {
        console.error(`The reservation ${reserva.id} was saved, but reading it again failed:`, error);
    }
    const enviada = reservaCompleta ?? reserva;
    const datos = typeof enviada.toJSON === 'function' ? enviada.toJSON() : enviada;
    return res.status(201).json({ message: 'Reservation created successfully', reservation: { ...datos, spotVehicleType } });
}

// HU-14: Reserve a Spot
async function crear(req, res, next) {
    const userId = req.usuario.id;
    const { zoneId, vehicleId, startTime, endTime, openEnded } = req.body;

    // HU-27: an open stay has no exit time; the route only lets a boolean through
    const isOpenStay = openEnded === true;

    // Validate required fields before opening a database transaction.
    if (!zoneId || !vehicleId || !startTime || (!isOpenStay && !endTime)) {
        return res.status(400).json({
            code: ErrorCodes.MISSING_REQUIRED_FIELDS,
            message: 'zoneId, vehicleId, startTime, and endTime are required',
        });
    }

    const t = await sequelize.transaction();
    let reserva;
    let tipoDelCupo;
    try {
        // The dates, the 48 hours in advance and the duration, with the same
        // rules as GET /zones/:id/availability (#375, utils/stayRequest.js).
        // An open stay keeps a provisional exit time, so the overlap check and
        // the jobs work as with any other reservation: entry + 24 h, or the
        // closing time of a zone that is not open 24 hours (set below, HU-29)
        const now = new Date();
        const horas = checkStayTimes({ startTime, endTime, openEnded: isOpenStay }, now);
        if (horas.error) {
            await t.rollback();
            return res.status(horas.error.status).json(horas.error.body);
        }
        const { start } = horas;
        let { end } = horas;

        // Locked until the transaction ends, first the user and then the
        // vehicle: if the same vehicle is booked twice at the same moment
        // (double click, two tabs), the second request waits here and the
        // overlap check below then sees the first reservation. The user goes
        // first because registrar, marcarPredeterminado and eliminar (vehicles)
        // also lock the user first; with the same order, deleting a vehicle
        // while it is being booked waits instead of a deadlock (#288).
        // These two locks must be the first reads of the transaction: in MySQL
        // the first plain read fixes what the transaction sees, so a plain read
        // before them would hide the reservation the other request just created.
        const usuario = await Usuario.findByPk(userId, {
            attributes: ['id', 'isActive', 'roleId'],
            transaction: t,
            lock: t.LOCK.UPDATE,
        });
        if (!usuario) {
            await t.rollback();
            return res.status(404).json({ code: ErrorCodes.USER_NOT_FOUND, message: 'User not found' });
        }
        // #348: the session was checked when the request arrived, but an admin
        // may have deactivated the account or changed its role while this
        // request waited at the lock of the user. The locked read is the
        // account as it is now: any change of role answers FORBIDDEN_ROLE,
        // also between user and zone_admin (#481).
        if (!usuario.isActive) {
            await t.rollback();
            return res.status(403).json({ code: ErrorCodes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' });
        }
        if (usuario.roleId !== req.usuario.roleId) {
            await t.rollback();
            return res.status(403).json({ code: ErrorCodes.FORBIDDEN_ROLE, message: 'You do not have permission for this action' });
        }

        const vehiculo = await Vehiculo.findOne({
            where: { id: vehicleId, userId },
            transaction: t,
            lock: t.LOCK.UPDATE,
        });
        if (!vehiculo) {
            await t.rollback();
            return res.status(404).json({ code: ErrorCodes.VEHICLE_NOT_FOUND, message: 'Vehicle not found' });
        }

        // #371: the zone is locked before the spot, in the same order as
        // updateZona (the zone, then its spots): with the spot first, a
        // capacity edit that held the zone and waited for that spot was a
        // deadlock. Being a locked read, it also gets the zone as it is now.
        // #373: every reservation and extension of the zone waits here, so
        // the free spot found below is still free when this one is saved.
        const zona = await Zona.findByPk(zoneId, { include: [CON_HORARIO], transaction: t, lock: t.LOCK.UPDATE });
        if (!zona) {
            await t.rollback();
            return res.status(404).json({ code: ErrorCodes.ZONE_NOT_FOUND, message: 'Zone not found' });
        }
        if (!zona.isActive) {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.ZONE_INACTIVE, message: 'This zone is no longer accepting reservations' });
        }

        // HU-31 (AC-12): the zone must take reservations for the type of the
        // vehicle, and the reservation gets a spot and the rate of that
        // type. The types of a zone only change with the lock of the zone
        // (updateZona), which this request holds, so they are as they are now.
        const aceptado = await acceptedType(zoneId, vehiculo.vehicleType, { transaction: t });
        if (aceptado.error) {
            await t.rollback();
            return res.status(aceptado.error.status).json(aceptado.error.body);
        }

        // A user can hold at most MAX_PENDING_RESERVATIONS unpaid reservations
        // at the same time, because each one keeps a spot for 15 minutes. The
        // count goes after the locks of the user and the zone: the second of
        // two requests at the same time waits at the lock of the user and then
        // counts the reservation the first one created. Like the read of the
        // types, it goes after the lock of the zone: in MySQL the first plain
        // read fixes what the transaction sees, so before that lock it would
        // hide the reservations that other people save while this one waits.
        // A Pending one whose 15 minutes ended counts as expired, even if the
        // job has not marked it yet (#347), so it does not take a place either.
        // That is decided with the time after the locks, not with `now`: a
        // hold that ended while this request waited at them no longer counts,
        // here, in the check of the vehicle and in the search of the spot.
        // `now` is still the time of the dates that the user sent.
        const availabilityTime = new Date();
        const pendientes = await Reserva.count({
            where: {
                userId,
                status: 'Pending',
                [Op.or]: [
                    { holdExpiresAt: null },
                    { holdExpiresAt: { [Op.gt]: availabilityTime } },
                ],
            },
            transaction: t,
        });
        if (pendientes >= MAX_PENDING_RESERVATIONS) {
            await t.rollback();
            return res.status(409).json({
                code: ErrorCodes.TOO_MANY_PENDING_RESERVATIONS,
                message: `You can have at most ${MAX_PENDING_RESERVATIONS} reservations waiting for payment at the same time. Pay or cancel one first`,
            });
        }

        // HU-29 (AC-03, AC-04): the whole stay must fit the hours of the day
        // of the entry. An open stay ends at the closing time of that day.
        const horario = checkStay(zona, start, isOpenStay ? null : end);
        if (horario.problem) {
            await t.rollback();
            return fueraDeHorario(res, horario.problem);
        }
        if (isOpenStay && horario.closesAt) end = horario.closesAt;

        // HU-27 AC-12: an unpaid balance from an open stay blocks new reservations
        const saldoPendiente = await pendingBalance(userId, { transaction: t });
        if (saldoPendiente) {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.PENDING_BALANCE, message: 'You have a pending balance. Please pay it before making a new reservation' });
        }

        // Reject if this vehicle already has a Pending/Active reservation
        // that overlaps the requested time range. #373: with the same rule as
        // the spots, so a Pending one whose 15 minutes ended does not count,
        // even before the job marks it Expired (#347)
        const solapada = await Reserva.findOne({
            where: {
                vehicleId,
                [Op.and]: [availability.holdsItsSpot(availabilityTime)],
                startTime: { [Op.lt]: end },
                endTime: { [Op.gt]: start },
            },
            transaction: t,
        });
        if (solapada) {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.VEHICLE_RESERVATION_OVERLAP, message: 'This vehicle already has a reservation for that time range' });
        }

        // #373: the spot with the lowest number that no other reservation
        // holds in these hours, with 10 minutes before and after. A spot is
        // taken only for the hours of its reservations, so a reservation for
        // tomorrow leaves its spot free for today. An open stay holds it
        // until its provisional exit time. HU-31: a spot of the type of the
        // vehicle.
        const cupo = await availability.firstFreeSpot(zoneId, vehiculo.vehicleType, start, end, { transaction: t, now: availabilityTime });

        if (!cupo) {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.NO_SPOTS_AVAILABLE, message: 'This spot is no longer available. Please select another zone or time.' });
        }
        tipoDelCupo = cupo.vehicleType;

        const holdExpiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes from now

        reserva = await Reserva.create({
            userId,
            zoneId,
            vehicleId,
            parkingSpotId: cupo.id,
            spotNumber: cupo.spotNumber,
            startTime: start,
            endTime: end,
            status: 'Pending',
            holdExpiresAt,
            // HU-31 (AC-06): the rate of the type of the vehicle, which the
            // reservation keeps for its payment, extensions and finish
            appliedHourlyRate: aceptado.tipo.hourlyRate,
            openEnded: isOpenStay,
        }, { transaction: t });

        await t.commit();
    } catch (error) {
        await safeRollback(t);
        return next(error);
    }

    // #371: out of the try, so an error after the commit never tries to undo
    // a reservation that is already saved
    return responderReservaCreada(res, reserva, tipoDelCupo);
}

// HU-27: the amounts of an open stay, as the screens show them. Before the
// entry it costs the first hour; while it runs, the started hours so far
// (AC-13, never the price of 24 hours); once finished, the final charge.
// `paid` adds the approved payments and `pendingBalance` is what is still owed.
// HU-28: a reservation switched to an open stay may have paid more than the
// first hour, so the charge counts what it really paid before the balance.
function resumenEstadiaAbierta(reserva, pagos, ahora = new Date()) {
    const lista = pagos || [];
    const pagado = lista
        .filter((p) => p.paymentStatus === 'Paid')
        .reduce((suma, p) => suma + Number(p.amount), 0);
    const saldo = lista.find((p) => p.type === 'balance' && p.paymentStatus === 'Pending');
    const empezo = new Date(reserva.startTime) <= ahora;
    const pagadoAntes = paidBeforeBalance(reserva, lista);

    let cobro;
    if (reserva.status === 'Finished') {
        cobro = openStayCharge(reserva, reserva.endTime, pagadoAntes);
    } else if (reserva.status === 'Active' && empezo) {
        cobro = openStayCharge(reserva, ahora, pagadoAntes);
    } else {
        cobro = openStayCharge(reserva, reserva.startTime, pagadoAntes);
    }

    return {
        started: empezo,
        usedMinutes: reserva.status === 'Active' || reserva.status === 'Finished' ? cobro.usedMinutes : 0,
        chargedHours: cobro.chargedHours,
        total: cobro.total,
        paid: Number(pagado.toFixed(2)),
        pendingBalance: saldo ? Number(saldo.amount) : 0,
    };
}

// HU-28 AC-09: what a reservation was charged before its balance: the initial
// payment and its extensions, also when they were refunded by a cancellation
// (the history keeps showing what was paid). `extensions` counts the approved
// extensions.
function resumenPagos(pagos = []) {
    const cobrados = pagos.filter((p) => p.type !== 'balance' && ['Paid', 'Refunded'].includes(p.paymentStatus));
    const total = cobrados.reduce((suma, p) => suma + Number(p.amount), 0);
    return {
        paidTotal: Number(total.toFixed(2)),
        extensions: cobrados.filter((p) => p.type === 'extension').length,
    };
}

// HU-29: the latest exit time of a stay that has not ended. For an open stay,
// when it ends by itself (the closing time of the zone, or entry + 24 h). For
// a stay with an exit time, how far an extension can take it now, with the
// current hours of the zone (never earlier than its exit time). Null once the
// reservation is over.
function salidaMaxima(reserva) {
    if (!['Pending', 'Active'].includes(reserva.status)) return null;
    if (reserva.openEnded) return reserva.endTime;
    const limite = latestExit(reserva.zone, reserva.startTime);
    if (!limite || limite < new Date(reserva.endTime)) return reserva.endTime;
    return limite;
}

// #375: until when the spot of a stay that can still be extended (Active,
// with an exit time that has not passed) is free after that exit time, so the
// extend dialog offers only the exit times the extension accepts. Null for
// the other reservations, and when no reservation holds the spot up to the
// furthest exit the stay can have (entry + 24 hours, or the closing time of
// its zone, HU-29).
function cupoLibreHasta(reserva, ahora = new Date()) {
    if (reserva.status !== 'Active' || reserva.openEnded || new Date(reserva.endTime) <= ahora) return null;
    return availability.spotFreeUntil(reserva, latestExit(reserva.zone, reserva.startTime), { now: ahora });
}

// HU-15: View Reservation Confirmation
async function obtenerConfirmacion(req, res, next) {
    try {
        const { id } = req.params;
        const userId = req.usuario.id;

        const reserva = await Reserva.findOne({
            where: { id, userId },
            include: [
                { model: Zona, as: 'zone', include: [CON_HORARIO] },
                { model: Vehiculo, as: 'vehicle', paranoid: false },
                { model: Pago, as: 'payments', attributes: ['amount', 'paymentStatus', 'type'] },
                CON_TIPO_DE_CUPO,
                CON_RESENA,
            ],
        });

        if (!reserva) {
            return res.status(404).json({ code: ErrorCodes.RESERVATION_NOT_FOUND, message: 'Reservation not found' });
        }

        // HU-27: an open stay has no duration until it ends, and confirming it
        // costs only the first hour (AC-03)
        const estadiaAbierta = reserva.openEnded ? resumenEstadiaAbierta(reserva, reserva.payments) : null;
        const sinSalidaAun = reserva.openEnded && reserva.status !== 'Finished';

        const durationMs = new Date(reserva.endTime) - new Date(reserva.startTime);
        const durationHours = durationMs / (1000 * 60 * 60);
        // #373: the amount of the first payment, as the payment charges it
        const estimatedTotal = firstPaymentAmount(reserva);
        const duracionMostrada = sinSalidaAun ? null : Number(durationHours.toFixed(2));
        const pagos = resumenPagos(reserva.payments);

        return res.status(200).json({
            reservation: {
                id: reserva.id,
                status: reserva.status,
                hasReview: Boolean(reserva.review),
                spotNumber: reserva.spotNumber,
                spotVehicleType: tipoDeCupo(reserva),
                startTime: reserva.startTime,
                endTime: sinSalidaAun ? null : reserva.endTime,
                durationHours: duracionMostrada,
                holdExpiresAt: reserva.holdExpiresAt,
                // #391: when it was created, cancelled or finished
                createdAt: reserva.created_at,
                cancelledAt: reserva.cancelledAt,
                finishedAt: reserva.finishedAt,
                openEnded: reserva.openEnded,
                latestEndTime: salidaMaxima(reserva),
                spotFreeUntil: await cupoLibreHasta(reserva),
                openStay: estadiaAbierta,
                zone: {
                    id: reserva.zone.id,
                    name: reserva.zone.name,
                    address: reserva.zone.address,
                    latitude: reserva.zone.latitude,
                    longitude: reserva.zone.longitude,
                },
                // #428: a bicycle has no plate (null) and may have the serial
                // of its frame; its type lets the screens say "Sin placa"
                vehicle: {
                    id: reserva.vehicle.id,
                    plate: reserva.vehicle.plate,
                    vehicleType: reserva.vehicle.vehicleType,
                    frameSerial: reserva.vehicle.frameSerial ?? null,
                    brand: reserva.vehicle.brand,
                    model: reserva.vehicle.model,
                    color: reserva.vehicle.color,
                },
                paymentSummary: {
                    zoneName: reserva.zone.name,
                    spotNumber: reserva.spotNumber,
                    hourlyRate: Number(reserva.appliedHourlyRate),
                    durationHours: reserva.openEnded ? 1 : duracionMostrada,
                    estimatedTotal,
                    // HU-28 AC-09: what was paid, extensions included
                    paidTotal: pagos.paidTotal,
                    extensions: pagos.extensions,
                },
            },
        });
    } catch (error) {
        next(error);
    }
}

// HU-16: Cancel a Reservation
async function cancelar(req, res, next) {
    const t = await sequelize.transaction();
    try {
        const { id } = req.params;
        const userId = req.usuario.id;
        // Lock the row: two cancel requests at the same time would otherwise
        // both see it as Pending/Active and both cancel it. The second one
        // waits here and then finds it already Cancelled.
        const reserva = await Reserva.findOne({
            where: { id, userId },
            include: [{ model: Pago, as: 'payments' }],
            transaction: t,
            lock: t.LOCK.UPDATE,
        });
        if (!reserva) {
            await t.rollback();
            return res.status(404).json({ code: ErrorCodes.RESERVATION_NOT_FOUND, message: 'Reservation not found' });
        }
        // #347: once its 15 minutes to pay end, the reservation counts as
        // expired, like in the payment, whether the job already marked it
        // Expired or it still says Pending. Nothing changes here: it no
        // longer holds its spot (#373) and the job marks it Expired.
        if (countsAsExpired(reserva)) {
            await t.rollback();
            return res.status(400).json(RESERVATION_EXPIRED);
        }
        if (reserva.status !== 'Pending' && reserva.status !== 'Active') {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.RESERVATION_NOT_CANCELLABLE, message: `A reservation with status "${reserva.status}" cannot be cancelled` });
        }
        // #316: a Pending reservation was not paid, so it can be cancelled
        // while it waits for its payment, even after its entry time. A paid
        // one (Active) only before its entry time.
        const ahora = new Date();
        const yaEmpezo = new Date(reserva.startTime) <= ahora;
        if (reserva.status === 'Active' && yaEmpezo) {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.RESERVATION_ALREADY_STARTED, message: 'This reservation has already started and cannot be cancelled' });
        }

        // #373: a Cancelled reservation no longer holds its spot, so its
        // hours are free again with this change alone: no spot or counter of
        // the zone is changed
        // #391: the moment of the cancellation and of its refunds
        await reserva.update({ status: 'Cancelled', cancelledAt: ahora }, { transaction: t });
        // Before the entry, what was paid is refunded: the initial payment and
        // any extension paid in advance (HU-27 AC-14, HU-28). A balance only
        // exists after the stay ends, so there is none here.
        const reembolsables = reserva.payments.filter((p) => ['initial', 'extension'].includes(p.type) && p.paymentStatus === 'Paid');
        for (const pago of reembolsables) {
            await pago.update({ paymentStatus: 'Refunded', refundedAt: ahora }, { transaction: t });
        }
        await t.commit();
        return res.status(200).json({ message: 'Reservation cancelled successfully' });
    } catch (error) {
        await safeRollback(t);
        next(error);
    }
}

// HU-27: Finish an open stay (AC-05 to AC-09)
async function terminar(req, res, next) {
    const t = await sequelize.transaction();
    try {
        const { id } = req.params;
        const userId = req.usuario.id;
        const expectedHours = req.body?.expectedHours;

        // Locked like in cancelar: two finish requests at the same time would
        // otherwise both finish it and both create a balance
        const reserva = await Reserva.findOne({
            where: { id, userId },
            transaction: t,
            lock: t.LOCK.UPDATE,
        });
        if (!reserva) {
            await t.rollback();
            return res.status(404).json({ code: ErrorCodes.RESERVATION_NOT_FOUND, message: 'Reservation not found' });
        }
        if (!reserva.openEnded) {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.NOT_AN_OPEN_STAY, message: 'Only a reservation without an exit time can be finished' });
        }
        if (reserva.status !== 'Active') {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.STAY_NOT_ACTIVE, message: `A stay with status "${reserva.status}" cannot be finished` });
        }
        const ahora = new Date();
        if (new Date(reserva.startTime) > ahora) {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.STAY_NOT_STARTED, message: 'This stay has not started yet' });
        }

        // HU-28: what was paid before (the first hour, or more for a
        // reservation switched to an open stay) is subtracted from the charge
        const pagos = await Pago.findAll({ where: { reservationId: reserva.id }, transaction: t });
        const cobro = openStayCharge(reserva, ahora, paidBeforeBalance(reserva, pagos));
        // AC-06: the user confirmed the amount shown in the dialog. If another
        // hour started in the meantime, nothing is charged and the new amount
        // is sent back so it can be confirmed again.
        if (expectedHours !== undefined && expectedHours !== cobro.chargedHours) {
            await t.rollback();
            return res.status(409).json({
                code: ErrorCodes.STAY_AMOUNT_CHANGED,
                message: 'Another hour started while confirming. Please check the new amount',
                charge: { usedMinutes: cobro.usedMinutes, chargedHours: cobro.chargedHours, total: cobro.total, paid: cobro.paid, balance: cobro.balance },
            });
        }

        // AC-09: real exit time and Finished, in one transaction. #373: from
        // that exit time the spot is free again, with no other change.
        // #391: finishedAt is the moment it was finished
        await reserva.update({ endTime: cobro.endTime, status: 'Finished', finishedAt: ahora }, { transaction: t });

        // AC-07/AC-08: what was paid is subtracted; under one hour nothing is owed
        if (cobro.balance > 0) {
            await Pago.create({
                reservationId: reserva.id,
                amount: cobro.balance,
                paymentStatus: 'Pending',
                type: 'balance',
            }, { transaction: t });
        }

        await t.commit();
        return res.status(200).json({
            message: 'Stay finished successfully',
            charge: {
                endTime: cobro.endTime,
                usedMinutes: cobro.usedMinutes,
                chargedHours: cobro.chargedHours,
                total: cobro.total,
                paid: cobro.paid,
                balance: cobro.balance,
            },
        });
    } catch (error) {
        await safeRollback(t);
        next(error);
    }
}

// HU-28: Extend a stay. Either a later exit time, paid at that moment
// (AC-06), or a switch to an open stay, paid when it ends (AC-07).
// PATCH /api/reservations/:id/extend
// { fromEndTime, newEndTime, paymentMethod, cardLastFour } or { fromEndTime, openEnded: true }
async function ampliar(req, res, next) {
    const t = await sequelize.transaction();
    try {
        const { id } = req.params;
        const userId = req.usuario.id;
        const { fromEndTime, newEndTime, openEnded } = req.body;
        const aTiempoIndefinido = openEnded === true;

        // Locked: two extensions at the same time (double click, two tabs)
        // would otherwise both start from the same exit time and both be paid
        const reserva = await Reserva.findOne({
            where: { id, userId },
            transaction: t,
            lock: t.LOCK.UPDATE,
        });
        if (!reserva) {
            await t.rollback();
            return res.status(404).json({ code: ErrorCodes.RESERVATION_NOT_FOUND, message: 'Reservation not found' });
        }
        // AC-01: only a paid reservation that has not ended
        if (reserva.status !== 'Active') {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.STAY_NOT_ACTIVE, message: `A reservation with status "${reserva.status}" cannot be extended` });
        }
        if (reserva.openEnded) {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.ALREADY_OPEN_STAY, message: 'This reservation has no exit time; finish it when you leave' });
        }
        const ahora = new Date();
        const salidaActual = new Date(reserva.endTime);
        if (salidaActual <= ahora) {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.EXIT_TIME_PASSED, message: 'The exit time of this reservation has already passed' });
        }
        // The exit time the user saw. If it changed in the meantime (another
        // tab extended it), nothing is charged and the current one is sent back.
        if (new Date(fromEndTime).getTime() !== salidaActual.getTime()) {
            await t.rollback();
            return res.status(409).json({
                code: ErrorCodes.RESERVATION_CHANGED,
                message: 'This reservation changed while you were extending it. Please check it again',
                reservation: { endTime: reserva.endTime, openEnded: reserva.openEnded },
            });
        }

        const inicio = new Date(reserva.startTime);
        // AC-07: an open stay keeps entry + 24 h as its provisional exit time
        // (or the closing time of the zone, set below, HU-29)
        let salidaNueva = aTiempoIndefinido ? provisionalEndTime(inicio) : new Date(newEndTime);
        if (!aTiempoIndefinido && salidaNueva <= salidaActual) {
            await t.rollback();
            return res.status(400).json({ code: ErrorCodes.EXTENSION_NOT_LATER, message: 'The new exit time must be later than the current one' });
        }
        // AC-03: never more than 24 hours from the entry
        if (salidaNueva - inicio > STAY_MAX_MS) {
            await t.rollback();
            return res.status(400).json({ code: ErrorCodes.EXTENSION_TOO_LONG, message: 'The stay cannot last more than 24 hours from the entry' });
        }

        let cobro = null;
        if (!aTiempoIndefinido) {
            const errorMetodo = validarMetodoPago(req.body);
            if (errorMetodo) {
                await t.rollback();
                return res.status(errorMetodo.status).json(errorMetodo.body);
            }
        }

        // AC-04: the same vehicle cannot have another reservation in the
        // added time. The vehicle row is locked like when a reservation is
        // created, so a new reservation for it waits until this one ends.
        await Vehiculo.findOne({
            where: { id: reserva.vehicleId },
            paranoid: false,
            transaction: t,
            lock: t.LOCK.UPDATE,
        });

        // HU-29 (AC-05): in a zone that is not open 24 hours, the exit cannot
        // go past the closing time of the day of the entry, with the hours the
        // zone has now (decision 8), and a switch to an open stay ends at that
        // closing time. The zone is read after the lock of the vehicle, so the
        // overlap check below still sees a reservation another request has
        // just created for it.
        // #373: the zone is locked like in crear, so a new reservation for the
        // same spot and these hours waits until this extension ends (or the
        // other way around), and the spot check below stays true.
        const zona = await Zona.findByPk(reserva.zoneId, { include: [CON_HORARIO], transaction: t, lock: t.LOCK.UPDATE });
        if (!zona.open24h) {
            const cierre = latestExit(zona, inicio);
            if (aTiempoIndefinido && cierre) salidaNueva = cierre;
            if (!cierre || salidaNueva > cierre || salidaNueva <= salidaActual) {
                await t.rollback();
                return fueraDeHorario(res, hoursOfStart(zona, inicio));
            }
        }

        // #373: like in crear, a Pending one whose 15 minutes ended does not
        // count, even before the job marks it Expired
        const solapada = await Reserva.findOne({
            where: {
                id: { [Op.ne]: reserva.id },
                vehicleId: reserva.vehicleId,
                [Op.and]: [availability.holdsItsSpot(ahora)],
                startTime: { [Op.lt]: salidaNueva },
                endTime: { [Op.gt]: salidaActual },
            },
            transaction: t,
        });
        if (solapada) {
            await t.rollback();
            return res.status(409).json({ code: ErrorCodes.VEHICLE_RESERVATION_OVERLAP, message: 'This vehicle already has a reservation for that time range' });
        }

        // #373 (AC-05): a stay never changes spot, so its spot must be free
        // for the added time, with 10 minutes after it, also for an open stay
        // until its provisional exit time. If another reservation holds it,
        // nothing is charged and the answer says until when it is free.
        const siguiente = await availability.nextHolderOfSpot(reserva, salidaActual, salidaNueva, { transaction: t, now: ahora });
        if (siguiente) {
            await t.rollback();
            const libreHasta = availability.freeUntil(siguiente);
            return res.status(409).json({
                code: ErrorCodes.SPOT_RESERVED_LATER,
                message: `The spot of this stay has another reservation later. It is free until ${libreHasta.toISOString()}`,
                freeUntil: libreHasta,
            });
        }

        if (!aTiempoIndefinido) {
            // AC-06: the new exit time is saved only if the payment is approved
            if (esRechazado(req.body)) {
                await t.rollback();
                return res.status(402).json(RECHAZADO);
            }
            cobro = extensionCharge(reserva, salidaActual, salidaNueva);
            await Pago.create({
                reservationId: reserva.id,
                amount: cobro.amount,
                paymentStatus: 'Paid',
                paymentMethod: req.body.paymentMethod,
                cardLastFour: req.body.paymentMethod === 'card' ? req.body.cardLastFour : null,
                paidAt: new Date(),
                type: 'extension',
            }, { transaction: t });
        }

        // AC-05: the same spot, which the stay now holds until its new exit time
        await reserva.update({ endTime: salidaNueva, openEnded: aTiempoIndefinido }, { transaction: t });
        await t.commit();

        return res.status(200).json({
            message: aTiempoIndefinido ? 'The reservation is now an open stay' : 'Stay extended successfully',
            reservation: { id: reserva.id, endTime: aTiempoIndefinido ? null : salidaNueva, openEnded: aTiempoIndefinido },
            charge: cobro,
        });
    } catch (error) {
        await safeRollback(t);
        next(error);
    }
}

// #378: the filters of the history. Another status answered 200 with an
// empty list, as if the user had no reservations with it
const STATUS_FILTERS = ['All', ...Reserva.getAttributes().status.values];

// HU-18: View Booking History
async function misReservas(req, res, next) {
    try {
        const userId = req.usuario.id;
        const { status } = req.query;
        if (status !== undefined && !STATUS_FILTERS.includes(status)) {
            return res.status(400).json({
                code: ErrorCodes.VALIDATION_ERROR,
                errors: [{ path: 'status', msg: `status must be one of: ${STATUS_FILTERS.join(', ')}` }],
            });
        }

        const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
        const offset = (page - 1) * limit;

        const where = { userId };
        if (status && status !== 'All') {
            where.status = status;
        }

        const { count, rows } = await Reserva.findAndCountAll({
            where,
            order: [['startTime', 'DESC']],
            limit,
            offset,
            // With several payments per reservation the count must not
            // multiply the rows (one per payment)
            distinct: true,
            include: [
                // HU-29: the hours of the zone give the latest exit time
                { model: Zona, as: 'zone', attributes: ['id', 'name', 'address', 'open24h'], include: [CON_HORARIO] },
                // #428: with its type and its frame serial, since a bicycle has no plate
                { model: Vehiculo, as: 'vehicle', paranoid: false, attributes: ['id', 'plate', 'vehicleType', 'frameSerial', 'brand', 'model', 'color'] },
                { model: Pago, as: 'payments', attributes: ['amount', 'paymentStatus', 'type'] },
                CON_TIPO_DE_CUPO,
                CON_RESENA,
            ],
        });

        const ahora = new Date();
        // #375: one search for each stay that can still be extended
        const libresHasta = await Promise.all(rows.map((r) => cupoLibreHasta(r, ahora)));
        const reservations = rows.map((r, i) => {
            const pagoInicial = r.payments.find((p) => p.type === 'initial');
            const yaTienePago = pagoInicial && ['Paid', 'Refunded'].includes(pagoInicial.paymentStatus);
            // HU-28 AC-09: the initial payment plus its extensions
            const pagos = resumenPagos(r.payments);

            let amount;
            let amountType;
            let openStay = null;
            if (r.openEnded) {
                // HU-27 AC-13: the amount so far while it runs, never 24 hours
                openStay = resumenEstadiaAbierta(r, r.payments, ahora);
                amount = openStay.total;
                if (r.status === 'Active' && openStay.started) {
                    amountType = 'so_far';
                } else if (yaTienePago) {
                    amountType = 'paid';
                    // Before the entry (or cancelled), what it paid: the first
                    // hour, or more if it was switched to an open stay (HU-28)
                    if (r.status !== 'Finished') amount = Math.max(pagos.paidTotal, openStay.total);
                } else {
                    amountType = 'estimated';
                }
            } else if (yaTienePago) {
                amount = pagos.paidTotal;
                amountType = 'paid';
            } else {
                // #373: what the first payment will charge
                amount = firstPaymentAmount(r);
                amountType = 'estimated';
            }

            const sinSalidaAun = r.openEnded && r.status !== 'Finished';
            return {
                id: r.id,
                status: r.status,
                hasReview: Boolean(r.review),
                spotNumber: r.spotNumber,
                spotVehicleType: tipoDeCupo(r),
                startTime: r.startTime,
                endTime: sinSalidaAun ? null : r.endTime,
                // #347: the end of the 15 minutes to pay a Pending reservation,
                // so the list can hide "Pagar" and "Cancelar" when they end
                holdExpiresAt: r.holdExpiresAt,
                // #391: when it was created, cancelled or finished
                createdAt: r.created_at,
                cancelledAt: r.cancelledAt,
                finishedAt: r.finishedAt,
                openEnded: r.openEnded,
                latestEndTime: salidaMaxima(r),
                spotFreeUntil: libresHasta[i],
                openStay,
                zone: r.zone,
                vehicle: r.vehicle,
                amount,
                amountType,
                extensions: pagos.extensions,
                appliedHourlyRate: Number(r.appliedHourlyRate),
                paymentStatus: pagoInicial ? pagoInicial.paymentStatus : 'Pending',
            };
        });

        return res.status(200).json({
            reservations,
            pagination: {
                page,
                limit,
                total: count,
                totalPages: Math.ceil(count / limit),
            },
        });
    } catch (error) {
        next(error);
    }
}

module.exports = { crear, obtenerConfirmacion, cancelar, terminar, ampliar, misReservas };
