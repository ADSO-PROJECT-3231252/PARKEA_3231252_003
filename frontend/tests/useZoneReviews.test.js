import { act, renderHook, waitFor } from '@testing-library/react';
import useZoneReviews from '../src/hooks/useZoneReviews';
import { getZoneReviews } from '../src/services/reviewService';

// #491 (HU-36): the hook that reads the reviews of a zone, with the service
// mocked, so no test calls the real API
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn() }));

const review = (id) => ({ id, rating: 4, comment: null, author: 'Laura M.', ownerReply: null, repliedAt: null, createdAt: '2026-12-13T15:00:00.000Z' });

// A request whose answer the test decides when to send
function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, answer: (reviews) => act(async () => resolve({ data: { reviews } })) };
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('useZoneReviews (#491)', () => {
    test('reads the reviews of the zone and stops loading', async () => {
        // Arrange
        getZoneReviews.mockResolvedValue({ data: { reviews: [review('a')] } });

        // Act
        const { result } = renderHook(() => useZoneReviews('zone-1'));

        // Assert
        expect(result.current.loading).toBe(true);
        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.reviews).toEqual([review('a')]);
        expect(getZoneReviews).toHaveBeenCalledWith('zone-1');
    });

    test('an old answer that arrives after a newer one does not replace it', async () => {
        // Arrange: the first read is slow, and the list is read again
        const first = deferred();
        const second = deferred();
        getZoneReviews.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        const { result } = renderHook(() => useZoneReviews('zone-1'));
        act(() => {
            result.current.reload();
        });

        // Act: the new answer arrives first, then the old one
        await second.answer([review('new')]);
        await first.answer([review('old')]);

        // Assert
        expect(result.current.reviews).toEqual([review('new')]);
        expect(result.current.loading).toBe(false);
    });

    test('an old failure that arrives after a newer answer does not replace it', async () => {
        // Arrange
        let fail;
        const first = new Promise((_, reject) => { fail = reject; });
        const second = deferred();
        getZoneReviews.mockReturnValueOnce(first).mockReturnValueOnce(second.promise);
        const { result } = renderHook(() => useZoneReviews('zone-1'));
        act(() => {
            result.current.reload();
        });

        // Act
        await second.answer([review('new')]);
        await act(async () => fail(Object.assign(new Error('fail'), { response: { status: 500, data: { code: 'INTERNAL_ERROR' } } })));

        // Assert
        expect(result.current.failure).toBeNull();
        expect(result.current.reviews).toEqual([review('new')]);
    });

    test('"retry" shows the loading again and reads the reviews', async () => {
        // Arrange
        getZoneReviews.mockRejectedValueOnce(new Error('Network Error'));
        const { result } = renderHook(() => useZoneReviews('zone-1'));
        await waitFor(() => expect(result.current.failure).not.toBeNull());
        const next = deferred();
        getZoneReviews.mockReturnValueOnce(next.promise);

        // Act
        act(() => {
            result.current.retry();
        });

        // Assert
        expect(result.current.loading).toBe(true);
        expect(result.current.failure).toBeNull();
        await next.answer([review('a')]);
        expect(result.current.reviews).toEqual([review('a')]);
    });
});
