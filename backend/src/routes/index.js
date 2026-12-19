const router = require('express').Router();

router.use('/auth', require('./auth.routes'));
router.use('/vehicles', require('./vehiculo.routes'));
router.use('/zones', require('./zona.routes'));
router.use('/reservations', require('./reserva.routes'));
router.use('/payments', require('./pago.routes'));
router.use('/users', require('./usuario.routes'));
router.use('/pqrs', require('./pqrs.routes'));
router.use('/zone-requests', require('./zoneRequest.routes'));
// HU-38 (#494): the invitations to administer a zone that an account received
router.use('/zone-invitations', require('./zoneInvitation.routes'));
router.use('/admin', require('./admin.routes'));
// HU-34: the panel of a zone administrator
router.use('/my-parking', require('./myParking.routes'));

module.exports = router;
