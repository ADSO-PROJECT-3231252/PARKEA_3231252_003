const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Usuario } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

const RESERVATION_ID = '33333333-3333-4333-8333-333333333333';
const ONE_HOUR = 60 * 60 * 1000;

const url = `/api/reservations/${RESERVATION_ID}/review`;

function tokenFor(userId) {
    return jwt.sign({
        id: userId,
        rol: 'user',
        session: 'user',
    }, process.env.JWT_SECRET);
}

// Invalid ratings reach the limiter without querying reservations.
const send = (token, ip = '203.0.113.10') => request(app)
    .post(url)
    .set('Authorization', `Bearer ${token}`)
    .set('X-Forwarded-For', ip)
    .send({ rating: 6 });

async function useAttempts(token) {
    for (let i = 0; i < 30; i++) {
        const res = await send(token);
        expect(res.status).toBe(400);
    }
}

beforeEach(() => {
    jest.spyOn(Usuario, 'findByPk').mockImplementation(async (id) => ({
        id,
        isActive: true,
        passwordVersion: 0,
        termsVersion: TERMS_VERSION,
        roleId: 1,
        role: { name: 'user' },
    }));
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe('Zone review creation limit (#490)', () => {
    test('rejects the 31st attempt with 429 and Retry-After', async () => {
        // Arrange
        const token = tokenFor('11111111-1111-4111-8111-111111111111');
        await useAttempts(token);

        // Act
        const res = await send(token);

        // Assert
        expect(res.status).toBe(429);
        expect(res.body.code).toBe('TOO_MANY_REQUESTS');
        expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    });

    test('allows another account on the same network', async () => {
        // Arrange
        const first = tokenFor('22222222-2222-4222-8222-222222222222');
        const second = tokenFor('44444444-4444-4444-8444-444444444444');
        await useAttempts(first);

        // Act
        const blocked = await send(first);
        const allowed = await send(second);

        // Assert
        expect(blocked.status).toBe(429);
        expect(allowed.status).toBe(400);
        expect(allowed.body.code).toBe('VALIDATION_ERROR');
    });

    test('keeps the account limit when the network changes', async () => {
        // Arrange
        const token = tokenFor('55555555-5555-4555-8555-555555555555');
        await useAttempts(token);

        // Act
        const res = await send(token, '203.0.113.20');

        // Assert
        expect(res.status).toBe(429);
        expect(res.body.code).toBe('TOO_MANY_REQUESTS');
    });

    test('resets the limit after one hour', async () => {
        // Arrange
        jest.useFakeTimers({
            now: new Date('2026-12-13T10:00:00Z'),
            doNotFake: [
                'nextTick',
                'setImmediate',
                'clearImmediate',
                'setTimeout',
                'clearTimeout',
                'setInterval',
                'clearInterval',
                'queueMicrotask',
            ],
        });

        const token = tokenFor('66666666-6666-4666-8666-666666666666');
        await useAttempts(token);

        // Act
        jest.advanceTimersByTime(ONE_HOUR - 1000);
        const before = await send(token);

        jest.advanceTimersByTime(1000);
        const after = await send(token);

        // Assert
        expect(before.status).toBe(429);
        expect(after.status).toBe(400);
        expect(after.body.code).toBe('VALIDATION_ERROR');
    });
});
