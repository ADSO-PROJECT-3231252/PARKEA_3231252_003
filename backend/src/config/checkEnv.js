// #378: server.js checks these variables before it starts, so a
// missing or public secret stops it with a message that names the variable,
// instead of a 500 at the first sign-in.

// The value of .env.example is public: anyone could sign valid tokens with it.
// tests/serverConfig.test.js checks that it is still the one of that file.
const EXAMPLE_JWT_SECRET = 'change_this_to_a_long_random_secret';
const MIN_JWT_SECRET_LENGTH = 32;

// Returns one message for each variable that is wrong, or an empty list. The
// spaces around a value are left out only to check it: a value made of spaces
// is missing, and they do not make a secret long. The length counts
// characters, not UTF-16 units, so 16 emojis are not 32 characters. The
// sessions are still signed with the value as it is.
function configErrors(env) {
    const errors = [];
    const secret = (env.JWT_SECRET ?? '').trim();
    if (!secret) {
        errors.push('JWT_SECRET is missing');
    } else if (secret === EXAMPLE_JWT_SECRET) {
        errors.push('JWT_SECRET is the example value of .env.example, which is public');
    } else if (Array.from(secret).length < MIN_JWT_SECRET_LENGTH) {
        errors.push(`JWT_SECRET must have at least ${MIN_JWT_SECRET_LENGTH} characters`);
    }
    if (!(env.DATABASE_URL ?? '').trim()) {
        errors.push('DATABASE_URL is missing');
    }
    return errors;
}

module.exports = { configErrors, EXAMPLE_JWT_SECRET, MIN_JWT_SECRET_LENGTH };
