const router = require('express').Router();
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');
const { validarCambiarRol, validarCambiarEstado } = require('../middlewares/admin.validator');
const pqrs = require('../controllers/pqrs.controller');
const validatePqrs = require('../middlewares/pqrs.validator');

const adminController = require('../controllers/admin.controller');
const { verFotoDeSolicitud, verMiniaturaDeSolicitud } = require('../controllers/zonePhoto.controller');
const zoneRequestController = require('../controllers/zoneRequest.controller');
const { hideReview } = require('../controllers/zoneReview.controller');
const { zoneInvitationLimiter } = require('../middlewares/rateLimit');
const { validarInvitacion } = require('../middlewares/zoneInvitation.validator');
const zoneInvitations = require('../controllers/zoneAdminInvitation.controller');

// #481: with an administrator session
router.use(verificarToken, verificarRol('admin'), verificarTipoSesion('admin'));

router.get('/dashboard', adminController.getDashboard);
router.get('/dashboard/reservations-by-zone', adminController.getReservasPorZona);
router.get('/dashboard/occupancy', adminController.getOcupacionPorZona);
router.get('/dashboard/payments-status', adminController.getEstadoPagos);
router.get('/dashboard/recent-payments', adminController.getPagosRecientes);
router.get('/dashboard/alerts', adminController.getAlertas);

router.get('/users', adminController.getUsuarios);
router.get('/users/logs', adminController.getRegistroDeCambios);
router.patch('/users/:id/role', validarCambiarRol, adminController.cambiarRol);
router.patch('/users/:id/status', validarCambiarEstado, adminController.cambiarEstado);

// HU-37: the inbox of the PQRS
router.get('/pqrs', validatePqrs.filter, pqrs.inbox);
router.patch('/pqrs/:id/review', validatePqrs.review, pqrs.review);
router.patch('/pqrs/:id/answer', validatePqrs.answer, pqrs.answer);

// HU-33: the requests to register a parking lot
router.get('/zone-requests', zoneRequestController.listarSolicitudes);
// HU-35: the photo of a Pending request
router.get('/zone-requests/:id/photo', verFotoDeSolicitud);
router.get('/zone-requests/:id/photo/thumbnail', verMiniaturaDeSolicitud);
router.post('/zone-requests/:id/approve', zoneRequestController.aprobarSolicitud);
router.post('/zone-requests/:id/reject', zoneRequestController.rechazarSolicitud);

// HU-36: hide a review and record the moderation action.
router.patch('/reviews/:reviewId/hide', hideReview);

// HU-38 (#494): the administrators and open invitations of a zone, and
// invite an account to administer it (it only has to accept)
router.get('/zones/:id/admins', zoneInvitations.listForAdmin);
router.post('/zones/:id/invitations', zoneInvitationLimiter, validarInvitacion, zoneInvitations.invite);
// AC-05: only the super admin removes an administrator from one zone
router.delete('/zones/:zoneId/admins/:userId', zoneInvitations.removeAdministrator);
// HU-38 (#494) AC-03: "Unirse a una zona" in "Solicitudes", the invitations
// of a zone administrator that the account accepted
router.get('/zone-invitations', zoneInvitations.listToReview);
router.post('/zone-invitations/:id/approve', zoneInvitations.approve);
router.post('/zone-invitations/:id/reject', zoneInvitations.deny);

module.exports = router;
