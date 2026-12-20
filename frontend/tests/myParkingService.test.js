import api from '../src/services/api';
import { getParkingSummary, getTodaysReservations } from '../src/services/myParkingService';

// #487 (HU-34): the requests of "Mi parqueadero", with the real service and a
// mock of the HTTP client, so no test calls the real API
jest.mock('../src/services/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockResolvedValue({ data: {} });
});

describe('The requests of "Mi parqueadero" (#487)', () => {
    test('the summary asks GET /my-parking/zones/:id/summary', async () => {
        // Arrange
        const response = { data: { incomeToday: 0 } };
        api.get.mockResolvedValue(response);

        // Act
        const result = await getParkingSummary('zone-1');

        // Assert
        expect(api.get).toHaveBeenCalledWith('/my-parking/zones/zone-1/summary');
        expect(result).toBe(response);
    });

    test('"Reservas de hoy" without a search sends no search', async () => {
        // Act
        await getTodaysReservations('zone-1');

        // Assert
        expect(api.get).toHaveBeenCalledWith('/my-parking/zones/zone-1/reservations', { params: {} });
    });

    test('a search of only spaces is not sent', async () => {
        // Act
        await getTodaysReservations('zone-1', '   ');

        // Assert
        expect(api.get).toHaveBeenCalledWith('/my-parking/zones/zone-1/reservations', { params: {} });
    });

    test('the search goes without the spaces of its ends, with the signal that cancels it', async () => {
        // Arrange
        const { signal } = new AbortController();

        // Act
        await getTodaysReservations('zone-1', '  ght 421 ', { signal });

        // Assert: the API cleans the spaces and hyphens inside it
        expect(api.get).toHaveBeenCalledWith('/my-parking/zones/zone-1/reservations', { params: { search: 'ght 421' }, signal });
    });
});
