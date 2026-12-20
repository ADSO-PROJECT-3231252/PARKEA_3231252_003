import { render, screen } from '@testing-library/react';
import L from 'leaflet';
import { Marker, useMap, useMapEvents } from 'react-leaflet';
import LocationPicker from '../src/components/LocationPicker';

jest.mock('react-leaflet', () => ({
    MapContainer: ({ children }) => children,
    TileLayer: () => null,
    ZoomControl: () => null,
    Marker: jest.fn(() => null),
    useMap: jest.fn(),
    useMapEvents: jest.fn(),
}));

function openMap(width) {
    const map = L.map(document.createElement('div'), { center: [4.83, -75.67], zoom: 13 });
    // jsdom has no layout. Leaflet still calculates the zoom from these dimensions.
    const size = jest.spyOn(map, 'getSize').mockReturnValue(L.point(width, 280));
    useMap.mockReturnValue(map);
    const view = render(<LocationPicker position={null} onPick={jest.fn()} focusKey={0} />);
    return { map, size, unmount: view.unmount };
}

test('shrinking the zone map gives the same minimum zoom as opening it at that width', () => {
    const small = openMap(320);
    const expected = small.map.getMinZoom();
    small.unmount();
    small.map.remove();

    const wide = openMap(640);
    try {
        expect(wide.map.getMinZoom()).toBeGreaterThan(expected);
        wide.size.mockReturnValue(L.point(320, 280));
        wide.map.fire('resize');
        expect(wide.map.getMinZoom()).toBe(expected);
    } finally {
        wide.unmount();
        wide.map.remove();
    }
});

// #487 (HU-34 AC-06): a zone administrator sees where the zone is, and the
// map does not let them move it
describe('The map of a zone that cannot be moved (#487)', () => {
    let map;

    beforeEach(() => {
        jest.clearAllMocks();
        map = L.map(document.createElement('div'), { center: [4.83, -75.67], zoom: 13 });
        jest.spyOn(map, 'getSize').mockReturnValue(L.point(640, 280));
        useMap.mockReturnValue(map);
    });

    afterEach(() => map.remove());

    test('the pin is not dragged and a click places nothing', () => {
        // Act
        render(<LocationPicker position={[4.8133, -75.6961]} readOnly />);

        // Assert
        expect(Marker).toHaveBeenCalled();
        expect(Marker.mock.calls.at(-1)[0]).toMatchObject({ position: [4.8133, -75.6961], draggable: false });
        expect(useMapEvents).not.toHaveBeenCalled();
    });

    test('without a location it does not ask to click the map', () => {
        // Act
        render(<LocationPicker position={null} readOnly />);

        // Assert
        expect(screen.queryByText('Haz clic donde está la zona')).not.toBeInTheDocument();
        expect(Marker).not.toHaveBeenCalled();
    });

    test('the map of the forms of the super admin still moves the pin', () => {
        // Act
        render(<LocationPicker position={[4.8133, -75.6961]} onPick={jest.fn()} focusKey={0} />);

        // Assert
        expect(Marker.mock.calls.at(-1)[0]).toMatchObject({ draggable: true });
        expect(useMapEvents).toHaveBeenCalled();
    });
});
