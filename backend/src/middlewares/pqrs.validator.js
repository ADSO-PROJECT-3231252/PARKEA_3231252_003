const { body, query, param, validationResult } = require('express-validator');
const { TYPES, STATUSES } = require('../constants/pqrs');
const codes = require('../constants/errorCodes');

function check(req, res, next) {
    const result = validationResult(req);
    if (!result.isEmpty()) return res.status(400).json({ code: codes.VALIDATION_ERROR, errors: result.array() });
    return next();
}

// Keep paragraph breaks and tabs; discard other control characters before counting.
const text = (field, max) => body(field).isString().bail()
    .customSanitizer(value => value.replace(/\p{Cc}/gu, ch => /[\t\n\r]/.test(ch) ? ch : '').trim())
    .custom(value => /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}\u2800]/u.test(value)).bail()
    .custom(value => [...value].length <= max);
const id = param('id').isString().bail().isUUID();
module.exports = {
    submission: [
        body('type').isString().bail().isIn(TYPES),
        text('subject', 100),
        text('message', 2000),
        body('zoneId').optional({ values: 'null' }).isString().bail().isUUID(),
        check,
    ],
    filter: [query('status').optional().isString().bail().isIn(STATUSES), check],
    review: [id, check],
    answer: [id, text('answer', 2000), check],
};
