const router = require('express').Router();
const { verificarToken, verificarSesion } = require('../middlewares/auth.middleware');
const { changePasswordLimiter } = require('../middlewares/rateLimit');
const { validarEditarPerfil, validarCambiarPassword } = require('../middlewares/usuario.validator');
const { validateAcceptTerms } = require('../middlewares/auth.validator');
const usuarioController = require('../controllers/usuario.controller');

// GET /api/users/me — load my profile. #376: also before accepting the terms,
// like accepting them; every other route asks for them (verificarToken)
router.get('/me', verificarSesion, usuarioController.obtenerPerfil);
router.post('/me/terms', verificarSesion, validateAcceptTerms, usuarioController.aceptarTerminos);

router.put('/me', verificarToken, validarEditarPerfil, usuarioController.editarPerfil);
// The limit goes after the session check: it counts by account (#301)
router.put('/me/password', verificarToken, changePasswordLimiter, validarCambiarPassword, usuarioController.cambiarPassword);

module.exports = router;
