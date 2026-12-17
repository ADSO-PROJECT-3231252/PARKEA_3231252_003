import { fireEvent, render, screen } from '@testing-library/react';
import L from 'leaflet';
import { useMap } from 'react-leaflet';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Header from '../src/components/Header';
import Login from '../src/pages/Login';
import Register from '../src/pages/Register';
import AdminLogin from '../src/pages/AdminLogin';
import ForgotPassword from '../src/pages/ForgotPassword';
import ResetPassword from '../src/pages/ResetPassword';
import CheckEmail from '../src/pages/CheckEmail';
import NotFound from '../src/pages/NotFound';
import LocationPicker from '../src/components/LocationPicker';
import ReservationConfirmation from '../src/pages/ReservationConfirmation';
import { AuthProvider } from '../src/context/AuthContext';
import { getReservation } from '../src/services/reservationService';

// #431: the boxes that grow, instead of overlapping or leaving the page, when
// the text is bigger (checked in the browser at 150 % and 320 px). jsdom has
// no layout, so these tests keep the classes that make it work.

jest.mock('../src/services/reservationService', () => ({ getReservation: jest.fn(), cancelReservation: jest.fn() }));

// The map of LocationPicker: its tiles never load, so it shows its error
jest.mock('react-leaflet', () => {
    const { useEffect } = jest.requireActual('react');
    return {
        MapContainer: ({ children }) => children,
        TileLayer: function MockTileLayer({ eventHandlers }) {
            useEffect(() => {
                for (let i = 0; i < 20; i += 1) eventHandlers.tileerror();
            }, [eventHandlers]);
            return null;
        },
        ZoomControl: () => null,
        Marker: () => null,
        useMap: jest.fn(),
        useMapEvents: () => null,
    };
});

beforeEach(() => {
    localStorage.clear();
});

describe('the header', () => {
    const renderHeader = (user) => {
        if (user) {
            localStorage.setItem('token', 'test-token');
            localStorage.setItem('user', JSON.stringify(user));
        }
        return render(
            <MemoryRouter>
                <AuthProvider>
                    <Header />
                </AuthProvider>
            </MemoryRouter>,
        );
    };

    test('of a visitor is at least 64 px high and grows with the text', () => {
        const { container } = renderHeader(null);
        const row = container.querySelector('header > div');
        expect(row).toHaveClass('min-h-16');
        expect(row).not.toHaveClass('h-16');
    });

    test('of a user: the row and the menu grow, and each link reaches the bottom of the header', () => {
        // Act
        const { container } = renderHeader({ id: 1, fullName: 'Laura Gómez', role: 'user' });

        // Assert
        expect(container.querySelector('header > div')).toHaveClass('min-h-16');
        const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
        expect(nav).toHaveClass('min-h-16', 'self-stretch');
        expect(nav).not.toHaveClass('h-16');
        const links = nav.querySelectorAll('a');
        expect(links.length).toBeGreaterThan(0);
        links.forEach((link) => {
            expect(link).toHaveClass('self-stretch', 'border-b-2');
            expect(link).not.toHaveClass('h-full');
        });
    });

    test('marks its menus, so index.css can show the menu of a phone up to 1023 px', () => {
        // Act
        renderHeader({ id: 1, fullName: 'Laura Gómez', role: 'user' });
        const button = screen.getByRole('button', { name: 'Abrir menú' });
        fireEvent.click(button);

        // Assert
        expect(screen.getByRole('navigation', { name: 'Navegación principal' })).toHaveAttribute('data-header-nav');
        expect(button).toHaveAttribute('data-header-menu-button');
        expect(screen.getByRole('navigation', { name: 'Navegación principal (móvil)' })).toHaveAttribute('data-header-mobile-nav');
    });
});

// The pages without a footer leave room at the end for the button of the
// panel themselves: the footer leaves 64 px, the button is 64 px from the bottom
test.each([
    ['/login', Login],
    ['/register', Register],
    ['/admin/login', AdminLogin],
    ['/forgot-password', ForgotPassword],
    ['/reset-password', ResetPassword],
    ['/reset-password?token=abc', ResetPassword],
    ['/check-email', CheckEmail],
    ['/no-existe', NotFound],
])('%s leaves 80 px free at the end for the button of the panel', (url, Page) => {
    // Act
    const { container } = render(
        <MemoryRouter initialEntries={[url]}>
            <AuthProvider>
                <Page />
            </AuthProvider>
        </MemoryRouter>,
    );

    // Assert
    const main = container.querySelector('main');
    expect(main).toHaveClass('pb-20');
    expect(main.className).not.toMatch(/\b(?:py|pb)-(?!20\b)/);
});

describe('the exit of a reservation', () => {
    const ID = 'aaaaaaaa-1111-4111-8111-111111111111';
    const reservation = (values) => ({
        id: ID,
        status: 'Active',
        spotNumber: 4,
        startTime: '2026-11-16T15:00:00.000Z',
        endTime: '2026-11-16T17:00:00.000Z',
        durationHours: 2,
        holdExpiresAt: null,
        openEnded: false,
        latestEndTime: '2026-11-16T17:00:00.000Z',
        openStay: null,
        zone: { id: 'zone-1', name: 'Centro', address: 'Calle 1 # 2-3', hourlyRate: '2000.00', latitude: 4.81, longitude: -75.69 },
        vehicle: { id: 'vehicle-1', plate: 'ABC123', brand: 'Mazda', model: '2', color: 'Gris' },
        paymentSummary: { zoneName: 'Centro', spotNumber: 4, hourlyRate: 2000, durationHours: 2, estimatedTotal: 4000, paidTotal: 4000, extensions: 0 },
        ...values,
    });

    const exitBlock = async (values = {}) => {
        getReservation.mockResolvedValue({ data: { reservation: reservation(values) } });
        render(
            <MemoryRouter initialEntries={[`/reservations/${ID}`]}>
                <Routes>
                    <Route path="/reservations/:id" element={<ReservationConfirmation />} />
                </Routes>
            </MemoryRouter>,
        );
        return (await screen.findByText('Salida')).parentElement.parentElement;
    };

    // #551: the exit is the second column of its row, which takes the columns
    // of the box, and it never grows wider than that column
    test('with an exit time, it never gets wider than its column of the box', async () => {
        const block = await exitBlock();
        expect(block).toHaveClass('min-w-0');
        expect(block.parentElement).toHaveClass('grid-cols-subgrid');
    });

    test('without an exit time, it can shrink and wrap', async () => {
        const block = await exitBlock({ endTime: null, openEnded: true });
        expect(block).toHaveClass('min-w-0');
        expect(block).not.toHaveClass('shrink-0');
    });
});

test('the error of the map of a zone scrolls inside its box instead of being cut', async () => {
    // Arrange: a real Leaflet map, as in LocationPicker.test.js
    useMap.mockReturnValue(L.map(document.createElement('div'), { center: [4.83, -75.67], zoom: 13 }));

    // Act
    render(<LocationPicker position={null} onPick={jest.fn()} focusKey={0} />);

    // Assert
    const error = (await screen.findByText(/No pudimos cargar el mapa/)).closest('[role="alert"]');
    expect(error).toHaveClass('absolute', 'inset-0', 'overflow-y-auto');
});
