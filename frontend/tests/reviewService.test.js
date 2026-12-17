import api from '../src/services/api';
import { createReview, getZoneReviews, hideReview, replyToReview } from '../src/services/reviewService';

// #491 (HU-36): the requests of the reviews, with the real service and a mock
// of the HTTP client, so no test calls the real API
jest.mock('../src/services/api', () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() },
}));

beforeEach(() => {
    jest.clearAllMocks();
});

describe('The requests of the reviews (#491)', () => {
    test('the reviews of a zone are GET /zones/:id/reviews', async () => {
        // Arrange
        const response = { data: { reviews: [] } };
        api.get.mockResolvedValue(response);

        // Act
        const result = await getZoneReviews('zone-1');

        // Assert
        expect(api.get).toHaveBeenCalledWith('/zones/zone-1/reviews');
        expect(result).toBe(response);
    });

    test('a review is POST /reservations/:id/review with the stars and the comment', async () => {
        // Arrange
        api.post.mockResolvedValue({ data: {} });

        // Act
        await createReview('res-1', { rating: 4, comment: null, extra: 'not sent' });

        // Assert
        expect(api.post).toHaveBeenCalledWith('/reservations/res-1/review', { rating: 4, comment: null });
    });

    test('a reply is POST /my-parking/reviews/:id/reply with the text in reply', async () => {
        // Arrange
        api.post.mockResolvedValue({ data: {} });

        // Act
        await replyToReview('rev-1', 'Gracias');

        // Assert
        expect(api.post).toHaveBeenCalledWith('/my-parking/reviews/rev-1/reply', { reply: 'Gracias' });
    });

    test('hiding is PATCH /admin/reviews/:id/hide without a body', async () => {
        // Arrange
        api.patch.mockResolvedValue({ data: {} });

        // Act
        await hideReview('rev-1');

        // Assert
        expect(api.patch).toHaveBeenCalledWith('/admin/reviews/rev-1/hide');
    });
});
