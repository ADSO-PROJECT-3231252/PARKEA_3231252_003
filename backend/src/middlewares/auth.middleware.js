const jwt = require('jsonwebtoken');
const { Usuario, Rol } = require('../models');
const ErrorCodes = require('../constants/errorCodes');
const { TERMS_VERSION } = require('../constants/terms');
const { SESSIONS } = require('../utils/sessionToken');

// Checks the session token and the account behind it. With terms (every route
// that uses verificarToken), the account must also have accepted the current
// version of the terms (#376); verificarSesion leaves that out, for the only
// two routes an account needs before accepting them.
function checkSession(req, res, next, { terms }) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ code: ErrorCodes.NO_TOKEN, message: 'No token provided' });
    }

    // #378: only HS256, the algorithm sessionToken.js signs with, so
    // a token can never choose how it is checked. A token that is not valid
    // or has expired is not a lack of permission: 401, like a missing token.
    jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }, async (err, payload) => {
        if (err) {
            return res.status(401).json({ code: ErrorCodes.INVALID_TOKEN, message: 'Invalid or expired token' });
        }

        try {
            // The token itself can still be valid even if the account was
            // deactivated or its role changed after it was issued, so the
            // current state is read on every request (HU-23, AC-05 and AC-11)
            const usuario = await Usuario.findByPk(payload.id, {
                attributes: ['isActive', 'passwordVersion', 'roleId', 'termsVersion', 'documentType'],
                include: { model: Rol, as: 'role', attributes: ['name'] },
            });
            if (!usuario || !usuario.isActive) {
                return res.status(403).json({ code: ErrorCodes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' });
            }

            // #481: the login that opened the session. A token from before
            // #481 has none: it counts as an administrator session for the
            // role admin and as a user session for the others, so the deploy
            // signs nobody out.
            const session = payload.session ?? (usuario.role.name === 'admin' ? 'admin' : 'user');
            if (!SESSIONS.includes(session)) {
                return res.status(401).json({ code: ErrorCodes.INVALID_TOKEN, message: 'Invalid or expired token' });
            }

            // #199: the password changed after this token was issued (a
            // token from before the counter existed counts as version 0)
            if ((payload.pv ?? 0) !== usuario.passwordVersion) {
                return res.status(401).json({ code: ErrorCodes.INVALID_TOKEN, message: 'Invalid or expired token' });
            }

            // #376: Ley 1581 asks for the authorization before the data is
            // processed, so an account without the current version can do
            // nothing else, also calling the API directly. Checked after the
            // token, so an invalid token never learns about the terms.
            if (terms && usuario.termsVersion !== TERMS_VERSION) {
                return res.status(403).json({ code: ErrorCodes.TERMS_NOT_ACCEPTED, message: 'The current terms must be accepted first' });
            }

            // verificarRol reads req.usuario.rol: use the role stored now, not the one in the token.
            // #348: roleId lets a request see if the role changed while it waited at a lock
            // #376: documentType tells POST /users/me/terms whether the account
            // is of a minor (TI), who also declares the authorization of the
            // legal representative
            req.usuario = { ...payload, rol: usuario.role.name, roleId: usuario.roleId, documentType: usuario.documentType, session };
            next();
        } catch (error) {
            // #378: the central handler logs it with the method and the path
            return next(error);
        }
    });
}

function verificarToken(req, res, next) {
    return checkSession(req, res, next, { terms: true });
}

// #376: only GET /users/me and POST /users/me/terms
function verificarSesion(req, res, next) {
    return checkSession(req, res, next, { terms: false });
}

function verificarRol(...rolesPermitidos) {
    return (req, res, next) => {
        if (!req.usuario || !rolesPermitidos.includes(req.usuario.rol)) {
            return res.status(403).json({ code: ErrorCodes.FORBIDDEN_ROLE, message: 'You do not have permission for this action' });
        }
        next();
    };
}

// #481: the kind of session a route needs, 'user' or 'admin'. Checked after
// verificarRol: an account whose role cannot use the route gets
// FORBIDDEN_ROLE, and one that only signed in on the other login gets
// WRONG_SESSION, so the web app opens that login and keeps the session.
function verificarTipoSesion(session) {
    return (req, res, next) => {
        if (!req.usuario || req.usuario.session !== session) {
            return res.status(403).json({
                code: ErrorCodes.WRONG_SESSION,
                message: session === 'admin' ? 'This action needs an administrator session' : 'This action needs a user session',
            });
        }
        next();
    };
}

module.exports = { verificarToken, verificarSesion, verificarRol, verificarTipoSesion };
