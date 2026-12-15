const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Usuario, Reserva, ZoneReview, ZoneAdmin, sequelize } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');
const { createReviewLimiter } = require('../src/middlewares/rateLimit');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ZONE_ID = '22222222-2222-4222-8222-222222222222';
const RESERVATION_ID = '33333333-3333-4333-8333-333333333333';
const REVIEW_ID = '44444444-4444-4444-8444-444444444444';

const token = jwt.sign({
    id: USER_ID,
    rol: 'user',
    session: 'user',
}, process.env.JWT_SECRET);

const url = `/api/reservations/${RESERVATION_ID}/review`;

const publish = (body) => request(app)
    .post(url)
    .set('Authorization', `Bearer ${token}`)
    .send(body);

let findReservation;
let findReview;
let findAdmin;
let createReview;
let transaction;

beforeEach(() => {
    transaction = {
        LOCK: { UPDATE: 'UPDATE' },
    };

    jest.spyOn(sequelize, 'transaction').mockImplementation(
        async (callback) => callback(transaction),
    );

    jest.spyOn(Usuario, 'findByPk').mockResolvedValue({
        id: USER_ID,
        isActive: true,
        passwordVersion: 0,
        termsVersion: TERMS_VERSION,
        roleId: 1,
        role: { name: 'user' },
    });

    findReservation = jest.spyOn(Reserva, 'findOne').mockResolvedValue({
        id: RESERVATION_ID,
        userId: USER_ID,
        zoneId: ZONE_ID,
        status: 'Finished',
    });

    findReview = jest.spyOn(ZoneReview, 'findOne').mockResolvedValue(null);

    findAdmin = jest.spyOn(ZoneAdmin, 'findOne').mockResolvedValue(null);

    createReview = jest.spyOn(ZoneReview, 'create').mockImplementation(
        async (values) => ({ id: REVIEW_ID, ...values }),
    );
});

afterEach(async () => {
    await createReviewLimiter.resetKey(`user:${USER_ID}`);
    jest.restoreAllMocks();
});

