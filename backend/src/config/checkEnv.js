// #378: server.js checks these variables before it starts, so a
// missing or public secret stops it with a message that names the variable,
// instead of a 500 at the first sign-in.

// The value of .env.example is public: anyone could sign valid tokens with it.
// tests/serverConfig.test.js checks that it is still the one of that file.
const EXAMPLE_JWT_SECRET = 'change_this_to_a_long_random_secret';
const MIN_JWT_SECRET_LENGTH = 32;

// Returns one message for each variable that is wrong, or an empty list
function configErrors(env) {
    const errors = [];
    const secret = env.JWT_SECRET;
    if (!secret) {
        errors.push('JWT_SECRET is missing');
    } else if (secret === EXAMPLE_JWT_SECRET) {
        errors.push('JWT_SECRET is the example value of .env.example, which is public');
    } else if (secret.length < MIN_JWT_SECRET_LENGTH) {
        errors.push(`JWT_SECRET must have at least ${MIN_JWT_SECRET_LENGTH} characters`);
    }
    if (!env.DATABASE_URL) {
        errors.push('DATABASE_URL is missing');
    }
    return errors;
}

module.exports = { configErrors, EXAMPLE_JWT_SECRET, MIN_JWT_SECRET_LENGTH };
