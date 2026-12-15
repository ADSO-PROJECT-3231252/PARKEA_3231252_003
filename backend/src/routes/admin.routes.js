const router = require('express').Router();
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');
const { validarCambiarRol, validarCambiarEstado } = require('../middlewares/admin.validator');
const adminController = require('../controllers/admin.controller');
const { verFotoDeSolicitud, verMiniaturaDeSolicitud } = require('../controllers/zonePhoto.controller');
const zoneRequestController = require('../controllers/zoneRequest.controller');

const pqrs = require('../controllers/pqrs.controller');
const validatePqrs = require('../middlewares/pqrs.validator');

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

// HU-33: the requests to register a parking lot
router.get('/zone-requests', zoneRequestController.listarSolicitudes);
// HU-35: the photo of a Pending request
router.get('/zone-requests/:id/photo', verFotoDeSolicitud);
router.get('/zone-requests/:id/photo/thumbnail', verMiniaturaDeSolicitud);
router.post('/zone-requests/:id/approve', zoneRequestController.aprobarSolicitud);
router.post('/zone-requests/:id/reject', zoneRequestController.rechazarSolicitud);

router.get('/pqrs', validatePqrs.filter, pqrs.inbox);
router.patch('/pqrs/:id/review', validatePqrs.review, pqrs.review);
router.patch('/pqrs/:id/answer', validatePqrs.answer, pqrs.answer);

module.exports = router;
