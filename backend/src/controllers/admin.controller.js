const { Usuario, Rol, Zona, Reserva, Pago, AdminActionLog, ZoneAdmin, sequelize } = require('../models');
const { Op } = require('sequelize');
const ErrorCodes = require('../constants/errorCodes');
const { colombiaDay } = require('../utils/zoneHours');
const { safeRollback } = require('../utils/transaction');
const { withVehicleTypes } = require('../services/zoneVehicleTypes');
const { hasOpenReservationsOrBalance } = require('../services/accountOpenItems');

const RANGOS_VALIDOS = ['today', 'week', 'month'];

const DAY_MS = 24 * 60 * 60 * 1000;

// HU-22 AC-03: every range ends now and starts at midnight in Colombia
// (12:00 a. m.), counting back whole days: "today" is Hoy, "week" is the last
// 7 days (today and the 6 before) and "month" is the last 30 days (today and
// the 29 before). They are rolling days, not the calendar week or month.
// Colombia has no daylight saving time, so subtracting days of 24 hours always
// lands on midnight, and the start does not depend on the time zone of the
// server.
const DIAS_ANTERIORES = { today: 0, week: 6, month: 29 };

function getRangoFecha(range, ahora = new Date()) {
  if (!Object.hasOwn(DIAS_ANTERIORES, range)) throw new Error(`Unknown range: ${range}`);
  const inicio = new Date(colombiaDay(ahora).midnight - DIAS_ANTERIORES[range] * DAY_MS);
  return { inicio, fin: ahora };
}

