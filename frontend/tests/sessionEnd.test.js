/** @jest-environment node */

// #482: a session that ends goes back to its own login, and a screen that
// needs the other kind of session (WRONG_SESSION, #481) goes to the other
// login. Exercised through the configured Axios client, as in
// apiInvalidToken.test.js.
function memoryStorage() {
    const items = new Map();
    return {
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => items.set(key, String(value)),
        removeItem: (key) => items.delete(key),
    };
}

const USER = { id: 'user-1', fullName: 'Laura Gómez', role: 'user', session: 'user' };
const ZONE_ADMIN_USER = { id: 'zone-admin-1', fullName: 'Pedro Ruiz', role: 'zone_admin', session: 'user' };
const ZONE_ADMIN = { ...ZONE_ADMIN_USER, session: 'admin' };
const ADMIN = { id: 'admin-1', fullName: 'Administrador PARKEA', role: 'admin', session: 'admin' };
// #481: a session saved before it has no `session`
const OLD_ADMIN = { id: 'admin-1', fullName: 'Administrador PARKEA', role: 'admin' };

describe('The end of a session (#482)', () => {
    let api;
    let endSession;
    let location;
    let originalGlobals;

    function openPage(pathname, search = '') {
        location.pathname = pathname;
        location.search = search;
        location.href = pathname + search;
    }

    function signIn(user) {
        localStorage.setItem('token', 'a-token');
        localStorage.setItem('user', JSON.stringify(user));
    }

    function answerWith(code, status = 401) {
        const error = { response: { status, data: { code } } };
        return api.get('/something', { slowNotice: false, adapter: () => Promise.reject(error) }).catch(() => {});
    }

    const savedReturn = () => JSON.parse(sessionStorage.getItem('expiredSessionReturnTo'));

    beforeEach(async () => {
        originalGlobals = new Map();
        location = { pathname: '/', search: '', hash: '', href: '/' };

        for (const [name, value] of Object.entries({
            window: { location },
            localStorage: memoryStorage(),
            sessionStorage: memoryStorage(),
        })) {
            originalGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
            Object.defineProperty(globalThis, name, { configurable: true, value });
        }

        // api.js redirects only once per page. Each case starts on a fresh page.
        await jest.isolateModulesAsync(async () => {
            ({ default: api, endSession } = await import('../src/services/api'));
        });
    });

    afterEach(() => {
        for (const [name, descriptor] of originalGlobals) {
            if (descriptor) {
                Object.defineProperty(globalThis, name, descriptor);
            } else {
                delete globalThis[name];
            }
        }
    });

    describe('An expired session goes back to its own login', () => {
        test.each([
            ['a user', USER, '/reservations', '/login?expired=1'],
            ['a zone administrator with a user session', ZONE_ADMIN_USER, '/reservations', '/login?expired=1'],
            ['a zone administrator with an administrator session', ZONE_ADMIN, '/my-parking', '/admin/login?expired=1'],
            ['the super admin', ADMIN, '/admin/zones', '/admin/login?expired=1'],
            ['the super admin with a session saved before #481', OLD_ADMIN, '/admin/zones', '/admin/login?expired=1'],
        ])('%s', async (_who, user, page, login) => {
            // Arrange
            signIn(user);
            openPage(page);

            // Act
            await answerWith('INVALID_TOKEN');

            // Assert
            expect(location.href).toBe(login);
            expect(localStorage.getItem('token')).toBeNull();
            expect(localStorage.getItem('user')).toBeNull();
            // #307: the screen where it was, with its account
            expect(savedReturn()).toEqual({ path: page, userId: user.id });
        });
    });

    test.each([
        ['a user', USER, '/login?deactivated=1'],
        ['a zone administrator with an administrator session', ZONE_ADMIN, '/admin/login?deactivated=1'],
        ['the super admin', ADMIN, '/admin/login?deactivated=1'],
    ])('a deactivated account goes back to its own login: %s', async (_who, user, login) => {
        // Arrange
        signIn(user);
        openPage('/profile');

        // Act
        await answerWith('ACCOUNT_DEACTIVATED', 403);

        // Assert
        expect(location.href).toBe(login);
        expect(sessionStorage.getItem('expiredSessionReturnTo')).toBeNull();
    });

    // DEF-010: an account that lost its role is no longer an administrator
    test.each([
        ['the super admin', ADMIN, '/admin/zones'],
        ['a zone administrator', ZONE_ADMIN, '/my-parking'],
    ])('%s that lost its role goes to the login of users', async (_who, user, page) => {
        // Arrange
        signIn(user);
        openPage(page);

        // Act
        await answerWith('FORBIDDEN_ROLE', 403);

        // Assert
        expect(location.href).toBe('/login?roleChanged=1');
        expect(localStorage.getItem('token')).toBeNull();
    });

    test.each(['/login', '/admin/login'])('a session that ends on %s clears it without opening a login again', (page) => {
        // Arrange
        signIn(ZONE_ADMIN_USER);
        openPage(page);

        // Act
        endSession('expired');

        // Assert
        expect(location.href).toBe(page);
        expect(localStorage.getItem('token')).toBeNull();
    });

    describe('A screen that needs the other kind of session (WRONG_SESSION)', () => {
        test.each([
            ['a user session', ZONE_ADMIN_USER, '/my-parking', '/admin/login?wrongSession=1'],
            ['an administrator session', ZONE_ADMIN, '/reservations?status=Active', '/login?wrongSession=1'],
        ])('%s goes to the other login and keeps the session until it signs in there', async (_who, user, page, login) => {
            // Arrange
            signIn(user);
            const [pathname, search] = page.split('?');
            openPage(pathname, search ? `?${search}` : '');

            // Act
            await answerWith('WRONG_SESSION', 403);

            // Assert
            expect(location.href).toBe(login);
            expect(localStorage.getItem('token')).toBe('a-token');
            expect(JSON.parse(localStorage.getItem('user'))).toEqual(user);
            // #307: it comes back to the same screen after signing in there
            expect(savedReturn()).toEqual({ path: page, userId: user.id });
        });

        test('several answers at the same time open the other login once', async () => {
            // Arrange
            signIn(ZONE_ADMIN);
            openPage('/vehicles');

            // Act
            await answerWith('WRONG_SESSION', 403);
            location.href = '/vehicles';
            await answerWith('WRONG_SESSION', 403);

            // Assert
            expect(location.href).toBe('/vehicles');
        });

        test('a visitor stays on the page', async () => {
            // Arrange
            openPage('/zones');

            // Act
            await answerWith('WRONG_SESSION', 403);

            // Assert
            expect(location.href).toBe('/zones');
            expect(sessionStorage.getItem('expiredSessionReturnTo')).toBeNull();
        });

        test('on the other login already, it stays there', async () => {
            // Arrange
            signIn(ZONE_ADMIN_USER);
            openPage('/admin/login');

            // Act
            await answerWith('WRONG_SESSION', 403);

            // Assert
            expect(location.href).toBe('/admin/login');
            expect(sessionStorage.getItem('expiredSessionReturnTo')).toBeNull();
        });
    });
});
