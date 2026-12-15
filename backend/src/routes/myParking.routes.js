const router = require('express').Router();
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');
const { resumen, reservasDeHoy } = require('../controllers/myParking.controller');
const { replyToReview } = require('../controllers/zoneReview.controller');

// HU-34: "Mi parqueadero", only for a zone administrator with an
// administrator session (#481). A zone administrator with a user session
// gets WRONG_SESSION, so the web app opens the administrator login; the super
// admin and a user get FORBIDDEN_ROLE.
router.use(verificarToken, verificarRol('zone_admin'), verificarTipoSesion('admin'));

router.get('/zones/:id/summary', resumen);
router.get('/zones/:id/reservations', reservasDeHoy);

// HU-36: reply once to a review of a managed zone.
router.post('/reviews/:reviewId/reply', replyToReview);

module.exports = router;
