import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Zones from '../src/pages/Zones';
import ReserveSpot from '../src/pages/ReserveSpot';
import { AuthProvider } from '../src/context/AuthContext';
import { getAvailabilityForHours, getZone, getZones } from '../src/services/zoneService';
import { getVehicles } from '../src/services/vehicleService';

// The screens do not call the real API
jest.mock('../src/services/zoneService', () => ({ getZone: jest.fn(), getZones: jest.fn(), getAvailabilityForHours: jest.fn() }));
jest.mock('../src/services/vehicleService', () => ({ getVehicles: jest.fn(), createVehicle: jest.fn(), getVehicleBrands: jest.fn() }));
jest.mock('../src/services/reservationService', () => ({ createReservation: jest.fn() }));

// jsdom cannot draw the map: its pieces only render what they hold, so the
// window of every pin is in the page, as if it were open
const mockClosePopup = jest.fn();
jest.mock('react-leaflet', () => ({
    MapContainer: ({ children }) => children,
    TileLayer: () => null,
    ZoomControl: () => null,
    Marker: ({ children }) => children,
    Popup: ({ children }) => children,
    useMap: () => ({ closePopup: mockClosePopup }),
}));

// HU-35 AC-03 and AC-06 (#489): the small version of the photo shows in the
// card of the zone list, in the window of the map and in "Reservar cupo";
// a zone without a photo shows as it did.

const API = 'http://localhost:3000/api';
const zone = (id, name, photoVersion) => ({
    id,
    name,
    address: 'Calle 1 # 2-3',
    availableSlots: 5,
    totalSlots: 10,
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 10, availableSlots: 5, hourlyRate: 3000 }],
    isActive: true,
    open24h: true,
    schedule: [],
    latitude: '4.8100000',
    longitude: '-75.6900000',
    photoVersion,
});
const CENTRO = zone('zone-centro', 'Centro', 3);
const OLAYA = zone('zone-olaya', 'Parque Olaya', null);
const thumbnailOf = (id, version) => `${API}/zones/${id}/photo/thumbnail?v=${version}`;

function renderZones(view = 'list') {
    getZones.mockResolvedValue({ data: { zones: [CENTRO, OLAYA] } });
    render(
        <MemoryRouter initialEntries={[view === 'map' ? '/zones?view=map' : '/zones']}>
            <AuthProvider>
                <Routes>
                    <Route path="/zones" element={<Zones />} />
                </Routes>
            </AuthProvider>
        </MemoryRouter>,
    );
}

beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
});

describe('The photo in the zone list (HU-35 AC-03)', () => {
    test('the card of a zone with a photo shows its small version first; the other card shows as it did', async () => {
        // Act
        renderZones();
        await screen.findByRole('heading', { name: 'Centro' });

        // Assert
        const photo = screen.getByRole('button', { name: 'Foto de Centro' });
        expect(within(photo).getByRole('img', { name: 'Foto de Centro' })).toHaveAttribute('src', thumbnailOf('zone-centro', 3));
        const card = photo.parentElement;
        expect(card.firstElementChild).toBe(photo);
        expect(within(card).getByRole('heading', { name: 'Centro' })).toBeInTheDocument();

        const otherCard = screen.getByRole('heading', { name: 'Parque Olaya' }).closest('.rounded-lg');
        expect(within(otherCard).queryByRole('img')).not.toBeInTheDocument();
        expect(otherCard.firstElementChild).toContainElement(within(otherCard).getByRole('heading', { name: 'Parque Olaya' }));
    });

    test('the list downloads only the small versions; the photo only when it is opened (AC-04)', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZones();
        await screen.findByRole('heading', { name: 'Centro' });

        // Assert: only small versions
        const sources = () => [...document.querySelectorAll('img')].map((img) => img.getAttribute('src'));
        expect(sources()).toEqual([thumbnailOf('zone-centro', 3)]);

        // Act
        await user.click(screen.getByRole('button', { name: 'Foto de Centro' }));

        // Assert
        expect(within(screen.getByRole('dialog', { name: 'Foto de Centro' })).getByRole('img', { hidden: true })).toHaveAttribute('src', `${API}/zones/zone-centro/photo?v=3`);
    });
});

describe('The photo in the window of the map (HU-35 AC-03)', () => {
    // The map is downloaded apart (lazy, like in zonesTypeFilter.test.js), so
    // with the whole suite on a slow computer its window takes more than the
    // default second of findByRole
    const MAP_WAIT = { timeout: 5000 };

    test('the window of a zone with a photo shows its small version; the other one shows as it did', async () => {
        // Act
        renderZones('map');
        const reserve = await screen.findByRole('button', { name: 'Reservar en Centro' }, MAP_WAIT);

        // Assert
        const window = reserve.closest('.p-4');
        expect(within(window).getByRole('img', { name: 'Foto de Centro' })).toHaveAttribute('src', thumbnailOf('zone-centro', 3));
        const other = screen.getByRole('button', { name: 'Reservar en Parque Olaya' }).closest('.p-4');
        expect(within(other).queryByRole('img')).not.toBeInTheDocument();
    });

    test('Escape in the photo closes the photo and keeps the window of the map open', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZones('map');
        await user.click(await screen.findByRole('button', { name: 'Foto de Centro' }, MAP_WAIT));

        // Act
        await user.keyboard('{Escape}');

        // Assert
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(mockClosePopup).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Foto de Centro' })).toHaveFocus();
    });
});

describe('The photo in "Reservar cupo" (HU-35 AC-03)', () => {
    async function renderReserve(reserveZone) {
        getZone.mockResolvedValue({ data: { zone: reserveZone } });
        getVehicles.mockResolvedValue({ data: { vehicles: [{ id: 'v-car', plate: 'GHT421', vehicleType: 'car', brand: 'Kia', model: 'Rio', color: 'Rojo', isDefault: true }] } });
        getAvailabilityForHours.mockReturnValue(new Promise(() => {}));
        render(
            <MemoryRouter initialEntries={[`/reserve/${reserveZone.id}`]}>
                <Routes>
                    <Route path="/reserve/:zoneId" element={<ReserveSpot />} />
                </Routes>
            </MemoryRouter>,
        );
        return screen.findByRole('heading', { name: reserveZone.name });
    }

    test('the small version takes the place of the icon of the zone, and opens large', async () => {
        // Act
        const name = await renderReserve(CENTRO);

        // Assert
        const photo = screen.getByRole('button', { name: 'Foto de Centro' });
        expect(within(photo).getByRole('img')).toHaveAttribute('src', thumbnailOf('zone-centro', 3));
        expect(photo.nextElementSibling).toContainElement(name);
    });

    test('a zone without a photo keeps its icon, as it was (AC-06)', async () => {
        // Act
        const name = await renderReserve(OLAYA);

        // Assert
        expect(screen.queryByRole('img')).not.toBeInTheDocument();
        const row = name.parentElement.parentElement;
        expect(row).toHaveClass('flex', 'min-w-0', 'items-start', 'gap-3');
        expect(row).not.toHaveClass('flex-col');
        const icon = row.firstElementChild;
        expect(icon).toHaveClass('h-10', 'w-10', 'rounded-full');
        expect(icon.querySelector('svg')).not.toBeNull();
        expect(icon).not.toContainElement(name);
    });
});
