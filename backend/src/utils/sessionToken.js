const jwt = require('jsonwebtoken');

// The session token (JWT) of an account. "pv" is the password version of the
// account when the token was issued: auth.middleware.js rejects the token
// once the password changes (#199). #481: "session" is the login that opened
// it, 'user' or 'admin' (SESSIONS), so a zone administrator has a user
// session and an administrator session with the same account.
const SESSIONS = ['user', 'admin'];

function createSessionToken(usuario, rol, session) {
    if (!SESSIONS.includes(session)) {
        throw new Error(`Unknown session: ${session}`);
    }
    return jwt.sign(
        { id: usuario.id, email: usuario.email, rol, session, pv: usuario.passwordVersion },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '1h' }
    );
}

module.exports = { createSessionToken, SESSIONS };
