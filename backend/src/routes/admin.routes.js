const router = require('express').Router();
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');
const { validarCambiarRol, validarCambiarEstado } = require('../middlewares/admin.validator');
const adminController = require('../controllers/admin.controller');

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

module.exports = router;
