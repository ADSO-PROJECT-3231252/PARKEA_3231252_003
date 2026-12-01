/** @jest-environment node */

// #382: exercise the response interceptor through the configured Axios client.
function memoryStorage() {
    const items = new Map();
    return {
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => items.set(key, String(value)),
        removeItem: (key) => items.delete(key),
    };
}

describe('An INVALID_TOKEN response from the API (#382)', () => {
    let api;
    let location;
    let originalGlobals;

    beforeEach(async () => {
        originalGlobals = new Map();
        location = {
            pathname: '/vehicles',
            search: '',
            hash: '',
            href: '/vehicles',
        };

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
            ({ default: api } = await import('../src/services/api'));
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

    function requestWithInvalidToken() {
        const error = {
            response: { status: 401, data: { code: 'INVALID_TOKEN' } },
        };
        return api.get('/vehicles', {
            slowNotice: false,
            adapter: () => Promise.reject(error),
        });
    }

    test('clears a saved session and opens the login with the expired reason', async () => {
        // Arrange
        localStorage.setItem('token', 'expired-token');
        localStorage.setItem('user', JSON.stringify({ id: 'user-1', role: 'user' }));

        // Act
        await expect(requestWithInvalidToken()).rejects.toMatchObject({
            response: { data: { code: 'INVALID_TOKEN' } },
        });

        // Assert
        expect(localStorage.getItem('token')).toBeNull();
        expect(localStorage.getItem('user')).toBeNull();
        expect(location.href).toBe('/login?expired=1');
    });

    test('keeps a visitor on the same page when there was no saved session', async () => {
        // Act
        await expect(requestWithInvalidToken()).rejects.toMatchObject({
            response: { data: { code: 'INVALID_TOKEN' } },
        });

        // Assert
        expect(location.href).toBe('/vehicles');
        expect(sessionStorage.getItem('expiredSessionReturnTo')).toBeNull();
    });
});
