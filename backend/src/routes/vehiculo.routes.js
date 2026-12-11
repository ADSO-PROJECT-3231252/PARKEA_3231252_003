const router = require('express').Router();
const { body, query } = require('express-validator');
const { verificarToken, verificarRol, verificarTipoSesion } = require('../middlewares/auth.middleware');
const vehiculoController = require('../controllers/vehiculo.controller');
const { isTextOrMissing } = require('../utils/validation');
const { normalizeVehicleText, isValidVehicleText } = require('../utils/vehicleRules');
const { normalizePlate } = require('../utils/plateRules');
const { VEHICLE_TYPES } = require('../constants/vehicleTypes');
const { normalizeFrameSerial, isValidFrameSerial } = require('../utils/frameSerialRules');
const { brandsOf } = require('../constants/vehicleBrands');
const { findBrand, suggestBrands } = require('../utils/brandRules');

// #316: vehicles belong to user accounts; an administrator gets 403 FORBIDDEN_ROLE
// #481: a user, or a zone administrator, with a user session
const soloUsuarios = [verificarToken, verificarRol('user', 'zone_admin'), verificarTipoSesion('user')];

// The model, the color and the visual description, which a vehicle can
// change when it is edited (HU-12)
const validarDatosEditables = [
    body('model')
        .custom(isTextOrMissing).withMessage('Model must be text').bail()
        .trim()
        .notEmpty().withMessage('Model is required').bail()
        .custom(isValidVehicleText).withMessage('Model can only have letters, numbers, spaces, hyphens and periods, with at least one letter or number').bail()
        .customSanitizer(normalizeVehicleText)
        .isLength({ max: 50 }).withMessage('Model must be at most 50 characters'),
    body('color')
        .custom(isTextOrMissing).withMessage('Color must be text').bail()
        .trim()
        .notEmpty().withMessage('Color is required').bail()
        .custom(isValidVehicleText).withMessage('Color can only have letters, numbers, spaces, hyphens and periods, with at least one letter or number').bail()
        .customSanitizer(normalizeVehicleText)
        .isLength({ max: 30 }).withMessage('Color must be at most 30 characters'),
    body('visualDescription')
        .optional({ checkFalsy: true })
        .custom(isTextOrMissing).withMessage('Visual description must be text').bail()
        .trim()
        .isLength({ max: 255 }).withMessage('Visual description must be at most 255 characters'),
];

// #428: the optional serial of the frame of a bicycle. Empty or null is no
// serial: on an edit it removes the one saved, and when it is not sent the
// one saved is kept. Only a bicycle may have one: on a registration that is
// checked here with the type sent, and on an edit the controller checks it
// with the type saved (#429), so `onlyBicycle` is only for a registration.
function validarSerial({ onlyBicycle }) {
    let chain = body('frameSerial')
        .custom(isTextOrMissing).withMessage('Frame serial must be text').bail()
        .customSanitizer(normalizeFrameSerial);
    if (onlyBicycle) {
        chain = chain.custom((serial, { req }) => !serial || req.body.vehicleType === 'bicycle').withMessage('Only a bicycle has a frame serial').bail();
    }
    return chain
        .custom((serial) => !serial || isValidFrameSerial(serial))
        .withMessage('Frame serial can only have letters, numbers and hyphens, with at least one letter or number, and at most 30 characters');
}

// The type of a vehicle
const validarTipo = body('vehicleType')
    .custom(isTextOrMissing).withMessage('Vehicle type must be text').bail()
    .notEmpty().withMessage('Vehicle type is required')
    .isIn(VEHICLE_TYPES).withMessage('Invalid vehicle type');

// #428: without a plate, the visual description is how the attendant
// recognises a bicycle. It runs after the trim, so only spaces count as
// empty. On an edit the controller checks it with the type saved (#429).
const validarDescripcionBicicleta = body('visualDescription')
    .custom((description, { req }) => req.body.vehicleType !== 'bicycle' || !(description === undefined || description === null || description === ''))
    .withMessage('A bicycle needs a visual description');

