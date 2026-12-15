const express = require('express');
const router = express.Router();
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');
const { getZoneReviews } = require('../controllers/zoneReview.controller');
const { getZonas, getTodasLasZonas, createZona, updateZona, toggleZona, getZonaPorId, getDisponibilidadPorHoras } = require('../controllers/zona.controller');
const { subirFoto, quitarFoto, verFoto, verMiniatura } = require('../controllers/zonePhoto.controller');
const { zonePhotoLimiter } = require('../middlewares/rateLimit');

// #481: these roles, with an administrator session
const conSesionDeAdministrador = (...roles) => [verificarToken, verificarRol(...roles), verificarTipoSesion('admin')];

router.get('/', getZonas);
// HU-32: a zone administrator gets and changes only their zones (the
// controller checks it); creating a zone stays for the admin
router.get('/all', conSesionDeAdministrador('admin', 'zone_admin'), getTodasLasZonas);
router.get('/:id', getZonaPorId);
// #375: public, the free spots of a zone for some hours
router.get('/:id/availability', getDisponibilidadPorHoras);
// HU-36: public reviews and administrator replies for a zone.
router.get('/:id/reviews', getZoneReviews);
router.post('/', conSesionDeAdministrador('admin'), createZona);
router.put('/:id', conSesionDeAdministrador('admin', 'zone_admin'), updateZona);
router.patch('/:id/toggle', conSesionDeAdministrador('admin', 'zone_admin'), toggleZona);
// HU-35: the photo of a zone and its small version, public like the zone.
// Its administrator uploads it (app.js reads its body of up to 700 kB), and
// they or the super admin remove it.
router.get('/:id/photo', verFoto);
router.get('/:id/photo/thumbnail', verMiniatura);
router.put('/:id/photo', conSesionDeAdministrador('zone_admin'), zonePhotoLimiter, subirFoto);
router.delete('/:id/photo', conSesionDeAdministrador('admin', 'zone_admin'), quitarFoto);

module.exports = router;
