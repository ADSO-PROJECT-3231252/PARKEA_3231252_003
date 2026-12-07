import api from '../src/services/api';
import { getVehicleBrands } from '../src/services/vehicleService';

// #429: the request of the brands of a vehicle type, with the real service and
// a mock of the HTTP client, so no test calls the real API
jest.mock('../src/services/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

beforeEach(() => {
    jest.clearAllMocks();
});

describe('The request of the brands of a type (#429)', () => {
    test('asks GET /vehicles/brands with the type in the query, and the signal that cancels it', async () => {
        // Arrange
        const response = { data: { vehicleType: 'tricycle', brands: [{ name: 'Bajaj', aliases: [] }] } };
        api.get.mockResolvedValue(response);
        const { signal } = new AbortController();

        // Act
        const result = await getVehicleBrands('tricycle', { signal });

        // Assert
        expect(api.get).toHaveBeenCalledTimes(1);
        expect(api.get).toHaveBeenCalledWith('/vehicles/brands', { params: { type: 'tricycle' }, signal });
        expect(result).toBe(response);
    });

    test('without a signal it still asks, and the type is not replaced by another option', async () => {
        // Arrange
        api.get.mockResolvedValue({ data: { vehicleType: 'car', brands: [] } });

        // Act
        await getVehicleBrands('car', { params: { type: 'truck' } });

        // Assert
        expect(api.get).toHaveBeenCalledWith('/vehicles/brands', { params: { type: 'car' } });
    });
});
