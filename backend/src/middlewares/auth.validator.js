const { body, validationResult } = require('express-validator');
const { requireAllowedName } = require('./allowedName');
const ErrorCodes = require('../constants/errorCodes');
const { isTextOrMissing } = require('../utils/validation');
const { normalizeName, isValidName, isValidPhone } = require('../utils/personRules');
const { TERMS_VERSION } = require('../constants/terms');

// #376: a person with TI (tarjeta de identidad) is a minor. From 16 years old
// a person in Colombia can have a driving licence, so TI stays, but Ley 1581
// (article 7) and Decreto 1377 de 2013 (article 12) only let the project
// process the data of a minor with the authorization of the legal
// representative: the person must declare it with a second checkbox. Only the
// value true counts, as with acceptTerms.
const guardianConsent = (isMinor) => body('guardianConsent')
    .custom((value, { req }) => !isMinor(req) || value === true)
    .withMessage('A minor needs the authorization of the legal representative');

// #376: the version of the terms that the web app showed. Required and
// checked as text here; requireCurrentTerms compares it with the current one.
const termsVersion = body('termsVersion')
    .custom(isTextOrMissing).withMessage('Terms version must be text').bail()
    .notEmpty().withMessage('Terms version is required');

// #376: the person read an old version of the terms (the page was open from
// before a new version), so the acceptance does not count: 409, and the web
// app shows the current text. This 409 says nothing about the accounts, so it
// tells the limit of sign-up conflicts (#383) not to count it.
function requireCurrentTerms(req, res, next) {
    if (req.body.termsVersion !== TERMS_VERSION) {
        res.locals.termsOutdated = true;
        return res.status(409).json({ code: ErrorCodes.TERMS_VERSION_OUTDATED, message: 'These terms are not the current version' });
    }
    next();
}

function sendValidationErrors(req, res, next) {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ code: ErrorCodes.VALIDATION_ERROR, errors: errors.array() });
    }
    next();
}

// The sign-up rules of the email and the password. The seeder of the primary
// administrator runs them too (#370), so the account it creates can always
// sign in and change its password with the screens of the app.
const registerEmail = body('email')
    .custom(isTextOrMissing).withMessage('Email must be text').bail()
    .trim()
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Invalid email')
    .isLength({ max: 100 }).withMessage('Email must be at most 100 characters');

const registerPassword = body('password')
    .custom(isTextOrMissing).withMessage('Password must be text').bail()
    .notEmpty().withMessage('Password is required')
    .isLength({ min: 8, max: 20 }).withMessage('Password must be between 8 and 20 characters')
    .matches(/[A-Z]/).withMessage('Password must include an uppercase letter')
    .matches(/[0-9]/).withMessage('Password must include a number')
    .matches(/[^A-Za-z0-9]/).withMessage('Password must include a special character');

const validateRegister = [
    requireAllowedName,
    body('fullName')
        .custom(isTextOrMissing).withMessage('Full name must be text').bail()
        .customSanitizer(normalizeName)
        .notEmpty().withMessage('Full name is required').bail()
        .custom(isValidName).withMessage('Full name must have 2 to 70 characters: letters joined by one space, hyphen or apostrophe'),
    registerEmail,
    registerPassword,
    body('confirmPassword')
        .custom((value, { req }) => value === req.body.password)
        .withMessage('Passwords do not match'),
    body('phone')
        .custom(isTextOrMissing).withMessage('Phone must be text').bail()
        .trim()
        .notEmpty().withMessage('Phone is required').bail()
        .custom(isValidPhone).withMessage('Phone must be a Colombian mobile number: 10 digits starting with 3'),
    body('documentType')
        .custom(isTextOrMissing).withMessage('Document type must be text').bail()
        .notEmpty().withMessage('Document type is required')
        .isIn(['CC', 'TI', 'CE', 'PASSPORT']).withMessage('Invalid document type'),
    body('documentNumber')
        .custom(isTextOrMissing).withMessage('Document number must be text').bail()
        .trim()
        .notEmpty().withMessage('Document number is required')
        .isAlphanumeric().withMessage('Document number must contain only letters and numbers')
        .isLength({ max: 15 }).withMessage('Document number must be at most 15 characters'),
    // #376: the checkbox of the terms, which also declares that the person is
    // of age. Only the value true counts (never "true", 1 or a missing field):
    // silence is not an authorization (Decreto 1377 de 2013, article 7)
    body('acceptTerms')
        .custom((value) => value === true).withMessage('The terms and the personal data policy must be accepted'),
    guardianConsent((req) => req.body.documentType === 'TI'),
    termsVersion,
    sendValidationErrors,
    requireCurrentTerms,
];

// #376: POST /users/me/terms. The document of the account comes from the
// database (verificarSesion puts it in req.usuario), not from the body
const validateAcceptTerms = [
    termsVersion,
    guardianConsent((req) => req.usuario.documentType === 'TI'),
    sendValidationErrors,
    requireCurrentTerms,
];

const validateLogin = [
    body('email')
        .custom(isTextOrMissing).withMessage('Email must be text').bail()
        .trim()
        .notEmpty().withMessage('Email is required')
        .isEmail().withMessage('Invalid email'),
    body('password')
        .custom(isTextOrMissing).withMessage('Password must be text').bail()
        .notEmpty().withMessage('Password is required'),
    (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ code: ErrorCodes.VALIDATION_ERROR, errors: errors.array() });
        }
        next();
    },
];

module.exports = { validateRegister, validateLogin, validateAcceptTerms, registerEmail, registerPassword };
