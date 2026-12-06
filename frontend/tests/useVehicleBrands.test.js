import { act, renderHook } from '@testing-library/react';
import { useVehicleBrands } from '../src/hooks/useVehicleBrands';
import { getVehicleBrands } from '../src/services/vehicleService';

jest.mock('../src/services/vehicleService', () => ({ getVehicleBrands: jest.fn() }));

// #429: the list of brands of the chosen type, asked once per type
const CARS = [{ name: 'Mazda', aliases: [] }, { name: 'Volkswagen', aliases: ['VW'] }];
const TRUCKS = [{ name: 'Hino', aliases: [] }];
const answer = (vehicleType) => Promise.resolve({ data: { vehicleType, brands: vehicleType === 'car' ? CARS : TRUCKS } });
const serverError = { response: { data: { code: 'INTERNAL_ERROR' } } };

// Renders the hook with a type that the test can change
function renderBrands(vehicleType) {
    return renderHook(({ type }) => useVehicleBrands(type), { initialProps: { type: vehicleType } });
}

// Lets the answers of the API arrive
const settle = () => act(async () => {});

beforeEach(() => {
    getVehicleBrands.mockReset().mockImplementation(answer);
});

describe('useVehicleBrands (#429)', () => {
    test.each([[''], [undefined], [null]])('without a type (%p) it is idle and asks for nothing', (vehicleType) => {
        // Act
        const { result } = renderBrands(vehicleType);

        // Assert
        expect(result.current.state).toBe('idle');
        expect(getVehicleBrands).not.toHaveBeenCalled();
    });

    test('with a type it is loading, and then done with the list of the API', async () => {
        // Act
        const { result } = renderBrands('car');

        // Assert
        expect(result.current.state).toBe('loading');
        expect(getVehicleBrands).toHaveBeenCalledWith('car', { signal: expect.any(AbortSignal) });

        // Act
        await settle();

        // Assert
        expect(result.current).toMatchObject({ state: 'done', brands: CARS });
    });

    test('each list is asked once: going back to a type uses the list already loaded', async () => {
        // Arrange
        const { result, rerender } = renderBrands('car');
        await settle();
        rerender({ type: 'truck' });
        await settle();

        // Act
        rerender({ type: 'car' });

        // Assert: done at once, without loading again
        expect(result.current).toMatchObject({ state: 'done', brands: CARS });
        expect(getVehicleBrands.mock.calls.map(([type]) => type)).toEqual(['car', 'truck']);
    });

    test('a request whose type changed is cancelled, and its late answer is not kept', async () => {
        // Arrange: the list of cars arrives only when the test says so
        let arriveCars;
        const signals = {};
        getVehicleBrands.mockImplementation((vehicleType, { signal }) => {
            signals[vehicleType] = signal;
            if (vehicleType === 'car') return new Promise((resolve) => { arriveCars = resolve; });
            return answer(vehicleType);
        });
        const { result, rerender } = renderBrands('car');

        // Act
        rerender({ type: 'truck' });
        await settle();
        await act(async () => arriveCars({ data: { vehicleType: 'car', brands: CARS } }));

        // Assert
        expect(signals.car.aborted).toBe(true);
        expect(result.current).toMatchObject({ state: 'done', brands: TRUCKS });
    });

    test('a request whose type changed and that fails afterwards is not an error of the type', async () => {
        // Arrange: the request of cars fails after it was cancelled
        getVehicleBrands.mockImplementation((vehicleType, { signal }) => (vehicleType === 'car'
            ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('canceled'))))
            : answer(vehicleType)));
        const { result, rerender } = renderBrands('car');

        // Act
        rerender({ type: 'truck' });
        await settle();
        rerender({ type: 'car' });

        // Assert: cars are asked again, not shown as failed
        expect(result.current.state).toBe('loading');
        expect(getVehicleBrands.mock.calls.map(([type]) => type)).toEqual(['car', 'truck', 'car']);
    });

    test('an answer of the API with an error is an error, with true as its failure', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValueOnce(serverError);

        // Act
        const { result } = renderBrands('car');
        await settle();

        // Assert
        expect(result.current).toMatchObject({ state: 'error', failure: true });
    });

    test('no answer of the API is an error whose failure is noResponse', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValueOnce(new Error('Network Error'));

        // Act
        const { result } = renderBrands('car');
        await settle();

        // Assert
        expect(result.current).toMatchObject({ state: 'error', failure: 'noResponse' });
    });

    test.each([
        [{ vehicleType: 'car' }],
        [{ vehicleType: 'car', brands: 'Mazda' }],
        [null],
    ])('an answer without a list (%p) is an error, not a list without brands', async (data) => {
        // Arrange
        getVehicleBrands.mockResolvedValueOnce({ data });

        // Act
        const { result } = renderBrands('car');
        await settle();

        // Assert
        expect(result.current).toMatchObject({ state: 'error', failure: true });
    });

    test('a list that failed is not asked again by going back to its type', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValueOnce(serverError);
        const { result, rerender } = renderBrands('car');
        await settle();
        rerender({ type: 'truck' });
        await settle();

        // Act
        rerender({ type: 'car' });
        await settle();

        // Assert
        expect(result.current.state).toBe('error');
        expect(getVehicleBrands).toHaveBeenCalledTimes(2);
    });

    test('retry asks again for the list that failed, and the same function is kept between renders', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValueOnce(serverError);
        const { result, rerender } = renderBrands('car');
        await settle();
        const { retry } = result.current;

        // Act
        act(() => retry());

        // Assert
        expect(result.current.state).toBe('loading');

        // Act
        await settle();
        rerender({ type: 'car' });

        // Assert
        expect(result.current).toMatchObject({ state: 'done', brands: CARS });
        expect(result.current.retry).toBe(retry);
        expect(getVehicleBrands).toHaveBeenCalledTimes(2);
    });

    test('retry does not ask again for a list already loaded', async () => {
        // Arrange
        const { result } = renderBrands('car');
        await settle();

        // Act
        act(() => result.current.retry());
        await settle();

        // Assert
        expect(getVehicleBrands).toHaveBeenCalledTimes(1);
        expect(result.current.state).toBe('done');
    });
});
