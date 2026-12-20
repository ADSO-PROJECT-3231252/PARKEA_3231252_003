const { body, validationResult } = require('express-validator');
const ErrorCodes = require('../constants/errorCodes');
const { isTextOrMissing } = require('../utils/validation');

// HU-38 (#494): the email of the account to invite, with the rules of the
// sign-up, so any email that can have an account passes
const validarInvitacion = [
    body('email')
        .custom(isTextOrMissing).withMessage('Email must be text').bail()
        .trim()
        .notEmpty().withMessage('Email is required').bail()
        .isEmail().withMessage('Invalid email')
        .isLength({ max: 100 }).withMessage('Email must be at most 100 characters'),
    (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ code: ErrorCodes.VALIDATION_ERROR, errors: errors.array() });
        }
        next();
    },
];

module.exports = { validarInvitacion };
