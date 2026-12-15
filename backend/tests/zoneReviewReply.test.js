const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Usuario, ZoneReview, ZoneAdmin, sequelize } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const ZONE_ID = '22222222-2222-4222-8222-222222222222';
const REVIEW_ID = '33333333-3333-4333-8333-333333333333';

const url = `/api/my-parking/reviews/${REVIEW_ID}/reply`;

const tokenFor = (session = 'admin') => jwt.sign({
    id: ADMIN_ID,
    rol: 'zone_admin',
    session,
}, process.env.JWT_SECRET);

const reply = (body, token = tokenFor()) => request(app)
    .post(url)
    .set('Authorization', `Bearer ${token}`)
    .send(body);

let findUser;
let findReview;
let findAdmin;
let updateReview;
let transaction;

beforeEach(() => {
    transaction = {
        LOCK: { UPDATE: 'UPDATE' },
    };

    jest.spyOn(sequelize, 'transaction').mockImplementation(
        async (callback) => callback(transaction),
    );

    findUser = jest.spyOn(Usuario, 'findByPk').mockResolvedValue({
        id: ADMIN_ID,
        isActive: true,
        passwordVersion: 0,
        termsVersion: TERMS_VERSION,
        roleId: 2,
        role: { name: 'zone_admin' },
    });

    updateReview = jest.fn().mockResolvedValue({});

    findReview = jest.spyOn(ZoneReview, 'findByPk').mockResolvedValue({
        id: REVIEW_ID,
        zoneId: ZONE_ID,
        ownerReply: null,
        isHidden: false,
        update: updateReview,
    });

    findAdmin = jest.spyOn(ZoneAdmin, 'findOne').mockResolvedValue({
        id: ADMIN_ID,
        zoneId: ZONE_ID,
    });
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('Zone administrator replies to reviews (HU-36, #490)', () => {
    test('allows an administrator to reply to a managed zone review', async () => {
        // Arrange
        const body = { reply: 'Thank you for your review' };

        // Act
        const res = await reply(body);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.review.id).toBe(REVIEW_ID);
        expect(res.body.review.ownerReply).toBe(body.reply);
        expect(res.body.review.repliedAt).toBeDefined();

        expect(updateReview).toHaveBeenCalledWith({
            ownerReply: body.reply,
            repliedAt: expect.any(Date),
        }, { transaction });
    });

    test('checks that the administrator manages the reviewed zone', async () => {
        // Arrange
        const body = { reply: 'Thank you' };

        // Act
        const res = await reply(body);

        // Assert
        expect(res.status).toBe(200);
        expect(findAdmin).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    userId: ADMIN_ID,
                    zoneId: ZONE_ID,
                },
                transaction,
            }),
        );
    });

    test('locks the review before saving the reply', async () => {
        // Arrange
        const body = { reply: 'Thank you' };

        // Act
        await reply(body);

        // Assert
        expect(findReview).toHaveBeenCalledWith(REVIEW_ID, {
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
    });

    test('rejects a request without authentication', async () => {
        // Arrange
        const body = { reply: 'Thank you' };

        // Act
        const res = await request(app).post(url).send(body);

        // Assert
        expect(res.status).toBe(401);
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('rejects a zone administrator with a user session', async () => {
        // Arrange
        const token = tokenFor('user');

        // Act
        const res = await reply({ reply: 'Thank you' }, token);

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('WRONG_SESSION');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test.each(['user', 'admin'])(
        'rejects the %s role',
        async (role) => {
            // Arrange
            findUser.mockResolvedValue({
                id: ADMIN_ID,
                isActive: true,
                passwordVersion: 0,
                termsVersion: TERMS_VERSION,
                roleId: 1,
                role: { name: role },
            });

            // Act
            const res = await reply({ reply: 'Thank you' });

            // Assert
            expect(res.status).toBe(403);
            expect(res.body.code).toBe('FORBIDDEN_ROLE');
            expect(updateReview).not.toHaveBeenCalled();
        },
    );

    test('rejects a review that does not exist', async () => {
        // Arrange
        findReview.mockResolvedValue(null);

        // Act
        const res = await reply({ reply: 'Thank you' });

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('REVIEW_NOT_FOUND');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('rejects a review of another administrator zone', async () => {
        // Arrange
        findAdmin.mockResolvedValue(null);

        // Act
        const res = await reply({ reply: 'Thank you' });

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('REVIEW_NOT_FOUND');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('rejects a hidden review', async () => {
        // Arrange
        findReview.mockResolvedValue({
            id: REVIEW_ID,
            zoneId: ZONE_ID,
            ownerReply: null,
            isHidden: true,
            update: updateReview,
        });

        // Act
        const res = await reply({ reply: 'Thank you' });

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('REVIEW_NOT_FOUND');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('rejects a second reply to the same review', async () => {
        // Arrange
        findReview.mockResolvedValue({
            id: REVIEW_ID,
            zoneId: ZONE_ID,
            ownerReply: 'Previous reply',
            isHidden: false,
            update: updateReview,
        });

        // Act
        const res = await reply({ reply: 'Another reply' });

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('REVIEW_ALREADY_ANSWERED');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test.each(['', '   ', null, undefined, 123])(
        'rejects an invalid reply: %p',
        async (value) => {
            // Arrange
            const body = { reply: value };

            // Act
            const res = await reply(body);

            // Assert
            expect(res.status).toBe(400);
            expect(res.body.code).toBe('VALIDATION_ERROR');
            expect(updateReview).not.toHaveBeenCalled();
        },
    );

    test('rejects replies longer than 500 characters', async () => {
        // Arrange
        const body = { reply: 'a'.repeat(501) };

        // Act
        const res = await reply(body);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('accepts a reply with exactly 500 characters', async () => {
        // Arrange
        const body = { reply: 'a'.repeat(500) };

        // Act
        const res = await reply(body);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.review.ownerReply).toHaveLength(500);
    });

    test('rejects offensive replies', async () => {
        // Arrange
        const body = { reply: 'Eres un pendejo' };

        // Act
        const res = await reply(body);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('trims the administrator reply before saving it', async () => {
        // Arrange
        const body = { reply: '   Thank you   ' };

        // Act
        const res = await reply(body);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.review.ownerReply).toBe('Thank you');
        expect(updateReview).toHaveBeenCalledWith({
            ownerReply: 'Thank you',
            repliedAt: expect.any(Date),
        }, { transaction });
    });

    test.each([
        ['zero-width space', '\u200B'],
        ['zero-width joiner', '\u200D'],
        ['control characters', '\u0000'],
        ['mixed invisible characters', ' \u200B\u200D\u0000 '],
    ])('rejects a reply containing only %s', async (name, value) => {
        // Arrange
        const body = { reply: value };

        // Act
        const res = await reply(body);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('checks the 500 character limit after trimming the reply', async () => {
        // Arrange
        const text = 'a'.repeat(500);

        // Act
        const res = await reply({ reply: `   ${text}   ` });

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.review.ownerReply).toBe(text);
    });

    test('accepts a reply with 500 emojis', async () => {
        // Arrange
        const text = '😀'.repeat(500);

        // Act
        const res = await reply({ reply: text });

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.review.ownerReply).toBe(text);
    });

    test('rejects a reply with 501 emojis', async () => {
        // Arrange
        const text = '😀'.repeat(501);

        // Act
        const res = await reply({ reply: text });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('preserves compound emojis in administrator replies', async () => {
        // Arrange
        const text = 'Thank you 👨‍👩‍👧‍👦';

        // Act
        const res = await reply({ reply: text });

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.review.ownerReply).toBe(text);
    });

    test('rejects an administrator deactivated after authentication', async () => {
        // Arrange
        findUser.mockResolvedValueOnce({
            id: ADMIN_ID,
            isActive: true,
            passwordVersion: 0,
            termsVersion: TERMS_VERSION,
            roleId: 2,
            role: { name: 'zone_admin' },
        });

        findUser.mockResolvedValueOnce({
            id: ADMIN_ID,
            isActive: false,
            roleId: 2,
        });

        // Act
        const res = await reply({ reply: 'Thank you' });

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('ACCOUNT_DEACTIVATED');
        expect(findUser).toHaveBeenNthCalledWith(
            2,
            ADMIN_ID,
            expect.objectContaining({
                transaction,
                lock: transaction.LOCK.UPDATE,
            }),
        );
        expect(updateReview).not.toHaveBeenCalled();
    });

    test.each([
        ['U+200B', '\u200B'],
        ['U+00AD', '\u00AD'],
        ['U+2060', '\u2060'],
        ['U+200C', '\u200C'],
        ['U+FEFF', '\uFEFF'],
        ['U+200D', '\u200D'],
        ['U+0000', '\u0000'],
        ['U+2800', '\u2800'],
    ])('rejects offensive replies containing %s', async (_name, char) => {
        // Arrange
        const insideWord = {
            reply: `mie${char}rda`,
        };

        const betweenWords = {
            reply: `Hola${char}mierda`,
        };

        // Act
        const first = await reply(insideWord);
        const second = await reply(betweenWords);

        // Assert
        expect(first.status).toBe(400);
        expect(first.body.code).toBe('VALIDATION_ERROR');
        expect(second.status).toBe(400);
        expect(second.body.code).toBe('VALIDATION_ERROR');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('removes control characters before saving a reply', async () => {
        // Arrange
        const text = 'Ho\u0000la';

        // Act
        const res = await reply({ reply: text });

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.review.ownerReply).toBe('Hola');
        expect(updateReview).toHaveBeenCalledWith({
            ownerReply: 'Hola',
            repliedAt: expect.any(Date),
        }, { transaction });
    });

    test('rejects a reply containing only a blank Braille character', async () => {
        // Arrange
        const body = { reply: '\u2800' };

        // Act
        const res = await reply(body);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('rejects an administrator whose role changed after authentication', async () => {
        // Arrange
        findUser.mockResolvedValueOnce({
            id: ADMIN_ID,
            isActive: true,
            passwordVersion: 0,
            termsVersion: TERMS_VERSION,
            roleId: 2,
            role: { name: 'zone_admin' },
        });

        findUser.mockResolvedValueOnce({
            id: ADMIN_ID,
            isActive: true,
            roleId: 1,
        });

        // Act
        const res = await reply({ reply: 'Thank you' });

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('FORBIDDEN_ROLE');
        expect(findUser).toHaveBeenNthCalledWith(
            2,
            ADMIN_ID,
            expect.objectContaining({
                transaction,
                lock: transaction.LOCK.UPDATE,
            }),
        );
        expect(updateReview).not.toHaveBeenCalled();
    });

    test.each([
        ['multiple invisible characters', 'Hola\u200Bmie\u200Brda'],
        ['Hangul filler', 'Hola\u3164mierda'],
        ['combining grapheme joiner', 'Hola\u034Fmierda'],
        ['variation selector', 'Hola\uFE0Fmierda'],
    ])('rejects offensive replies hidden with %s', async (_name, text) => {
        // Arrange
        const body = { reply: text };

        // Act
        const res = await reply(body);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(updateReview).not.toHaveBeenCalled();
    });

    test('preserves compound emojis and flags in replies', async () => {
        // Arrange
        const text = 'Muy bien 👨‍👩‍👧‍👦 🇨🇴 👍🏽';

        // Act
        const res = await reply({ reply: text });

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.review.ownerReply).toBe(text);
    });
});