describe('Creating a zone review (HU-36, #490)', () => {
    test('creates a review for a finished reservation', async () => {
        // Arrange
        const body = {
            rating: 5,
            comment: 'Excellent service',
        };

        // Act
        const res = await publish(body);

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.rating).toBe(5);
        expect(res.body.review.comment).toBe('Excellent service');
        expect(createReview).toHaveBeenCalledWith({
            reservationId: RESERVATION_ID,
            userId: USER_ID,
            zoneId: ZONE_ID,
            rating: 5,
            comment: 'Excellent service',
        }, { transaction });
    });

    test('accepts a review without a comment', async () => {
        // Arrange
        const body = { rating: 4 };

        // Act
        const res = await publish(body);

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.comment).toBeNull();
    });

    test('rejects a request without a session', async () => {
        // Arrange
        const body = { rating: 5 };

        // Act
        const res = await request(app).post(url).send(body);

        // Assert
        expect(res.status).toBe(401);
        expect(createReview).not.toHaveBeenCalled();
    });

    test('rejects a reservation belonging to another user', async () => {
        // Arrange
        findReservation.mockResolvedValue(null);

        // Act
        const res = await publish({ rating: 5 });

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('RESERVATION_NOT_FOUND');
        expect(findReservation).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    id: RESERVATION_ID,
                    userId: USER_ID,
                },
            }),
        );
        expect(createReview).not.toHaveBeenCalled();
    });

    test.each(['Pending', 'Active', 'Cancelled', 'Expired'])(
        'rejects a reservation with status %s',
        async (status) => {
            // Arrange
            findReservation.mockResolvedValue({
                id: RESERVATION_ID,
                zoneId: ZONE_ID,
                status,
            });

            // Act
            const res = await publish({ rating: 5 });

            // Assert
            expect(res.status).toBe(409);
            expect(res.body.code).toBe('RESERVATION_NOT_FINISHED');
            expect(createReview).not.toHaveBeenCalled();
        },
    );

    test('rejects a second review for the same reservation', async () => {
        // Arrange
        findReview.mockResolvedValue({ id: REVIEW_ID });

        // Act
        const res = await publish({ rating: 4 });

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('REVIEW_ALREADY_EXISTS');
        expect(createReview).not.toHaveBeenCalled();
    });

    test('rejects a review of a zone managed by the author', async () => {
        // Arrange
        findAdmin.mockResolvedValue({ id: USER_ID });

        // Act
        const res = await publish({ rating: 5 });

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('REVIEW_OWN_ZONE');
        expect(createReview).not.toHaveBeenCalled();
    });

    test.each([0, 6, -1, 2.5, '5', null])(
        'rejects an invalid rating: %p',
        async (rating) => {
            // Arrange
            const body = { rating };

            // Act
            const res = await publish(body);

            // Assert
            expect(res.status).toBe(400);
            expect(res.body.code).toBe('VALIDATION_ERROR');
            expect(createReview).not.toHaveBeenCalled();
        },
    );

    test('rejects comments longer than 500 characters', async () => {
        // Arrange
        const body = {
            rating: 5,
            comment: 'a'.repeat(501),
        };

        // Act
        const res = await publish(body);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(createReview).not.toHaveBeenCalled();
    });

    test('accepts a comment with exactly 500 characters', async () => {
        // Arrange
        const body = {
            rating: 5,
            comment: 'a'.repeat(500),
        };

        // Act
        const res = await publish(body);

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.comment).toHaveLength(500);
    });

    test('rejects offensive comments', async () => {
        // Arrange
        const body = {
            rating: 1,
            comment: 'Este lugar es una mierda',
        };

        // Act
        const res = await publish(body);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(createReview).not.toHaveBeenCalled();
    });

    test('trims the comment before saving it', async () => {
        // Arrange
        const body = {
            rating: 5,
            comment: '   Excellent service   ',
        };

        // Act
        const res = await publish(body);

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.comment).toBe('Excellent service');
        expect(createReview).toHaveBeenCalledWith(
            expect.objectContaining({
                comment: 'Excellent service',
            }),
            { transaction },
        );
    });

    test.each([
        ['spaces', '     '],
        ['invisible characters', '\u200B'],
        ['control characters', '\u0000'],
        ['mixed invisible characters', ' \u200B\u200D\u0000 '],
    ])('stores a comment containing only %s as null', async (name, comment) => {
        // Arrange
        const body = { rating: 5, comment };

        // Act
        const res = await publish(body);

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.comment).toBeNull();
        expect(createReview).toHaveBeenCalledWith(
            expect.objectContaining({
                comment: null,
            }),
            { transaction },
        );
    });

    test('checks the 500 character limit after trimming the comment', async () => {
        // Arrange
        const comment = 'a'.repeat(500);

        // Act
        const res = await publish({
            rating: 5,
            comment: `   ${comment}   `,
        });

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.comment).toBe(comment);
    });

    test('accepts a comment with 500 emojis', async () => {
        // Arrange
        const comment = '😀'.repeat(500);

        // Act
        const res = await publish({ rating: 5, comment });

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.comment).toBe(comment);
    });

    test('rejects a comment with 501 emojis', async () => {
        // Arrange
        const comment = '😀'.repeat(501);

        // Act
        const res = await publish({ rating: 5, comment });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(createReview).not.toHaveBeenCalled();
    });

    test('preserves compound emojis in a comment', async () => {
        // Arrange
        const comment = 'Excellent service 👨‍👩‍👧‍👦';

        // Act
        const res = await publish({ rating: 5, comment });

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.comment).toBe(comment);
    });

    test.each([
        ['deactivated', false, 1, 'ACCOUNT_DEACTIVATED'],
        ['with a changed role', true, 2, 'FORBIDDEN_ROLE'],
    ])(
        'rejects an account %s after authentication',
        async (description, isActive, roleId, expectedCode) => {
            // Arrange: the account is valid during authentication.
            Usuario.findByPk.mockResolvedValueOnce({
                id: USER_ID,
                isActive: true,
                passwordVersion: 0,
                termsVersion: TERMS_VERSION,
                roleId: 1,
                role: { name: 'user' },
            });

            // The locked read finds the updated account.
            Usuario.findByPk.mockResolvedValueOnce({
                id: USER_ID,
                isActive,
                roleId,
            });

            // Act
            const res = await publish({ rating: 5 });

            // Assert
            expect(res.status).toBe(403);
            expect(res.body.code).toBe(expectedCode);
            expect(Usuario.findByPk).toHaveBeenNthCalledWith(
                2,
                USER_ID,
                expect.objectContaining({
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                }),
            );
            expect(createReview).not.toHaveBeenCalled();
        },
    );

    test.each([
        ['U+200B', '\u200B'],
        ['U+00AD', '\u00AD'],
        ['U+2060', '\u2060'],
        ['U+200C', '\u200C'],
        ['U+FEFF', '\uFEFF'],
        ['U+200D', '\u200D'],
        ['U+0000', '\u0000'],
        ['U+2800', '\u2800'],
    ])('rejects offensive comments containing %s', async (_name, char) => {
        // Arrange
        const insideWord = {
            rating: 1,
            comment: `mie${char}rda`,
        };

        const betweenWords = {
            rating: 1,
            comment: `Hola${char}mierda`,
        };

        // Act
        const first = await publish(insideWord);
        const second = await publish(betweenWords);

        // Assert
        expect(first.status).toBe(400);
        expect(first.body.code).toBe('VALIDATION_ERROR');
        expect(second.status).toBe(400);
        expect(second.body.code).toBe('VALIDATION_ERROR');
        expect(createReview).not.toHaveBeenCalled();
    });

    test('removes control characters before saving a comment', async () => {
        // Arrange
        const comment = 'Ho\u0000la';

        // Act
        const res = await publish({ rating: 5, comment });

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.comment).toBe('Hola');
        expect(createReview).toHaveBeenCalledWith(
            expect.objectContaining({
                comment: 'Hola',
            }),
            expect.objectContaining({
                transaction,
            }),
        );
    });

    test.each([
        ['multiple invisible characters', 'Hola\u200Bmie\u200Brda'],
        ['Hangul filler', 'Hola\u3164mierda'],
        ['combining grapheme joiner', 'Hola\u034Fmierda'],
        ['variation selector', 'Hola\uFE0Fmierda'],
    ])('rejects offensive comments hidden with %s', async (_name, comment) => {
        // Arrange
        const body = {
            rating: 5,
            comment,
        };

        // Act
        const res = await publish(body);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(createReview).not.toHaveBeenCalled();
    });

    test('preserves compound emojis and flags in comments', async () => {
        // Arrange
        const comment = 'Muy bien 👨‍👩‍👧‍👦 🇨🇴 👍🏽';

        // Act
        const res = await publish({ rating: 5, comment });

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.comment).toBe(comment);
    });
});
