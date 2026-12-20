const { rateLimit, ipKeyGenerator, MemoryStore } = require('express-rate-limit');
const ErrorCodes = require('../constants/errorCodes');

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

// The visitor's IP address. Some Azure proxies add the port of the
// connection ("190.1.2.3:54321" or "[2800:e2::1]:4000"), and the port
// changes on every connection, so it is removed: otherwise every attempt
// would look like a new visitor and the limit would never be reached.
function clientIp(req) {
    const ip = req.ip || req.socket.remoteAddress || '';
    const ipv6 = ip.match(/^\[([^\]]+)\](?::\d+)?$/);
    if (ipv6) return ipv6[1];
    return ip.replace(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/, '$1');
}

// Counts by network: everyone behind the same IP shares it.
function networkKey(req) {
    return ipKeyGenerator(clientIp(req));
}

// Counts by network and email, so on a shared network (for example the SENA
// Wi-Fi during the demo) each person has their own tries.
function accountKey(req) {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `${networkKey(req)}|${email}`;
}

// Counts by signed-in account (the route checks the session first), so the
// tries go with the account even when they come from different networks.
function userKey(req) {
    return `user:${req.usuario.id}`;
}

// Options shared by every limit. Over the limit the API answers 429 with a
// code, like every other error. The RateLimit headers tell the client how
// many tries are left and when the count starts again.
const common = {
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { code: ErrorCodes.TOO_MANY_REQUESTS, message: 'Too many attempts. Please try again later' },
};

// Options of the limits that count only failed tries, every 15 minutes. A
// try that works is not counted, and neither is a server error (for example,
// the database is down), because it is not the person's mistake.
const failedTries = {
    ...common,
    windowMs: FIFTEEN_MINUTES,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (req, res) => res.statusCode < 400 || res.statusCode >= 500,
};

// In each list the limit per email goes first: a request it rejects never
// reaches the limit per network, so a person who keeps trying after being
// blocked does not use up the tries of everyone else on the same network.

// HU-05 and HU-06: only failed sign-ins are counted. The user and admin
// sign-ins share the counts.
// - 10 failed sign-ins every 15 minutes for each email on a network.
// - 100 failed sign-ins every 15 minutes for the whole network, so one
//   computer cannot try many different emails.
const loginLimiter = [
    rateLimit({ ...failedTries, keyGenerator: accountKey, limit: 10 }),
    rateLimit({ ...failedTries, keyGenerator: networkKey, limit: 100 }),
];

// HU-08 (#301): someone who finds a session left open (for example on a
// shared computer) could try passwords without end until finding the
// current one, and then change it. Every failed change counts: a wrong
// current password, and a new password that is not valid or is the same.
// - 5 failed changes every 15 minutes for each account.
const changePasswordLimiter = rateLimit({ ...failedTries, keyGenerator: userKey, limit: 5 });

// HU-07 phase 2 (#301): the token of the link is long and random, so it
// cannot be guessed, but nothing stopped a script from sending tries without
// end. Only failed tries count (a link that is not valid, used or expired, or
// a password that is not valid), so a class on the same Wi-Fi can still set
// new passwords.
// - 10 failed tries every 15 minutes for each network.
const resetPasswordLimiter = rateLimit({ ...failedTries, keyGenerator: networkKey, limit: 10 });

// HU-07 and HU-30: every request can send an email, so all of them are
// counted.
// - 5 requests every 15 minutes for each email on a network.
// - 20 requests every hour for the whole network, to protect the daily
//   email quota.
// Password recovery and the verification email have the same limits, each
// with its own counts.
const emailLimits = () => [
    rateLimit({ ...common, keyGenerator: accountKey, windowMs: FIFTEEN_MINUTES, limit: 5 }),
    rateLimit({ ...common, keyGenerator: networkKey, windowMs: ONE_HOUR, limit: 20 }),
];
const forgotPasswordLimiter = emailLimits();
const resendVerificationLimiter = emailLimits();

