const router = require('express').Router();
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');
const zoneInvitations = require('../controllers/zoneAdminInvitation.controller');

// HU-38 (#494): the invitations to administer a zone that an account
// received, answered with a user session (#481), like a request to register
// a parking lot. A zone administrator can be invited to one more zone.
const conSesionDeUsuario = [verificarToken, verificarRol('user', 'zone_admin'), verificarTipoSesion('user')];

router.get('/', conSesionDeUsuario, zoneInvitations.listMine);
router.post('/:id/accept', conSesionDeUsuario, zoneInvitations.accept);
router.post('/:id/reject', conSesionDeUsuario, zoneInvitations.reject);

module.exports = router;
