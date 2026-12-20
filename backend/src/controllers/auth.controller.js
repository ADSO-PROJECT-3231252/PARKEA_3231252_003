const bcrypt = require('bcrypt');
const { Op } = require('sequelize');
const { Usuario, Rol, EmailVerificationToken, AdminActionLog, sequelize } = require('../models');
const ErrorCodes = require('../constants/errorCodes');
const { crearEnlaceVerificacion, enviarEnlaceVerificacion } = require('./emailVerification.controller');
const { createSessionToken } = require('../utils/sessionToken');
const { TERMS_VERSION } = require('../constants/terms');
const { recordAcceptance, forgetAcceptances } = require('../utils/termsAcceptances');
const { logServerError } = require('../utils/logServerError');

const SALT_ROUNDS = 10;

// #199: when the email is not registered, the password is still compared
// with this hash, so the answer takes the same time as for a real account
// and the time never reveals whether an email is registered
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', SALT_ROUNDS);

async function passwordMatches(usuario, password) {
    const matches = await bcrypt.compare(password, usuario ? usuario.password : DUMMY_HASH);
    return Boolean(usuario) && matches;
}

const CONFLICTS = {
    email: { code: ErrorCodes.EMAIL_ALREADY_REGISTERED, message: 'This email is already registered' },
    document: { code: ErrorCodes.DOCUMENT_ALREADY_REGISTERED, message: 'This document number is already registered' },
};

// HU-30: a new sign-up can take the place of an account only if it was never
// verified and none of its verification links is still valid
async function canBeReplaced(usuario, transaction) {
    if (usuario.emailVerifiedAt) return false;
    const validLinks = await EmailVerificationToken.count({
        where: { userId: usuario.id, usedAt: null, expiresAt: { [Op.gt]: new Date() } },
        transaction,
    });
    return validLinks === 0;
}

// HU-30: the document of an account that can be replaced goes to the new
// sign-up. That account never signed in, so it has no vehicles or
// reservations, and it is deleted (its links go with it, ON DELETE CASCADE).
// If an administrator already acted on it, the log needs it, so it only
// loses the document.
async function releaseDocument(usuario, transaction) {
    const logEntries = await AdminActionLog.count({
        where: { [Op.or]: [{ adminId: usuario.id }, { targetUserId: usuario.id }] },
        transaction,
    });
    if (logEntries > 0) {
        await usuario.update({ documentNumber: null }, { transaction });
    } else {
        await usuario.destroy({ transaction });
    }
}

