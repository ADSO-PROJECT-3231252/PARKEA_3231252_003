// #481: the session token says which login opened it, and a token is never
// issued without it
const jwt = require('jsonwebtoken');
const { createSessionToken, SESSIONS } = require('../src/utils/sessionToken');

const ACCOUNT = { id: 'user-laura', email: 'laura@correo.test', passwordVersion: 3 };

describe('createSessionToken (#481)', () => {
    test('the two kinds of session are user and admin', () => {
        expect(SESSIONS).toEqual(['user', 'admin']);
    });

    test.each(['user', 'admin'])('a %s session goes in the token with the account, the role and the password version', (session) => {
        // Act
        const payload = jwt.verify(createSessionToken(ACCOUNT, 'zone_admin', session), process.env.JWT_SECRET);

        // Assert
        expect(payload).toEqual({
            id: 'user-laura', email: 'laura@correo.test', rol: 'zone_admin', session, pv: 3,
            iat: expect.any(Number), exp: expect.any(Number),
        });
    });

    test.each([undefined, null, '', 'zone_admin', 'USER', ['user']])('it refuses to issue a token with the session %p', (session) => {
        expect(() => createSessionToken(ACCOUNT, 'user', session)).toThrow('Unknown session');
    });
});
