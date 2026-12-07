import api from '../src/services/api';
import { hasPendingBalance } from '../src/services/reservationService';

// The service does not call the real API
jest.mock('../src/services/api', () => ({ get: jest.fn() }));

function page(reservations, totalPages) {
    return { data: { reservations, pagination: { totalPages } } };
}

beforeEach(() => {
    api.get.mockReset();
});

// #305: the reserve screen asks for the finished reservations, 100 per page,
// to know before the form is sent if there is a balance to pay
describe('hasPendingBalance (#305)', () => {
    test('finds a balance on the second page and stops before the third', async () => {
        // Arrange
        api.get
            .mockResolvedValueOnce(page([{ openStay: null }], 3))
            .mockResolvedValueOnce(page([{ openStay: { pendingBalance: 2000 } }], 3));

        // Act
        const found = await hasPendingBalance();

        // Assert
        expect(found).toBe(true);
        expect(api.get).toHaveBeenNthCalledWith(1, '/reservations', {
            params: { status: 'Finished', page: 1, limit: 100 },
        });
        expect(api.get).toHaveBeenNthCalledWith(2, '/reservations', {
            params: { status: 'Finished', page: 2, limit: 100 },
        });
        expect(api.get).toHaveBeenCalledTimes(2);
    });

    test('returns false after checking every page when there is no debt', async () => {
        // Arrange
        api.get
            .mockResolvedValueOnce(page([{ openStay: { pendingBalance: 0 } }], 2))
            .mockResolvedValueOnce(page([{ openStay: null }], 2));

        // Act
        const found = await hasPendingBalance();

        // Assert
        expect(found).toBe(false);
        expect(api.get).toHaveBeenCalledTimes(2);
    });

    test('an empty history returns false after one request', async () => {
        // Arrange
        api.get.mockResolvedValueOnce(page([], 0));

        // Act
        const found = await hasPendingBalance();

        // Assert
        expect(found).toBe(false);
        expect(api.get).toHaveBeenCalledTimes(1);
    });

    test('missing pagination stops the search after the first page', async () => {
        // Arrange
        api.get.mockResolvedValueOnce({ data: { reservations: [] } });

        // Act
        const found = await hasPendingBalance();

        // Assert
        expect(found).toBe(false);
        expect(api.get).toHaveBeenCalledTimes(1);
    });
});
