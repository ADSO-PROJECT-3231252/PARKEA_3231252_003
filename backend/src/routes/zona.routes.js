const express = require('express');
const router = express.Router();
const { verificarToken, verificarRol } = require('../middlewares/auth.middleware');
const { getZonas, getTodasLasZonas, createZona, updateZona, toggleZona, getZonaPorId, getDisponibilidadPorHoras } = require('../controllers/zona.controller');

router.get('/', getZonas);
// HU-32: a zone administrator gets and changes only their zones (the
// controller checks it); creating a zone stays for the admin
router.get('/all', verificarToken, verificarRol('admin', 'zone_admin'), getTodasLasZonas);
router.get('/:id', getZonaPorId);
// #375: public, the free spots of a zone for some hours
router.get('/:id/availability', getDisponibilidadPorHoras);
router.post('/', verificarToken, verificarRol('admin'), createZona);
router.put('/:id', verificarToken, verificarRol('admin', 'zone_admin'), updateZona);
router.patch('/:id/toggle', verificarToken, verificarRol('admin', 'zone_admin'), toggleZona);

module.exports = router;
