import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ReserveSpot from '../src/pages/ReserveSpot';
import { getAvailabilityForHours, getZone } from '../src/services/zoneService';
import { getVehicles } from '../src/services/vehicleService';
import { formatPhone, phoneHref } from '../src/utils/format';

// The screen does not call the real API
jest.mock('../src/services/zoneService', () => ({ getZone: jest.fn(), getAvailabilityForHours: jest.fn() }));
jest.mock('../src/services/vehicleService', () => ({ getVehicles: jest.fn(), createVehicle: jest.fn(), getVehicleBrands: jest.fn() }));
jest.mock('../src/services/reservationService', () => ({ createReservation: jest.fn() }));
// #491: the reviews of the zone are not part of these tests
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn(() => new Promise(() => {})) }));

// HU-33 AC-09: "Reservar cupo" shows the phone of the parking lot, with a link
// to call it, when the zone has one. The zone of the API never carries the
// personal phone of its owner, only contactPhone.

const ZONE_ID = 'a1b2c3d4-0000-4000-8000-000000000001';
const zoneWith = (changes) => ({
    id: ZONE_ID,
    name: 'Centro',
    address: 'Calle 1 # 2-3',
    totalSlots: 20,
    availableSlots: 12,
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 20, availableSlots: 12, hourlyRate: 3000 }],
    isActive: true,
    open24h: true,
    schedule: [],
    ...changes,
});
const KIA = { id: 'v-car', plate: 'GHT421', vehicleType: 'car', brand: 'Kia', model: 'Rio', color: 'Rojo', isDefault: true };

async function renderZone(zone) {
    getZone.mockResolvedValue({ data: { zone } });
    getVehicles.mockResolvedValue({ data: { vehicles: [KIA] } });
    getAvailabilityForHours.mockReturnValue(new Promise(() => {}));
    render(
        <MemoryRouter initialEntries={[`/reserve/${ZONE_ID}`]}>
            <Routes>
                <Route path="/reserve/:zoneId" element={<ReserveSpot />} />
            </Routes>
        </MemoryRouter>,
    );
    await screen.findByRole('heading', { name: 'Centro' });
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('The phone of the parking lot in "Reservar cupo" (HU-33 AC-09)', () => {
    test('a zone with a phone shows it under its address, with a link to call it', async () => {
        // Act
        await renderZone(zoneWith({ contactPhone: '3209876543' }));

        // Assert
        const link = screen.getByRole('link', { name: '320 987 6543' });
        expect(link).toHaveAttribute('href', 'tel:+573209876543');
        expect(link.closest('p')).toHaveTextContent('Teléfono del parqueadero: 320 987 6543');
        // #491: the average of the reviews goes between the address and the phone
        const average = screen.getByText('Calle 1 # 2-3').nextElementSibling;
        expect(average).toHaveTextContent('Sin reseñas todavía');
        expect(average.nextElementSibling).toBe(link.closest('p'));
    });

    test('the label and the number wrap together beside the icon, so the icon never stays alone on a line', async () => {
        // Act
        await renderZone(zoneWith({ contactPhone: '3209876543' }));

        // Assert: the line has two parts, the icon and one text
        const line = screen.getByRole('link', { name: '320 987 6543' }).closest('p');
        expect(line).toHaveClass('flex', 'items-start');
        expect(line).not.toHaveClass('flex-wrap');
        expect([...line.children].map((child) => child.textContent)).toEqual(['', 'Teléfono del parqueadero: 320 987 6543']);
        expect(line.children[0].querySelector('svg')).not.toBeNull();
    });

    test.each([
        ['without a phone', { contactPhone: null }],
        ['with an empty phone', { contactPhone: '' }],
        ['from an API before HU-33', {}],
    ])('a zone %s shows no phone', async (_case, changes) => {
        // Act
        await renderZone(zoneWith(changes));

        // Assert
        expect(screen.queryByText(/Teléfono del parqueadero/)).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /\d{3} \d{3} \d{4}/ })).not.toBeInTheDocument();
    });

    test('a phone that is not of 10 digits is shown without a link', async () => {
        // Act
        await renderZone(zoneWith({ contactPhone: '3101234' }));

        // Assert
        expect(screen.getByText('Teléfono del parqueadero: 3101234')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: '3101234' })).not.toBeInTheDocument();
    });

    test.each([
        ['3209876543', '320 987 6543', 'tel:+573209876543'],
        [' 3001234567 ', '300 123 4567', 'tel:+573001234567'],
        ['3101234', '3101234', null],
        ['', '', null],
        [null, '', null],
    ])('the phone %p reads %p and calls %p', (phone, text, href) => {
        expect(formatPhone(phone)).toBe(text);
        expect(phoneHref(phone)).toBe(href);
    });
});
