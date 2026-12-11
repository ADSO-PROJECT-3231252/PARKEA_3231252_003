import { canOpen, canSignInAs, homeOf, loginOf, sessionOf, sessionView } from '../src/utils/sessionKind';

// #482 (HU-32): what the app shows depends on the role and on the kind of
// session, which comes from the login that was used (#481)
const account = (role, session) => ({ id: 'account-1', fullName: 'Cuenta de prueba', role, session });

describe('The kind of session (#482)', () => {
    test.each([
        ['user', 'user', 'user'],
        ['zone_admin', 'user', 'user'],
        ['zone_admin', 'admin', 'admin'],
        ['admin', 'admin', 'admin'],
    ])('a %s with a %s session has a %s session', (role, session, expected) => {
        expect(sessionOf(account(role, session))).toBe(expected);
    });

    // #481: a session saved before it has no `session`
    test.each([
        ['admin', 'admin'],
        ['user', 'user'],
        ['zone_admin', 'user'],
    ])('a session saved without it counts as the API counts the tokens of then (%s → %s)', (role, expected) => {
        expect(sessionOf(account(role, undefined))).toBe(expected);
    });

    test('a value that is not a kind of session counts as a session saved without it', () => {
        expect(sessionOf(account('admin', 'superadmin'))).toBe('admin');
        expect(sessionOf(account('user', 'admin '))).toBe('user');
    });

    test('a visitor has no session', () => {
        expect(sessionOf(null)).toBeNull();
    });
});

describe('What the app shows (#482)', () => {
    test.each([
        ['user', 'user', 'user', '/'],
        ['zone_admin', 'user', 'user', '/'],
        ['zone_admin', 'admin', 'zoneAdmin', '/my-parking'],
        ['admin', 'admin', 'admin', '/admin/dashboard'],
        ['admin', undefined, 'admin', '/admin/dashboard'],
        ['user', undefined, 'user', '/'],
    ])('a %s with a %s session sees the screens of %s and starts on %s', (role, session, view, home) => {
        // Act
        const user = account(role, session);

        // Assert
        expect(sessionView(user)).toBe(view);
        expect(homeOf(user)).toBe(home);
    });

    // A user can not have an administrator session: it sees what a user sees
    test('a user with an administrator session sees the screens of a user', () => {
        expect(sessionView(account('user', 'admin'))).toBe('user');
    });

    test('a visitor starts on the home page', () => {
        expect(sessionView(null)).toBe('visitor');
        expect(homeOf(null)).toBe('/');
    });
});

describe('The login of each session (#482)', () => {
    test.each([
        ['user', '/login'],
        ['admin', '/admin/login'],
        [null, '/login'],
    ])('the %s session signs in on %s', (session, login) => {
        expect(loginOf(session)).toBe(login);
    });

    // #481: the super admin only with the login of administrators, a user only
    // with the login of users, and a zone administrator with both
    test.each([
        ['user', 'user', true],
        ['user', 'admin', false],
        ['zone_admin', 'user', true],
        ['zone_admin', 'admin', true],
        ['admin', 'user', false],
        ['admin', 'admin', true],
    ])('a %s signs in with a %s session: %s', (role, session, expected) => {
        expect(canSignInAs(account(role, 'user'), session)).toBe(expected);
    });

    test('a visitor has no role to sign in', () => {
        expect(canSignInAs(null, 'user')).toBe(false);
    });
});

describe('The screens each view opens (#307, #482)', () => {
    test.each([
        ['user', '/reservations?status=Pending', true],
        ['user', '/', true],
        ['user', '/zones', true],
        ['user', '/profile', true],
        ['user', '/admin/zones', false],
        ['user', '/my-parking', false],
        ['admin', '/admin/zones', true],
        ['admin', '/admin/dashboard#top', true],
        ['admin', '/profile', true],
        ['admin', '/', false],
        ['admin', '/reservations', false],
        ['admin', '/my-parking', false],
        ['admin', '/admin/login', false],
        ['zoneAdmin', '/my-parking', true],
        ['zoneAdmin', '/my-parking/requests', true],
        ['zoneAdmin', '/my-parking?day=today', true],
        ['zoneAdmin', '/profile', true],
        ['zoneAdmin', '/my-parkings', false],
        ['zoneAdmin', '/', false],
        ['zoneAdmin', '/vehicles', false],
        ['zoneAdmin', '/admin/zones', false],
    ])('%s opens %s: %s', (view, path, expected) => {
        expect(canOpen(view, path)).toBe(expected);
    });

    test.each([null, undefined, '', 'admin/zones', '//example.com/reservations', 42])('a value that is not a screen of the app is not opened (%p)', (path) => {
        expect(canOpen('admin', path)).toBe(false);
        expect(canOpen('user', path)).toBe(false);
    });
});
