const router = require('express').Router();
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');
const { pqrsLimiter } = require('../middlewares/rateLimit');
const validate = require('../middlewares/pqrs.validator');
const pqrs = require('../controllers/pqrs.controller');

router.use(verificarToken, verificarRol('user', 'zone_admin'), verificarTipoSesion('user'));
router.post('/', pqrsLimiter, validate.submission, pqrs.create);
router.get('/mine', pqrs.mine);

module.exports = router;