// A date as MySQL DATETIME text in UTC ('2026-11-10 05:00:00')
function toUtcText(date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

// GET /api/admin/dashboard?range=today|week|month
async function getDashboard(req, res, next) {
  try {
    const range = req.query.range || 'today';
    if (!RANGOS_VALIDOS.includes(range)) {
      return res.status(400).json({ code: ErrorCodes.INVALID_RANGE, message: 'range must be one of: today, week, month' });
    }
    const { inicio, fin } = getRangoFecha(range);

    const [activeReservations, activeZones, registeredUsers, revenueResult] = await Promise.all([
      // HU-22 AC-03 and AC-04 (#377): the reservations whose time crosses the
      // range, the ones running (Active) and the ones already used (Finished).
      // Only Active counted the ones still running now, so a stay that ended
      // 3 days ago was not in the last 7 days, while its payment was in the
      // revenue. A Pending hold, or a Cancelled or Expired reservation, never
      // counts. An open stay keeps entry + 24 h as its endTime until it ends
      // (HU-27), so it also crosses the range while it runs.
      Reserva.count({
        where: {
          status: { [Op.in]: ['Active', 'Finished'] },
          startTime: { [Op.lte]: fin },
          endTime: { [Op.gte]: inicio },
        },
      }),
      // Active zones is a current-state snapshot: the system doesn't keep a
      // history of when a zone was activated/deactivated, so this can't be
      // meaningfully scoped to the selected range
      Zona.count({ where: { isActive: true } }),
      // Registered users (AC-04) is the total headcount, like activeZones --
      // a current-state snapshot, not new signups within the selected range.
      // Deactivated accounts are included on purpose: this is a volume metric,
      // unlike activeZones (explicit team decision).
      Usuario.count(),
      Pago.sum('amount', {
        where: { paymentStatus: 'Paid', paidAt: { [Op.between]: [inicio, fin] } },
      }),
    ]);

    return res.status(200).json({
      metrics: {
        activeReservations,
        revenue: revenueResult || 0,
        activeZones,
        registeredUsers,
      },
      range,
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/dashboard/reservations-by-zone?range=today|week|month
async function getReservasPorZona(req, res, next) {
  try {
    const range = req.query.range || 'today';
    if (!RANGOS_VALIDOS.includes(range)) {
      return res.status(400).json({ code: ErrorCodes.INVALID_RANGE, message: 'range must be one of: today, week, month' });
    }
    const { inicio, fin } = getRangoFecha(range);

    // HU-22 AC-05 (#501): use the same states and inclusive overlap as activeReservations.
    const zonas = await Zona.findAll({
      where: { isActive: true },
      attributes: [
        'id',
        'name',
        [
          sequelize.literal(`(
            SELECT COUNT(*) FROM reservations AS r
                WHERE r.zone_id = \`Zona\`.\`id\`
                  AND r.status IN ('Active', 'Finished')
                  AND r.start_time <= :fin
                  AND r.end_time >= :inicio
            )`),
          'reservationCount',
        ],
      ],
      // A raw query writes its dates in the time zone of the server, but the
      // database keeps UTC (Sequelize writes UTC in a where), so they go as UTC
      replacements: { inicio: toUtcText(inicio), fin: toUtcText(fin) },
    });

    const result = zonas.map((z) => ({
      zoneId: z.id,
      zoneName: z.name,
      reservationCount: Number(z.get('reservationCount')),
    }));

    return res.status(200).json({ reservationsByZone: result, range });
  } catch (error) {
    next(error);
  }
}

// #373: the active zones and the spots free now of each one, read in one
// transaction so both reads see the same moment (REPEATABLE READ): a capacity
// changed between them would give a negative occupancy or a wrong alert.
// HU-31: with the vehicle types each zone accepts (withVehicleTypes).
function zonasActivasConLibres() {
  return sequelize.transaction(async (transaction) => withVehicleTypes(
    await Zona.findAll({ where: { isActive: true }, attributes: ['id', 'name'], transaction }),
    { transaction },
  ));
}

// GET /api/admin/dashboard/occupancy
// #373: the occupied spots of each zone are the ones not free now, that is,
// totalSlots minus availableSlots, in one query for all. HU-31 (AC-14): the
// spots of every type the zone accepts, and each type on its own.
async function getOcupacionPorZona(req, res, next) {
  try {
    const zonas = await zonasActivasConLibres();
    const ocupacion = zonas.map((z) => ({
      zoneId: z.id,
      zoneName: z.name,
      totalSlots: z.get('totalSlots'),
      occupiedSlots: z.get('totalSlots') - z.get('availableSlots'),
      vehicleTypes: z.get('vehicleTypes').map((tipo) => ({
        vehicleType: tipo.vehicleType,
        totalSlots: tipo.totalSlots,
        occupiedSlots: tipo.totalSlots - tipo.availableSlots,
      })),
    }));
    return res.status(200).json({ occupancy: ocupacion });
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/dashboard/payments-status?range=today|week|month
async function getEstadoPagos(req, res, next) {
  try {
    const range = req.query.range || 'today';
    if (!RANGOS_VALIDOS.includes(range)) {
      return res.status(400).json({ code: ErrorCodes.INVALID_RANGE, message: 'range must be one of: today, week, month' });
    }
    const { inicio, fin } = getRangoFecha(range);

    const resultados = await Pago.findAll({
      attributes: ['paymentStatus', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      where: { created_at: { [Op.between]: [inicio, fin] } },
      group: ['paymentStatus'],
    });
    const resumen = resultados.reduce((acc, r) => {
      acc[r.paymentStatus] = Number(r.get('count'));
      return acc;
    }, { Pending: 0, Paid: 0, Cancelled: 0, Refunded: 0 });

    return res.status(200).json({ paymentStatus: resumen, range });
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/dashboard/recent-payments
async function getPagosRecientes(req, res, next) {
  try {
    const pagos = await Pago.findAll({
      order: [['created_at', 'DESC']],
      limit: 5,
      include: [{
        model: Reserva,
        as: 'reservation',
        include: [
          { model: Zona, as: 'zone', attributes: ['name'] },
          { model: Usuario, as: 'user', attributes: ['fullName'] },
        ],
      }],
    });
    return res.status(200).json({ recentPayments: pagos });
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/dashboard/alerts
async function getAlertas(req, res, next) {
  try {
    // #373: a zone is full when none of its spots is free now. HU-31
    // (AC-14): one alert for each type it accepts with no spot free, which
    // says the type
    const zonas = await zonasActivasConLibres();
    const alerts = zonas.flatMap((z) => z.get('vehicleTypes')
      .filter((tipo) => tipo.availableSlots === 0)
      .map((tipo) => ({
        type: 'zone_full',
        severity: 'warning',
        zoneId: z.id,
        zoneName: z.name,
        vehicleType: tipo.vehicleType,
      })));

    return res.status(200).json({ alerts });
  } catch (error) {
    next(error);
  }
}

const ROLES = ['admin', 'zone_admin', 'user'];

// GET /api/admin/users?search=&role=&status=&page=&limit=
async function getUsuarios(req, res, next) {
  try {
    const { search, role, status } = req.query;
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
    const offset = (page - 1) * limit;

    const where = {};

    if (search) {
      const escapedSearch = String(search).replace(/[\\%_]/g, '\\$&');
      const pattern = `%${escapedSearch}%`;

      where[Op.or] = [
        { fullName: { [Op.like]: pattern } },
        { email: { [Op.like]: pattern } },
        { documentNumber: { [Op.like]: pattern } },
      ];
    }

    if (status === 'active') where.isActive = true;
    if (status === 'inactive') where.isActive = false;

    // HU-32: the three roles. Another value is left out, like another status.
    const include = [{ model: Rol, as: 'role' }];
    if (ROLES.includes(role)) {
      include[0].where = { name: role };
    }

    const { count, rows } = await Usuario.findAndCountAll({
      where,
      include,
      // Never expose the password hash in this list
      attributes: { exclude: ['password'] },
      limit,
      offset,
      order: [['created_at', 'DESC']],
    });

    // Reservation count per listed user (AC-03)
    const userIds = rows.map((u) => u.id);
    const conteos = userIds.length
      ? await Reserva.findAll({
          attributes: ['userId', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
          where: { userId: userIds },
          group: ['userId'],
        })
      : [];
    const conteoPorUsuario = conteos.reduce((acc, r) => {
      acc[r.userId] = Number(r.get('count'));
      return acc;
    }, {});

    const users = rows.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      emailVerified: Boolean(u.emailVerifiedAt),
      documentNumber: u.documentNumber,
      role: u.role.name,
      isActive: u.isActive,
      isPrimaryAdmin: u.isPrimaryAdmin,
      createdAt: u.created_at,
      reservationCount: conteoPorUsuario[u.id] || 0,
    }));

    const [total, activos, inactivos, admins] = await Promise.all([
      Usuario.count(),
      Usuario.count({ where: { isActive: true } }),
      Usuario.count({ where: { isActive: false } }),
      Usuario.count({ include: [{ model: Rol, as: 'role', where: { name: 'admin' } }] }),
    ]);

    return res.status(200).json({
      users,
      summary: { total, active: activos, inactive: inactivos, admins },
      pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/users/logs — most recent admin actions (AC-14)
async function getRegistroDeCambios(req, res, next) {
  try {
    const logs = await AdminActionLog.findAll({
      order: [['created_at', 'DESC']],
      limit: 10,
      include: [
        { model: Usuario, as: 'admin', attributes: ['fullName'] },
        { model: Usuario, as: 'targetUser', attributes: ['fullName'] },
        // HU-32: some actions also point to a zone, and some only to a zone
        { model: Zona, as: 'targetZone', attributes: ['name'] },
      ],
    });
    return res.status(200).json({ logs });
  } catch (error) {
    next(error);
  }
}

// #348: locks the accounts of the administrator who asks and of the one that
// changes, as the first reads of the transaction and always in the order of
// their id. Two administrators who change each other at the same moment then
// wait for each other instead of a deadlock: without it, each one locked the
// account it changed, and the line of the log (admin_id is a foreign key)
// waited for the account of its administrator, locked by the other request.
// Only the rows of users are locked: reading the role with them (include)
// would lock its row in roles too, and every change and sign-up of that
// role would wait. Like crear, the reservation of a user waits here too.
async function bloquearCuentas(solicitanteId, id, t) {
  const cuentas = {};
  for (const cuentaId of [solicitanteId, id].sort()) {
    cuentas[cuentaId] = await Usuario.findByPk(cuentaId, {
      attributes: ['id', 'isActive', 'isPrimaryAdmin', 'roleId'],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
  }
  return { solicitante: cuentas[solicitanteId], usuario: cuentas[id] };
}

// #348: the session was checked when the request arrived, but the other
// administrator may have deactivated this one or removed their role while
// this request waited at the lock. The answer is the one of the session check.
function solicitanteSinPermiso(req, solicitante) {
  if (!solicitante || !solicitante.isActive) {
    return { code: ErrorCodes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' };
  }
  if (solicitante.roleId !== req.usuario.roleId) {
    return { code: ErrorCodes.FORBIDDEN_ROLE, message: 'You do not have permission for this action' };
  }
  return null;
}

// #348 (decision of #316): an account with a Pending or Active reservation or
// a balance to pay cannot change its role or be deactivated, because then
// nobody could pay, cancel or finish them
const RESERVAS_ABIERTAS = {
  code: ErrorCodes.USER_HAS_OPEN_RESERVATIONS,
  message: 'This account has pending or active reservations or a balance to pay. Wait until they are resolved to change its role or deactivate it',
};

// HU-23: the system always keeps at least one active administrator
async function quedaSinAdministradores(t) {
  const admins = await Usuario.count({
    where: { isActive: true },
    include: [{ model: Rol, as: 'role', where: { name: 'admin' } }],
    transaction: t,
  });
  return admins <= 1;
}

const MIN_UN_ADMIN = { code: ErrorCodes.MIN_ONE_ADMIN_REQUIRED, message: 'The system must always keep at least one active administrator' };

const SOLO_A_USUARIO = { code: ErrorCodes.ZONE_ADMIN_ONLY_TO_USER, message: 'A zone administrator can only go back to the user role' };

// HU-32 (AC-11, AC-12): the zone administrator leaves all their zones and goes
// back to user, in the transaction of cambiarRol, after the lock of their
// account. The zones stay as they are: a zone without administrators left
// belongs to the platform again. The change of role and each zone they leave
// go to the change log.
async function dejarDeAdministrarZonas(usuario, roles, solicitanteId, t) {
  const filas = await ZoneAdmin.findAll({ where: { userId: usuario.id }, attributes: ['id', 'zoneId'], transaction: t });
  if (filas.length > 0) {
    await ZoneAdmin.destroy({ where: { id: filas.map((fila) => fila.id) }, transaction: t });
  }
  await usuario.update({ roleId: roles.find((r) => r.name === 'user').id }, { transaction: t });
  await AdminActionLog.bulkCreate([
    { adminId: solicitanteId, targetUserId: usuario.id, action: 'role_changed', details: 'Role changed from "zone_admin" to "user"' },
    ...filas.map((fila) => ({
      adminId: solicitanteId,
      targetUserId: usuario.id,
      targetZoneId: fila.zoneId,
      action: 'zone_admin_removed',
      details: 'Removed as zone administrator when the role changed to "user"',
    })),
  ], { transaction: t });
}

// PATCH /api/admin/users/:id/role
async function cambiarRol(req, res, next) {
  const t = await sequelize.transaction();
  try {
    const { id } = req.params;
    // 'admin' | 'user'. HU-32: nobody becomes a zone administrator here, only
    // through an approved request (admin.validator.js refuses zone_admin)
    const { role } = req.body;
    const solicitanteId = req.usuario.id;

    if (id === solicitanteId) {
      await t.rollback();
      return res.status(403).json({ code: ErrorCodes.CANNOT_MODIFY_SELF, message: 'You cannot change your own role' });
    }

    const { solicitante, usuario } = await bloquearCuentas(solicitanteId, id, t);

    const sinPermiso = solicitanteSinPermiso(req, solicitante);
    if (sinPermiso) {
      await t.rollback();
      return res.status(403).json(sinPermiso);
    }
    if (!usuario) {
      await t.rollback();
      return res.status(404).json({ code: ErrorCodes.USER_NOT_FOUND, message: 'User not found' });
    }
    if (usuario.isPrimaryAdmin) {
      await t.rollback();
      return res.status(403).json({ code: ErrorCodes.PRIMARY_ADMIN_PROTECTED, message: 'The primary administrator role cannot be changed' });
    }

    // After the locks, so these plain reads see what the other requests saved
    const roles = await Rol.findAll({ attributes: ['id', 'name'], transaction: t });
    const rolAnterior = roles.find((r) => r.id === usuario.roleId)?.name;

    if (rolAnterior === role) {
      await t.commit();
      return res.status(200).json({ message: 'Role updated successfully' });
    }

    // HU-32 (AC-11): a zone administrator only goes back to user. They keep
    // everything they have as a user, so their open reservations and their
    // balance do not stop it (#348 does not apply).
    if (rolAnterior === 'zone_admin') {
      if (role !== 'user') {
        await t.rollback();
        return res.status(400).json(SOLO_A_USUARIO);
      }
      await dejarDeAdministrarZonas(usuario, roles, solicitanteId, t);
      await t.commit();
      return res.status(200).json({ message: 'Role updated successfully' });
    }

    if (await hasOpenReservationsOrBalance(id, { transaction: t })) {
      await t.rollback();
      return res.status(409).json(RESERVAS_ABIERTAS);
    }

    if (rolAnterior === 'admin' && role === 'user' && await quedaSinAdministradores(t)) {
      await t.rollback();
      return res.status(400).json(MIN_UN_ADMIN);
    }

    const nuevoRol = roles.find((r) => r.name === role);
    if (!nuevoRol) {
      await t.rollback();
      return res.status(400).json({ code: ErrorCodes.INVALID_ROLE, message: 'Invalid role' });
    }

    await usuario.update({ roleId: nuevoRol.id }, { transaction: t });

    await AdminActionLog.create({
      adminId: solicitanteId,
      targetUserId: id,
      action: 'role_changed',
      details: `Role changed from "${rolAnterior}" to "${role}"`,
    }, { transaction: t });

    await t.commit();

    return res.status(200).json({ message: 'Role updated successfully' });
  } catch (error) {
    await safeRollback(t);
    next(error);
  }
}

// PATCH /api/admin/users/:id/status
async function cambiarEstado(req, res, next) {
  const t = await sequelize.transaction();
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    const solicitanteId = req.usuario.id;

    if (id === solicitanteId) {
      await t.rollback();
      return res.status(403).json({ code: ErrorCodes.CANNOT_MODIFY_SELF, message: 'You cannot deactivate your own account' });
    }

    const { solicitante, usuario } = await bloquearCuentas(solicitanteId, id, t);

    const sinPermiso = solicitanteSinPermiso(req, solicitante);
    if (sinPermiso) {
      await t.rollback();
      return res.status(403).json(sinPermiso);
    }
    if (!usuario) {
      await t.rollback();
      return res.status(404).json({ code: ErrorCodes.USER_NOT_FOUND, message: 'User not found' });
    }
    if (usuario.isPrimaryAdmin) {
      await t.rollback();
      return res.status(403).json({ code: ErrorCodes.PRIMARY_ADMIN_PROTECTED, message: 'The primary administrator cannot be deactivated' });
    }

    if (usuario.isActive === isActive) {
      await t.commit();
      return res.status(200).json({ message: 'Status updated successfully' });
    }

    // Activating an account is never blocked
    if (isActive === false) {
      if (await hasOpenReservationsOrBalance(id, { transaction: t })) {
        await t.rollback();
        return res.status(409).json(RESERVAS_ABIERTAS);
      }

      // After the locks, so this plain read sees what the other requests saved
      const rol = await Rol.findByPk(usuario.roleId, { attributes: ['name'], transaction: t });
      if (rol?.name === 'admin' && await quedaSinAdministradores(t)) {
        await t.rollback();
        return res.status(400).json(MIN_UN_ADMIN);
      }
    }

    await usuario.update({ isActive }, { transaction: t });

    await AdminActionLog.create({
      adminId: solicitanteId,
      targetUserId: id,
      action: 'status_changed',
      details: `Status changed to ${isActive ? 'active' : 'inactive'}`,
    }, { transaction: t });

    await t.commit();

    return res.status(200).json({ message: 'Status updated successfully' });
  } catch (error) {
    await safeRollback(t);
    next(error);
  }
}

module.exports = {
  getDashboard,
  getReservasPorZona,
  getOcupacionPorZona,
  getEstadoPagos,
  getPagosRecientes,
  getAlertas,
  getUsuarios,
  getRegistroDeCambios,
  cambiarRol,
  cambiarEstado,
  // getRangoFecha is exported only so the tests can call it without a database
  getRangoFecha,
};
