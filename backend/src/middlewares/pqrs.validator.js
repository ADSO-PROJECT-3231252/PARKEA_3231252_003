const { body, query, param, validationResult } = require('express-validator');
const { TYPES, STATUSES } = require('../constants/pqrs');
const codes = require('../constants/errorCodes');

function check(req, res, next) {
    const result = validationResult(req);
    if (!result.isEmpty()) return res.status(400).json({ code: codes.VALIDATION_ERROR, errors: result.array() });
    return next();
}

const text = (field) => body(field).isString().bail().trim().notEmpty().bail();
const id = param('id').isString().bail().isUUID();
module.exports = {
    submission: [
        body('type').isString().bail().isIn(TYPES),
        text('subject').isLength({ max: 100 }),
        text('message').isLength({ max: 2000 }),
        body('zoneId').optional({ values: 'null' }).isString().bail().isUUID(),
        check,
    ],
    filter: [query('status').optional().isString().bail().isIn(STATUSES), check],
    review: [id, check],
    answer: [id, text('answer'), check],
};