// HU-01 (Audit 1): 30 new accounts every hour for each network. Only accounts
// that are created are counted, so mistakes in the form never use tries, and
// a class or the demo can sign up from the same Wi-Fi. While a sign-up runs it
// counts too, so a burst of many at once stops at 30.
const createdAccountsLimiter = rateLimit({
    ...common,
    keyGenerator: networkKey,
    windowMs: ONE_HOUR,
    limit: 30,
    skipFailedRequests: true,
});

// #383 (AUD-008): with the answer 409 a script could find out which emails
// and document numbers have an account. Each network gets 20 sign-ups
// rejected for that every 15 minutes; then every sign-up of that network
// answers 429 until the 15 minutes end, so the answer no longer tells a taken
// email from a free one. A 409 counts once it is sent: a sign-up that is
// still running is not a conflict, so a class on the same Wi-Fi can sign up
// at the same time. Form errors, created accounts and server errors never
// count, and neither does the 409 of an old version of the terms (#376): it
// says nothing about the accounts, and after a new version it would block a
// class whose pages were open from before.
const CONFLICTS_PER_NETWORK = 20;
const conflictStore = new MemoryStore();
conflictStore.init({ windowMs: FIFTEEN_MINUTES });

async function conflictsLimiter(req, res, next) {
    const key = networkKey(req);
    const conflicts = await conflictStore.get(key);
    if (conflicts && conflicts.totalHits >= CONFLICTS_PER_NETWORK && conflicts.resetTime > new Date()) {
        // Like the other limits: the seconds until the count starts again
        res.set('Retry-After', String(Math.ceil((conflicts.resetTime.getTime() - Date.now()) / 1000)));
        return res.status(429).json(common.message);
    }
    res.on('finish', () => {
        if (res.statusCode === 409 && !res.locals.termsOutdated) conflictStore.increment(key);
    });
    return next();
}

// A burst of conflicts sent at once is stopped by the limit of created
// accounts, which counts the sign-ups that are running: at most 30 answers.
const registerLimiter = [createdAccountsLimiter, conflictsLimiter];

// HU-37: a separate per-account quota for PQRS submissions.
const pqrsLimiter = rateLimit({ ...common, keyGenerator: userKey, windowMs: ONE_HOUR, limit: 30 });

// HU-35: 30 photos of a zone every hour for each account (the route checks
// the session first). Each one is up to 440 kB that the database writes, and
// every try counts: the browser makes the photo, so a try that is refused
// is not a mistake of the person.
const zonePhotoLimiter = rateLimit({ ...common, keyGenerator: userKey, windowMs: ONE_HOUR, limit: 30 });

// HU-33: 30 requests to register a parking lot every hour for each account
// (the route checks the session first), from any network. Every try counts,
// also a name that is taken or a word that is not allowed, which only the API
// finds: 30 leave room to fix the form, and still stop a script.
const zoneRequestLimiter = rateLimit({ ...common, keyGenerator: userKey, windowMs: ONE_HOUR, limit: 30 });

// HU-38 (#494): 20 invitations to administer a zone every hour for each
// account (the route checks the session first), from any network. Every
// request counts, also one to an email without an account, which gets the
// same answer: an invitation sends an email, so nobody can use it to send
// emails without end.
const zoneInvitationLimiter = rateLimit({ ...common, keyGenerator: userKey, windowMs: ONE_HOUR, limit: 20 });

// HU-36: limit review creation attempts per signed-in account.
// Every attempt counts, including invalid comments and duplicate
// reviews, so repeated submissions cannot overload the API.
const createReviewLimiter = rateLimit({
    ...common,
    keyGenerator: userKey,
    windowMs: ONE_HOUR,
    limit: 30,
});

module.exports = {
    pqrsLimiter,
    loginLimiter,
    forgotPasswordLimiter,
    resendVerificationLimiter,
    registerLimiter,
    changePasswordLimiter,
    resetPasswordLimiter,
    zonePhotoLimiter,
    zoneRequestLimiter,
    createReviewLimiter,
    zoneInvitationLimiter,
};