// #429: the brand of a new vehicle is exactly one name of the list of its
// type. Another one gets the closest names of that list in the message. With
// a type that does not exist there is no list, and vehicleType reports it.
function brandOfType(brand, { req }) {
    const brands = brandsOf(req.body.vehicleType);
    if (brands.length === 0 || findBrand(brands, brand)) return true;

    const suggestions = suggestBrands(brands, brand);
    const hint = suggestions.length > 0 ? ` Did you mean ${suggestions.join(', ')}?` : '';
    throw new Error(`Brand must be one of the list of this vehicle type (GET /api/vehicles/brands?type=${req.body.vehicleType}).${hint}`);
}

// #428: a bicycle has no plate, and every other type must have one. Empty or
// null is no plate.
function plateOfType(plate, { req }) {
    if (req.body.vehicleType === 'bicycle') {
        if (plate) throw new Error('A bicycle has no plate');
        return true;
    }
    if (!plate) throw new Error('Plate is required');
    return true;
}

// POST /api/vehicles — register a vehicle (HU-10)
router.post(
    '/',
    soloUsuarios,
    [
        body('plate')
            .custom(isTextOrMissing).withMessage('Plate must be text').bail()
            // #427: "ght 42d" or "GHT-42D" is GHT42D, so the format check, the
            // duplicate check and the saved value all use the same plate
            .customSanitizer(normalizePlate)
            .custom(plateOfType),
        validarTipo,
        // #429: like the other texts, "Ｍａｚｄａ" written in full width or with
        // extra spaces is "Mazda"
        body('brand')
            .custom(isTextOrMissing).withMessage('Brand must be text').bail()
            .customSanitizer(normalizeVehicleText)
            .notEmpty().withMessage('Brand is required').bail()
            // Every name of the lists has 50 characters or less (the column is
            // VARCHAR(50)). The limit goes first, so a very long text never
            // reaches the search of close names, whose cost grows with it.
            .isLength({ max: 50 }).withMessage('Brand must be at most 50 characters').bail()
            .custom(brandOfType),
        ...validarDatosEditables,
        validarDescripcionBicicleta,
        validarSerial({ onlyBicycle: true }),
    ],
    vehiculoController.registrar
);

// GET /api/vehicles/brands?type= — #429: the brands of a vehicle type, with
// their aliases, for the combobox of the brand. Before /:id, which would take
// "brands" as an id.
router.get(
    '/brands',
    verificarToken,
    query('type')
        .custom(isTextOrMissing).withMessage('Vehicle type must be text').bail()
        .notEmpty().withMessage('Vehicle type is required').bail()
        .isIn(VEHICLE_TYPES).withMessage('Invalid vehicle type'),
    vehiculoController.listarMarcas
);

// GET /api/vehicles — list the authenticated user's vehicles
router.get('/', soloUsuarios, vehiculoController.misVehiculos);

// GET /api/vehicles/:id — single vehicle detail (prefills the edit form)
router.get('/:id', soloUsuarios, vehiculoController.obtenerVehiculo);

// PUT /api/vehicles/:id — edit the model, the color, the visual description
// and the frame serial (HU-12). #429: the type and the brand are fixed. They
// can be sent, as the form sends them, but the controller answers 400
// VEHICLE_FIELD_LOCKED when they are not the ones saved.
router.put(
    '/:id',
    soloUsuarios,
    [
        body('vehicleType').custom(isTextOrMissing).withMessage('Vehicle type must be text'),
        body('brand').custom(isTextOrMissing).withMessage('Brand must be text'),
        ...validarDatosEditables,
        validarSerial({ onlyBicycle: false }),
    ],
    vehiculoController.editar
);

// PATCH /api/vehicles/:id/default — set this vehicle as the default one
router.patch('/:id/default', soloUsuarios, vehiculoController.marcarPredeterminado);

// DELETE /api/vehicles/:id — delete a vehicle (blocked if it has an active reservation)
router.delete('/:id', soloUsuarios, vehiculoController.eliminar);

module.exports = router;
