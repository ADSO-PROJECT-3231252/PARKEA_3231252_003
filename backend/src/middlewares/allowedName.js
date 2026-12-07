const ErrorCodes = require('../constants/errorCodes');
const { hasOffensiveWord } = require('../utils/offensiveWords');

// Run before the ordinary name rules so disguised words get the same error.
function requireAllowedName(req, res, next) {
    if (hasOffensiveWord(req.body?.fullName)) {
        return res.status(400).json({ code: ErrorCodes.NAME_NOT_ALLOWED, message: 'The name contains a word that is not allowed' });
    }
    next();
}

module.exports = { requireAllowedName };
