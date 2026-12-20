const jwt = require('jsonwebtoken');
const request = require('supertest');
const { Usuario, ZoneReview, AdminActionLog, sequelize } = require('../src/models');
const app = require('../src/app');
const { TERMS_VERSION } = require('../src/constants/terms');

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const ZONE_ID = '22222222-2222-4222-8222-222222222222';
const REVIEW_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '44444444-4444-4444-8444-444444444444';

const url = `/api/admin/reviews/${REVIEW_ID}/hide`;

const tokenFor = (session = 'admin') => jwt.sign({
    id: ADMIN_ID,
    rol: 'admin',
    session,
}, process.env.JWT_SECRET);

const hide = (token = tokenFor()) => request(app)
    .patch(url)
    .set('Authorization', `Bearer ${token}`)
    .send({});

let findUser;
let findReview;
let updateReview;
let createLog;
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
        roleId: 1,
        role: { name: 'admin' },
    });

    updateReview = jest.fn().mockResolvedValue({});

    findReview = jest.spyOn(ZoneReview, 'findByPk').mockResolvedValue({
        id: REVIEW_ID,
        userId: USER_ID,
        zoneId: ZONE_ID,
        isHidden: false,
        comment: 'Original review',
        update: updateReview,
    });

    createLog = jest.spyOn(AdminActionLog, 'create').mockResolvedValue({});
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('Hiding zone reviews (HU-36, #490)', () => {
    test('allows the super administrator to hide a review', async () => {
        // Arrange
        const token = tokenFor();

        // Act
        const res = await hide(token);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.review.id).toBe(REVIEW_ID);
        expect(res.body.review.isHidden).toBe(true);
        expect(res.body.review.hiddenAt).toBeDefined();

        expect(updateReview).toHaveBeenCalledWith({
            isHidden: true,
            hiddenBy: ADMIN_ID,
            hiddenAt: expect.any(Date),
        }, { transaction });
    });

    test('records the moderation action in the audit log', async () => {
        // Arrange
        const token = tokenFor();

        // Act
        const res = await hide(token);

        // Assert
        expect(res.status).toBe(200);
        expect(createLog).toHaveBeenCalledTimes(1);
        expect(createLog).toHaveBeenCalledWith({
            adminId: ADMIN_ID,
            targetUserId: USER_ID,
            targetZoneId: ZONE_ID,
            action: 'review_hidden',
            details: `Review hidden: ${REVIEW_ID}`,
        }, { transaction });
    });

    test('does not copy the original comment into the audit log', async () => {
        // Arrange
        const token = tokenFor();

        // Act
        await hide(token);

        // Assert
        const log = createLog.mock.calls[0][0];

        expect(log.details).not.toContain('Original review');
        expect(log.details).toContain(REVIEW_ID);
    });

    test('uses the same transaction for the review and audit log', async () => {
        // Arrange
        const token = tokenFor();

        // Act
        await hide(token);

        // Assert
        expect(sequelize.transaction).toHaveBeenCalledTimes(1);
        expect(updateReview.mock.calls[0][1].transaction).toBe(transaction);
        expect(createLog.mock.calls[0][1].transaction).toBe(transaction);
    });

    test('locks the review before hiding it', async () => {
        // Arrange
        const token = tokenFor();

        // Act
        await hide(token);

        // Assert
        expect(findReview).toHaveBeenCalledWith(REVIEW_ID, {
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
    });

    test('rejects a request without authentication', async () => {
        // Arrange
        const endpoint = url;

        // Act
        const res = await request(app).patch(endpoint);

        // Assert
        expect(res.status).toBe(401);
        expect(updateReview).not.toHaveBeenCalled();
        expect(createLog).not.toHaveBeenCalled();
    });

    test.each(['user', 'zone_admin'])(
        'rejects the %s role',
        async (role) => {
            // Arrange
            findUser.mockResolvedValue({
                id: ADMIN_ID,
                isActive: true,
                passwordVersion: 0,
                termsVersion: TERMS_VERSION,
                roleId: 2,
                role: { name: role },
            });

            // Act
            const res = await hide();

            // Assert
            expect(res.status).toBe(403);
            expect(res.body.code).toBe('FORBIDDEN_ROLE');
            expect(updateReview).not.toHaveBeenCalled();
            expect(createLog).not.toHaveBeenCalled();
        },
    );

    test('rejects an administrator with a user session', async () => {
        // Arrange
        const token = tokenFor('user');

        // Act
        const res = await hide(token);

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('WRONG_SESSION');
        expect(updateReview).not.toHaveBeenCalled();
        expect(createLog).not.toHaveBeenCalled();
    });

    test('returns 404 when the review does not exist', async () => {
        // Arrange
        findReview.mockResolvedValue(null);

        // Act
        const res = await hide();

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('REVIEW_NOT_FOUND');
        expect(updateReview).not.toHaveBeenCalled();
        expect(createLog).not.toHaveBeenCalled();
    });

    test('rejects an already hidden review without another audit entry', async () => {
        // Arrange
        findReview.mockResolvedValue({
            id: REVIEW_ID,
            userId: USER_ID,
            zoneId: ZONE_ID,
            isHidden: true,
            update: updateReview,
        });

        // Act
        const res = await hide();

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('REVIEW_ALREADY_HIDDEN');
        expect(updateReview).not.toHaveBeenCalled();
        expect(createLog).not.toHaveBeenCalled();
    });

    test('rejects an account deactivated after authentication', async () => {
        // Arrange
        findUser.mockResolvedValueOnce({
            id: ADMIN_ID,
            isActive: true,
            passwordVersion: 0,
            termsVersion: TERMS_VERSION,
            roleId: 1,
            role: { name: 'admin' },
        });

        findUser.mockResolvedValueOnce({
            id: ADMIN_ID,
            isActive: false,
            roleId: 1,
        });

        // Act
        const res = await hide();

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('ACCOUNT_DEACTIVATED');
        expect(updateReview).not.toHaveBeenCalled();
        expect(createLog).not.toHaveBeenCalled();
    });

        test('rejects an administrator whose role changed after authentication', async () => {
        // Arrange
        findUser.mockResolvedValueOnce({
            id: ADMIN_ID,
            isActive: true,
            passwordVersion: 0,
            termsVersion: TERMS_VERSION,
            roleId: 1,
            role: { name: 'admin' },
        });

        findUser.mockResolvedValueOnce({
            id: ADMIN_ID,
            isActive: true,
            roleId: 2,
        });

        // Act
        const res = await hide();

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
        expect(createLog).not.toHaveBeenCalled();
    });
});
