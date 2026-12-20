const express = require('express');
const router = express.Router();
const { crearPago, pagarSaldo } = require('../controllers/pago.controller');
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');

// #316: only user accounts pay reservations; an administrator gets 403 FORBIDDEN_ROLE
// #481: a user, or a zone administrator, with a user session
const soloUsuarios = [verificarToken, verificarRol('user', 'zone_admin'), verificarTipoSesion('user')];

router.post('/:reservationId', soloUsuarios, crearPago);

// HU-27: pay the balance of a finished open stay
router.post('/:reservationId/balance', soloUsuarios, pagarSaldo);

module.exports = router;
