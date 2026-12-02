import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminPanel from '../src/pages/AdminPanel';
import ZoneMap from '../src/components/ZoneMap';
import { DEFAULT_A11Y_PREFS, setA11yPrefs } from '../src/utils/a11yPrefs';
import {
    getDashboardAlerts,
    getDashboardMetrics,
    getPaymentsStatus,
    getRecentPayments,
    getReservationsByZone,
    getZoneOccupancy,
} from '../src/services/adminService';

// #431: what animates with JavaScript, and not with CSS, also stops when the
// option "Detener las animaciones" is on (or the system asks to reduce motion)

jest.mock('../src/services/adminService', () => ({
    getDashboardMetrics: jest.fn(),
    getReservationsByZone: jest.fn(),
    getZoneOccupancy: jest.fn(),
    getPaymentsStatus: jest.fn(),
    getRecentPayments: jest.fn(),
    getDashboardAlerts: jest.fn(),
}));


// matchMedia of a system that asks (or not) to reduce motion
const mockMatchMedia = (reduce) =>
    jest.fn((query) => ({
        matches: reduce && query === '(prefers-reduced-motion: reduce)',
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
    }));
// The props each bar of the chart got
const mockBars = [];
jest.mock('recharts', () => {
    const actual = jest.requireActual('recharts');
    const { cloneElement } = jest.requireActual('react');
    return {
        ...actual,
        ResponsiveContainer: ({ children }) => cloneElement(children, { width: 640, height: 260 }),
        Bar: (props) => {
            mockBars.push(props);
            return null;
        },
    };
});

// The map is not drawn: MapContainer hands a fake map to ZoneMap, to see how
// it is asked to move
const mockMap = { options: { inertia: true }, fitBounds: jest.fn(), setView: jest.fn(), closePopup: jest.fn() };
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
        Popup: () => null,
        useMap: () => mockMap,
    };
});

const zone = (id, latitude) => ({
    id,
    name: `Zona ${id}`,
    address: 'Calle 1 # 2-3',
    isActive: true,
    open24h: true,
    schedule: [],
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 10, availableSlots: 5, hourlyRate: 3000 }],
    latitude,
    longitude: '-75.6900000',
});

beforeEach(() => {
    jest.clearAllMocks();
    mockBars.length = 0;
    setA11yPrefs(DEFAULT_A11Y_PREFS);
    delete window.matchMedia;
});

afterAll(() => setA11yPrefs(DEFAULT_A11Y_PREFS));

describe('the chart of "Reservas por zona"', () => {
    function answer() {
        getDashboardMetrics.mockResolvedValue({ data: { metrics: { activeReservations: 1, revenue: 0, activeZones: 1, registeredUsers: 1 } } });
        getReservationsByZone.mockResolvedValue({ data: { reservationsByZone: [{ zoneId: 'z1', zoneName: 'Centro', reservationCount: 3 }] } });
        getZoneOccupancy.mockResolvedValue({ data: { occupancy: [] } });
        getPaymentsStatus.mockResolvedValue({ data: { paymentStatus: { Paid: 0, Pending: 0, Cancelled: 0, Refunded: 0 } } });
        getRecentPayments.mockResolvedValue({ data: { recentPayments: [] } });
        getDashboardAlerts.mockResolvedValue({ data: { alerts: [] } });
    }

    const renderPanel = async () => {
        render(
            <MemoryRouter>
                <AdminPanel />
            </MemoryRouter>,
        );
        await waitFor(() => expect(mockBars.length).toBeGreaterThan(0));
    };

    test('the bars grow by default', async () => {
        answer();
        await renderPanel();
        expect(mockBars.at(-1).isAnimationActive).toBe(true);
    });

    test('they do not grow with "Detener las animaciones", and grow again when it is turned off', async () => {
        // Arrange
        answer();
        setA11yPrefs({ ...DEFAULT_A11Y_PREFS, noMotion: true });

        // Act and Assert
        await renderPanel();
        expect(mockBars.at(-1).isAnimationActive).toBe(false);
        act(() => setA11yPrefs(DEFAULT_A11Y_PREFS));
        expect(mockBars.at(-1).isAnimationActive).toBe(true);
    });

    test('they do not grow when the system asks to reduce motion', async () => {
        answer();
        window.matchMedia = mockMatchMedia(true);
        await renderPanel();
        expect(mockBars.at(-1).isAnimationActive).toBe(false);
    });
});

describe('the map of the zones, "Ver todas las zonas"', () => {
    async function showAll() {
        const user = userEvent.setup();
        render(<ZoneMap zones={[zone('a', '4.8100000'), zone('b', '4.8200000')]} onReserve={jest.fn()} />);
        await act(async () => {});
        mockMap.fitBounds.mockClear();
        await user.click(screen.getByRole('button', { name: 'Ver todas las zonas' }));
        return mockMap.fitBounds.mock.calls[0][1];
    }

    test('moves the map with an animation by default', async () => {
        expect((await showAll()).animate).toBe(true);
        expect(mockMap.options.inertia).toBe(true);
    });

    test('jumps without the animation with "Detener las animaciones"', async () => {
        setA11yPrefs({ ...DEFAULT_A11Y_PREFS, noMotion: true });
        expect((await showAll()).animate).toBe(false);
        // useStillMap also stops the glide of this map
        expect(mockMap.options.inertia).toBe(false);
    });

    test('jumps without the animation when the system asks to reduce motion', async () => {
        window.matchMedia = mockMatchMedia(true);
        expect((await showAll()).animate).toBe(false);
    });
});
