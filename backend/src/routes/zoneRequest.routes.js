const router = require('express').Router();
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');
const { zoneRequestLimiter } = require('../middlewares/rateLimit');
const { crearSolicitud, misSolicitudes } = require('../controllers/zoneRequest.controller');

// HU-33: a user, or a zone administrator who asks for one more zone, with a
// user session (#481). The super admin answers them in /admin/zone-requests.
const conSesionDeUsuario = [verificarToken, verificarRol('user', 'zone_admin'), verificarTipoSesion('user')];

router.post('/', conSesionDeUsuario, zoneRequestLimiter, crearSolicitud);
router.get('/mine', conSesionDeUsuario, misSolicitudes);

module.exports = router;
