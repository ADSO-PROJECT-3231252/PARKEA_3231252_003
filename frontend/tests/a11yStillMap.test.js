import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import L from 'leaflet';
import { useMap } from 'react-leaflet';
import LocationPicker from '../src/components/LocationPicker';
import { useStillMap } from '../src/hooks/useStillMap';
import { DEFAULT_A11Y_PREFS, setA11yPrefs } from '../src/utils/a11yPrefs';

// #431: what Leaflet moves with JavaScript (the glide after a drag and the
// arrow keys) also stops with "Detener las animaciones", on a real map

const realMap = () => L.map(document.createElement('div'), { center: [4.81, -75.69], zoom: 13 });

// LocationPicker gets the real map below, as in LocationPicker.test.js
let mockMap;
jest.mock('react-leaflet', () => {
    const { useEffect } = jest.requireActual('react');
    return {
        MapContainer: ({ children, ref }) => {
            useEffect(() => ref?.(mockMap), [ref]);
            return children;
        },
        TileLayer: () => null,
        ZoomControl: () => null,
        Marker: () => null,
        useMap: jest.fn(),
        useMapEvents: () => null,
    };
});

beforeEach(() => {
    setA11yPrefs(DEFAULT_A11Y_PREFS);
});

afterAll(() => setA11yPrefs(DEFAULT_A11Y_PREFS));

test('by default the map keeps the behaviour of Leaflet', () => {
    // Arrange
    const map = realMap();

    // Act
    renderHook(() => useStillMap(map));

    // Assert
    expect(map.options.inertia).toBe(true);
    expect(Object.hasOwn(map, 'panBy')).toBe(false);
    expect(Object.hasOwn(map, 'panTo')).toBe(false);
});

test('with the animations stopped: no glide, and the arrows move it without animation', () => {
    // Arrange
    const map = realMap();
    const panBy = jest.spyOn(L.Map.prototype, 'panBy');
    const panTo = jest.spyOn(L.Map.prototype, 'panTo');
    setA11yPrefs({ ...DEFAULT_A11Y_PREFS, noMotion: true });

    // Act
    renderHook(() => useStillMap(map));
    // Even when the caller asks for the animation (the arrow keys do not, but
    // a later caller could), the hook wins
    map.panBy([80, 0], { duration: 0.25, animate: true });
    map.panTo([4.82, -75.7], { animate: true });

    // Assert
    expect(map.options.inertia).toBe(false);
    expect(panBy).toHaveBeenCalledWith([80, 0], { duration: 0.25, animate: false });
    expect(panTo).toHaveBeenCalledWith([4.82, -75.7], { animate: false });
    panBy.mockRestore();
    panTo.mockRestore();
});

test('turning the option off gives Leaflet its behaviour back', () => {
    // Arrange
    const map = realMap();
    setA11yPrefs({ ...DEFAULT_A11Y_PREFS, noMotion: true });
    renderHook(() => useStillMap(map));

    // Act
    act(() => setA11yPrefs(DEFAULT_A11Y_PREFS));

    // Assert
    expect(map.options.inertia).toBe(true);
    expect(Object.hasOwn(map, 'panBy')).toBe(false);
    expect(Object.hasOwn(map, 'panTo')).toBe(false);
});

test('when the system asks to reduce motion it stops too', () => {
    // Arrange
    const map = realMap();
    window.matchMedia = jest.fn((query) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
    }));

    // Act
    renderHook(() => useStillMap(map));

    // Assert
    expect(map.options.inertia).toBe(false);
    delete window.matchMedia;
});

test('without a map yet it does nothing', () => {
    expect(() => renderHook(() => useStillMap(null))).not.toThrow();
});

describe('"Centrar el mapa en la ubicación" of the map of a zone', () => {
    async function center() {
        mockMap = realMap();
        useMap.mockReturnValue(mockMap);
        const setView = jest.spyOn(mockMap, 'setView');
        const user = userEvent.setup();
        render(<LocationPicker position={[4.81, -75.69]} onPick={jest.fn()} focusKey={0} />);
        await act(async () => {});
        setView.mockClear();
        await user.click(screen.getByRole('button', { name: 'Centrar el mapa en la ubicación' }));
        return setView;
    }

    test('moves the map with an animation by default', async () => {
        expect(await center()).toHaveBeenCalledWith([4.81, -75.69], expect.any(Number), expect.objectContaining({ animate: true }));
        expect(mockMap.options.inertia).toBe(true);
    });

    test('jumps without the animation with "Detener las animaciones"', async () => {
        setA11yPrefs({ ...DEFAULT_A11Y_PREFS, noMotion: true });
        expect(await center()).toHaveBeenCalledWith([4.81, -75.69], expect.any(Number), expect.objectContaining({ animate: false }));
        // useStillMap also stops the glide of this map
        expect(mockMap.options.inertia).toBe(false);
    });
});