// HU-01: User Registration
// HU-30: the account is created as not verified and gets an email with the
// verification link. An account that was never verified and whose links have
// all expired (24 hours) does not keep its email or document: a new sign-up
// takes its place, so nobody can block the email of another person for good.
// While its link is still valid, the email and the document stay taken.
async function register(req, res, next) {
    try {
        const { fullName, email, password, phone, documentType, documentNumber } = req.body;

        const existingEmail = await Usuario.findOne({ where: { email } });
        if (existingEmail && existingEmail.emailVerifiedAt) {
            return res.status(409).json(CONFLICTS.email);
        }

        const existingDocument = await Usuario.findOne({ where: { documentNumber } });
        const documentOfAnotherAccount =
            existingDocument && existingDocument.id !== existingEmail?.id ? existingDocument : null;
        if (documentOfAnotherAccount && documentOfAnotherAccount.emailVerifiedAt) {
            return res.status(409).json(CONFLICTS.document);
        }

        const defaultRole = await Rol.findOne({ where: { name: 'user' } });
        if (!defaultRole) {
            // #378: a 500 with its own code, which the web app explains, but
            // logged like every 5xx
            logServerError(req, 'The role "user" does not exist: run the seeders (npm run db:seed)');
            return res.status(500).json({ code: ErrorCodes.ROLE_NOT_CONFIGURED, message: 'Default role not configured. Run the roles seed.' });
        }

        const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
        // #376: one moment for the terms and the declaration of the legal
        // representative, so both dates are the same even across a second
        const acceptedAt = new Date();
        const datos = {
            fullName,
            email,
            password: passwordHash,
            phone,
            documentType,
            documentNumber,
            roleId: defaultRole.id,
            // #376: validateRegister only lets in the current version, accepted,
            // and with TI also the declaration of the legal representative
            termsVersion: TERMS_VERSION,
            termsAcceptedAt: acceptedAt,
            guardianConsentAt: documentType === 'TI' ? acceptedAt : null,
        };

        const result = await sequelize.transaction(async (transaction) => {
            // The accounts found above are read again, locked, because they
            // may have changed while the password was hashed (for example,
            // the owner opened the link of the email). They are locked in
            // the order of their ids, so two sign-ups never wait for each
            // other in a circle.
            const ids = [existingEmail?.id, documentOfAnotherAccount?.id].filter(Boolean).sort();
            const locked = {};
            for (const id of ids) {
                locked[id] = await Usuario.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
            }
            // An account only counts if it still has that email or document
            // (another sign-up may have replaced or deleted it meanwhile).
            // MySQL compares them without case, so this does too.
            const same = (a, b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
            const emailAccount = existingEmail && same(locked[existingEmail.id]?.email, email)
                ? locked[existingEmail.id] : null;
            const documentAccount = documentOfAnotherAccount && same(locked[documentOfAnotherAccount.id]?.documentNumber, documentNumber)
                ? locked[documentOfAnotherAccount.id] : null;

            if (emailAccount && !(await canBeReplaced(emailAccount, transaction))) {
                return { conflict: CONFLICTS.email };
            }
            if (documentAccount && !(await canBeReplaced(documentAccount, transaction))) {
                return { conflict: CONFLICTS.document };
            }

            if (documentAccount) {
                await releaseDocument(documentAccount, transaction);
            }

            const usuario = emailAccount
                ? await emailAccount.update(datos, { transaction })
                : await Usuario.create(datos, { transaction });
            // #488: the history of the terms starts with this acceptance. The
            // ones of the account it replaces were of another person.
            if (emailAccount) await forgetAcceptances(usuario.id, transaction);
            await recordAcceptance(usuario.id, { acceptedAt, guardianConsentAt: datos.guardianConsentAt }, transaction);

            // #502: an account that takes the place of an expired one still
            // expires its old links; a new account has none
            const token = await crearEnlaceVerificacion(usuario.id, transaction, { isNew: !emailAccount });
            return { usuario, token };
        });

        if (result.conflict) {
            return res.status(409).json(result.conflict);
        }

        enviarEnlaceVerificacion(result.usuario, result.token);

        return res.status(201).json({
            message: 'Registration complete. Check your email to verify your account.',
            user: { id: result.usuario.id, fullName: result.usuario.fullName, email: result.usuario.email },
        });
    } catch (error) {
        // Two sign-ups with the same new email or document at the same
        // moment: the database lets only one in, and the other one gets the
        // same 409 as if it had come a moment later
        if (error.name === 'SequelizeUniqueConstraintError') {
            const fields = Object.keys(error.fields || {}).join(' ');
            return res.status(409).json(fields.includes('document') ? CONFLICTS.document : CONFLICTS.email);
        }
        // #378: the central handler logs it with the method and the path
        return next(error);
    }
}

// The account that signs in, as the web app keeps it. #376: termsAccepted
// says whether it accepted the current version of the terms; if not, the web
// app shows them before anything else (the API refuses the rest meanwhile).
// #481: session is the kind of session of its token, so the web app does not
// read the token.
function sessionUser(usuario, session) {
    return {
        id: usuario.id,
        fullName: usuario.fullName,
        email: usuario.email,
        role: usuario.role.name,
        session,
        termsAccepted: usuario.termsVersion === TERMS_VERSION,
    };
}

// #481: the roles each login opens a session for. A zone administrator has
// both: a user session to reserve, and an administrator session for their zones.
const ROLES_OF_USER_LOGIN = ['user', 'zone_admin'];
const ROLES_OF_ADMIN_LOGIN = ['admin', 'zone_admin'];

// HU-05: User Login
async function login(req, res, next) {
    try {
        const { email, password } = req.body;

        const usuario = await Usuario.findOne({ where: { email }, include: { model: Rol, as: 'role' } });
        if (!(await passwordMatches(usuario, password))) {
            return res.status(401).json({ code: ErrorCodes.INVALID_CREDENTIALS, message: 'Invalid credentials' });
        }

        if (!usuario.isActive) {
            return res.status(403).json({ code: ErrorCodes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' });
        }

        // HU-30 (AC-04): checked only after the right password, so it never
        // reveals whether an email is registered
        if (!usuario.emailVerifiedAt) {
            return res.status(403).json({ code: ErrorCodes.EMAIL_NOT_VERIFIED, message: 'Please verify your email before signing in' });
        }

        // #481 (HU-32 AC-03): the role at the end, after the right password,
        // like NOT_ADMIN_ACCOUNT on the administrator login
        if (!ROLES_OF_USER_LOGIN.includes(usuario.role.name)) {
            return res.status(403).json({ code: ErrorCodes.USE_ADMIN_LOGIN, message: 'This account signs in on the administrator login' });
        }

        const token = createSessionToken(usuario, usuario.role.name, 'user');

        return res.status(200).json({
            message: 'Login successful',
            token,
            user: sessionUser(usuario, 'user'),
        });
    } catch (error) {
        return next(error);
    }
}

// HU-06: Administrator Login
async function loginAdmin(req, res, next) {
    try {
        const { email, password } = req.body;

        const usuario = await Usuario.findOne({ where: { email }, include: { model: Rol, as: 'role' } });
        if (!(await passwordMatches(usuario, password))) {
            return res.status(401).json({ code: ErrorCodes.INVALID_CREDENTIALS, message: 'Invalid credentials' });
        }

        if (!usuario.isActive) {
            return res.status(403).json({ code: ErrorCodes.ACCOUNT_DEACTIVATED, message: 'This account has been deactivated' });
        }

        // HU-30 (AC-04): checked only after the right password, so it never
        // reveals whether an email is registered
        if (!usuario.emailVerifiedAt) {
            return res.status(403).json({ code: ErrorCodes.EMAIL_NOT_VERIFIED, message: 'Please verify your email before signing in' });
        }

        // Credentials are valid at this point — unlike wrong credentials, revealing
        // that the account lacks admin privileges is intentional and required (AC-06)
        // #481: a zone administrator also gets an administrator session
        if (!ROLES_OF_ADMIN_LOGIN.includes(usuario.role.name)) {
            return res.status(403).json({ code: ErrorCodes.NOT_ADMIN_ACCOUNT, message: 'This account does not have administrator privileges' });
        }

        const token = createSessionToken(usuario, usuario.role.name, 'admin');

        return res.status(200).json({
            message: 'Login successful',
            token,
            user: sessionUser(usuario, 'admin'),
        });
    } catch (error) {
        return next(error);
    }
}

module.exports = { register, login, loginAdmin };
