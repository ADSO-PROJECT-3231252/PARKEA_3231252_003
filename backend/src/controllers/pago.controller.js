const { Pago, Reserva, Zona, Usuario } = require('../models');
const { sequelize } = require('../models');
const ErrorCodes = require('../constants/errorCodes');
const { validarMetodoPago, esRechazado, RECHAZADO } = require('../utils/simulatedPayment');
const { countsAsExpired, RESERVATION_EXPIRED } = require('../utils/reservationHold');
const { firstPaymentAmount } = require('../utils/stayPricing');
const { safeRollback } = require('../utils/transaction');

// POST /api/payments/:reservationId
const crearPago = async (req, res, next) => {
  const { reservationId } = req.params;
  const { paymentMethod, cardLastFour } = req.body; // 'card' | 'pse', last 4 if card
  const usuarioId = req.usuario.id;

  const errorMetodo = validarMetodoPago(req.body);
  if (errorMetodo) {
    return res.status(errorMetodo.status).json(errorMetodo.body);
  }

  const t = await sequelize.transaction();
  try {
    // #348: the account is locked first, like in crear, and read again. A
    // payment that passed the deadline check could otherwise save the
    // reservation as Active after an admin changed the role or the status of
    // the account: the change saw a Pending reservation whose 15 minutes had
    // ended, which no longer counts. With this lock the change waits for the
    // payment and then sees the reservation Active (409), or the payment
    // waits for the change and answers 403. The order is account,
    // reservation and zone.
    const cuenta = await Usuario.findByPk(usuarioId, {
      attributes: ['id', 'isActive', 'roleId'],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!cuenta || !cuenta.isActive) {
      await t.rollback();
      return res.status(403).json({ code: ErrorCodes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' });
    }
    if (cuenta.roleId !== req.usuario.roleId) {
      await t.rollback();
      return res.status(403).json({ code: ErrorCodes.FORBIDDEN_ROLE, message: 'You do not have permission for this action' });
    }

    // #378: the reservation of another user gets the same 404 as
    // one that does not exist, like in reservations and vehicles, so the
    // answer never confirms that an id exists
    const reserva = await Reserva.findByPk(reservationId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!reserva || reserva.userId !== usuarioId) {
      await t.rollback();
      return res.status(404).json({ code: ErrorCodes.RESERVATION_NOT_FOUND, message: 'Reservation not found' });
    }
    // #373: the zone is locked after the reservation, like in ampliar, so a
    // new reservation or a lower capacity of the zone waits until this payment
    // ends. The deadline is checked after the lock, with the time of that
    // moment: a reservation saved while this payment waited already counted
    // this one as expired, so it must not be paid and take the spot back.
    await Zona.findByPk(reserva.zoneId, { transaction: t, lock: t.LOCK.UPDATE });

    // The deadline decides whether it can still be paid, even if the job has
    // not marked it Expired yet (HU-26, AC-06)
    if (countsAsExpired(reserva)) {
      await t.rollback();
      return res.status(400).json(RESERVATION_EXPIRED);
    }
    if (reserva.status !== 'Pending') {
      await t.rollback();
      return res.status(400).json({ code: ErrorCodes.RESERVATION_NOT_PENDING, message: 'This reservation is not pending payment' });
    }

    // Only the initial payment is unique: a balance or an extension may come later
    const pagoExistente = await Pago.findOne({ where: { reservationId, type: 'initial' }, transaction: t });
    if (pagoExistente) {
      await t.rollback();
      return res.status(400).json({ code: ErrorCodes.PAYMENT_ALREADY_EXISTS, message: 'This reservation already has a payment on record' });
    }

    if (esRechazado(req.body)) {
      await t.rollback();
      return res.status(402).json(RECHAZADO);
    }

    // HU-27 AC-03: an open stay is confirmed by paying its first hour
    // (#373: the same amount the confirmation and the list show)
    const amount = firstPaymentAmount(reserva);

    const pago = await Pago.create({
      reservationId: reserva.id,
      amount,
      paymentStatus: 'Paid',
      paymentMethod,
      cardLastFour: paymentMethod === 'card' ? cardLastFour : null,
      paidAt: new Date(),
      type: 'initial',
    }, { transaction: t });

    reserva.status = 'Active';
    reserva.holdExpiresAt = null;
    await reserva.save({ transaction: t });

    await t.commit();

    return res.status(201).json({ message: 'Payment approved', payment: pago });
  } catch (error) {
    await safeRollback(t);
    // #378: the central handler logs it with the method and the path
    return next(error);
  }
};

// POST /api/payments/:reservationId/balance — pay what an open stay still owes (HU-27, AC-07, AC-11)
const pagarSaldo = async (req, res, next) => {
  const { reservationId } = req.params;
  const { paymentMethod, cardLastFour } = req.body;
  const usuarioId = req.usuario.id;

  const errorMetodo = validarMetodoPago(req.body);
  if (errorMetodo) {
    return res.status(errorMetodo.status).json(errorMetodo.body);
  }

  const t = await sequelize.transaction();
  try {
    // Locked so that two payments of the same balance at the same time
    // cannot both be approved
    // #378: the reservation of another user gets the same 404 as
    // one that does not exist, like in reservations and vehicles, so the
    // answer never confirms that an id exists
    const reserva = await Reserva.findByPk(reservationId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!reserva || reserva.userId !== usuarioId) {
      await t.rollback();
      return res.status(404).json({ code: ErrorCodes.RESERVATION_NOT_FOUND, message: 'Reservation not found' });
    }

    const saldo = await Pago.findOne({
      where: { reservationId, type: 'balance', paymentStatus: 'Pending' },
      transaction: t,
    });
    if (!saldo) {
      await t.rollback();
      return res.status(400).json({ code: ErrorCodes.NO_PENDING_BALANCE, message: 'This reservation has no pending balance' });
    }

    if (esRechazado(req.body)) {
      await t.rollback();
      return res.status(402).json(RECHAZADO);
    }

    await saldo.update({
      paymentStatus: 'Paid',
      paymentMethod,
      cardLastFour: paymentMethod === 'card' ? cardLastFour : null,
      paidAt: new Date(),
    }, { transaction: t });

    await t.commit();

    return res.status(200).json({ message: 'Balance paid', payment: saldo });
  } catch (error) {
    await safeRollback(t);
    return next(error);
  }
};

module.exports = { crearPago, pagarSaldo };
