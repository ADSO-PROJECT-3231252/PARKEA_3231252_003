const request = require('supertest');
const { Zona, ZoneReview, Usuario } = require('../src/models');
const app = require('../src/app');

const ZONE_ID = '11111111-1111-4111-8111-111111111111';
const REVIEW_ID = '22222222-2222-4222-8222-222222222222';

const url = `/api/zones/${ZONE_ID}/reviews`;

const review = (values = {}) => ({
    id: REVIEW_ID,
    rating: 5,
    comment: 'Excellent service',
    ownerReply: null,
    repliedAt: null,
    created_at: new Date('2026-12-13T14:00:00.000Z'),
    author: {
        fullName: 'Laura Martínez',
        email: 'laura@example.test',
        documentNumber: '123456789',
    },
    ...values,
});

let findZone;
let findReviews;

beforeEach(() => {
    findZone = jest.spyOn(Zona, 'findByPk').mockResolvedValue({
        id: ZONE_ID,
    });

    findReviews = jest.spyOn(ZoneReview, 'findAll').mockResolvedValue([
        review(),
    ]);
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('Public zone reviews (HU-36, #490)', () => {
    test('returns reviews without requiring a session', async () => {
        // Arrange
        const expectedRating = 5;

        // Act
        const res = await request(app).get(url);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reviews).toHaveLength(1);
        expect(res.body.reviews[0].rating).toBe(expectedRating);
        expect(res.body.reviews[0].comment).toBe('Excellent service');
    });

    test('returns 404 when the zone does not exist', async () => {
        // Arrange
        findZone.mockResolvedValue(null);

        // Act
        const res = await request(app).get(url);

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('ZONE_NOT_FOUND');
        expect(findReviews).not.toHaveBeenCalled();
    });

    test('returns an empty list when there are no reviews', async () => {
        // Arrange
        findReviews.mockResolvedValue([]);

        // Act
        const res = await request(app).get(url);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reviews).toEqual([]);
    });

    test('only queries visible reviews of the requested zone', async () => {
        // Arrange
        const expectedWhere = {
            zoneId: ZONE_ID,
            isHidden: false,
        };

        // Act
        await request(app).get(url);

        // Assert
        expect(findReviews).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expectedWhere,
            }),
        );
    });

    test('shortens the author name before returning it', async () => {
        // Arrange
        findReviews.mockResolvedValue([
            review({ author: { fullName: 'Laura Martínez' } }),
        ]);

        // Act
        const res = await request(app).get(url);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reviews[0].author).toBe('Laura M.');
    });

    test('handles compound names and extra spaces', async () => {
        // Arrange
        findReviews.mockResolvedValue([
            review({ author: { fullName: '  Juan Carlos   Pérez López  ' } }),
        ]);

        // Act
        const res = await request(app).get(url);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reviews[0].author).toBe('Juan L.');
    });

    test('does not expose private account information', async () => {
        // Arrange
        findReviews.mockResolvedValue([
            review({
                userId: 'private-user-id',
                reservationId: 'private-reservation-id',
                hiddenBy: 'private-admin-id',
            }),
        ]);

        // Act
        const res = await request(app).get(url);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reviews[0]).toEqual({
            id: REVIEW_ID,
            rating: 5,
            comment: 'Excellent service',
            author: 'Laura M.',
            ownerReply: null,
            repliedAt: null,
            createdAt: '2026-12-13T14:00:00.000Z',
        });
        expect(res.text).not.toContain('Laura Martínez');
        expect(res.text).not.toContain('laura@example.test');
        expect(res.text).not.toContain('123456789');
    });

    test('only requests the author name from the user model', async () => {
        // Arrange
        const expectedAuthor = {
            model: Usuario,
            as: 'author',
            attributes: ['fullName'],
        };

        // Act
        await request(app).get(url);

        // Assert
        expect(findReviews).toHaveBeenCalledWith(
            expect.objectContaining({
                include: [expectedAuthor],
            }),
        );
    });

    test('returns the administrator reply and its date', async () => {
        // Arrange
        findReviews.mockResolvedValue([
            review({
                ownerReply: 'Thank you for your review',
                repliedAt: new Date('2026-12-13T15:00:00.000Z'),
            }),
        ]);

        // Act
        const res = await request(app).get(url);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body.reviews[0].ownerReply).toBe('Thank you for your review');
        expect(res.body.reviews[0].repliedAt).toBe('2026-12-13T15:00:00.000Z');
    });

    test('requests the newest reviews first', async () => {
        // Arrange
        const expectedOrder = [
            ['created_at', 'DESC'],
            ['id', 'DESC'],
        ];

        // Act
        await request(app).get(url);

        // Assert
        expect(findReviews).toHaveBeenCalledWith(
            expect.objectContaining({
                order: expectedOrder,
            }),
        );
    });
});
