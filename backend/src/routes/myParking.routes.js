const router = require('express').Router();
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');
const { resumen, reservasDeHoy } = require('../controllers/myParking.controller');
const { replyToReview } = require('../controllers/zoneReview.controller');
const { zoneInvitationLimiter } = require('../middlewares/rateLimit');
const { validarInvitacion } = require('../middlewares/zoneInvitation.validator');
const zoneInvitations = require('../controllers/zoneAdminInvitation.controller');

// HU-34: "Mi parqueadero", only for a zone administrator with an
// administrator session (#481). A zone administrator with a user session
// gets WRONG_SESSION, so the web app opens the administrator login; the super
// admin and a user get FORBIDDEN_ROLE.
router.use(verificarToken, verificarRol('zone_admin'), verificarTipoSesion('admin'));

router.get('/zones/:id/summary', resumen);
router.get('/zones/:id/reservations', reservasDeHoy);

// HU-36: reply once to a review of a managed zone.
router.post('/reviews/:reviewId/reply', replyToReview);

// HU-38 (#494): "Administradores" of one of their zones, and invite an
// account to administer it. The super admin approves it after the account
// accepts.
router.get('/zones/:id/admins', zoneInvitations.listForZoneAdmin);
router.post('/zones/:id/invitations', zoneInvitationLimiter, validarInvitacion, zoneInvitations.invite);

module.exports = router;
