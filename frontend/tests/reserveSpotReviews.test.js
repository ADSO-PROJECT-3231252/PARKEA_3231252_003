import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ReserveSpot from '../src/pages/ReserveSpot';
import { getAvailabilityForHours, getZone } from '../src/services/zoneService';
import { getVehicles } from '../src/services/vehicleService';
import { getZoneReviews } from '../src/services/reviewService';

// #491 (HU-36 AC-05): "Reservar cupo" shows the average of the zone under its
// address and the section "Reseñas" under the form. Both are also on the
// screens without a form, so the reviews help to decide.
jest.mock('../src/services/zoneService', () => ({ getZone: jest.fn(), getAvailabilityForHours: jest.fn() }));
jest.mock('../src/services/vehicleService', () => ({ getVehicles: jest.fn(), createVehicle: jest.fn(), getVehicleBrands: jest.fn() }));
jest.mock('../src/services/reservationService', () => ({ createReservation: jest.fn() }));
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn() }));

const ZONE_ID = 'a1b2c3d4-0000-4000-8000-000000000001';
const ZONE = {
    id: ZONE_ID,
    name: 'Parque Olaya',
    address: 'Carrera 8 # 21-30',
    totalSlots: 20,
    availableSlots: 12,
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 20, availableSlots: 12, hourlyRate: 3000 }],
    isActive: true,
    open24h: true,
    schedule: [],
    averageRating: 3.857142,
    reviewCount: 7,
};
const KIA = { id: 'v-car', plate: 'GHT421', vehicleType: 'car', brand: 'Kia', model: 'Rio', color: 'Rojo', isDefault: true };
const BIKE = { id: 'v-bike', plate: null, vehicleType: 'bicycle', brand: 'GW', model: 'Lince', color: 'Azul', visualDescription: 'Azul', isDefault: true };
const REVIEW = {
    id: 'rev-1',
    rating: 5,
    comment: 'Muy fácil de encontrar.',
    author: 'Laura M.',
    ownerReply: null,
    repliedAt: null,
    createdAt: '2026-12-13T15:00:00.000Z',
};

function renderScreen(vehicles, reviews = Promise.resolve({ data: { reviews: [REVIEW] } })) {
    getZone.mockResolvedValue({ data: { zone: ZONE } });
    getVehicles.mockResolvedValue({ data: { vehicles } });
    getAvailabilityForHours.mockReturnValue(new Promise(() => {}));
    getZoneReviews.mockReturnValue(reviews);
    render(
        <MemoryRouter initialEntries={[`/reserve/${ZONE_ID}`]}>
            <Routes>
                <Route path="/reserve/:zoneId" element={<ReserveSpot />} />
            </Routes>
        </MemoryRouter>,
    );
}

const reviewsSection = () => screen.getByRole('region', { name: 'Reseñas' });

beforeEach(() => {
    jest.clearAllMocks();
});

describe('The reviews in "Reservar cupo" (#491)', () => {
    test('the average of the zone goes right under its address', async () => {
        // Act
        renderScreen([KIA]);

        // Assert
        const address = await screen.findByText('Carrera 8 # 21-30');
        expect(address.nextElementSibling).toHaveTextContent('Calificación promedio: 3,9 de 5, 7 reseñas');
        expect(screen.getByText('(7 reseñas)')).toBeInTheDocument();
    });

    test('the section "Reseñas" goes under the form, with the reviews of the zone', async () => {
        // Act
        renderScreen([KIA]);

        // Assert
        expect(await within(await screen.findByRole('region', { name: 'Reseñas' })).findByText('Muy fácil de encontrar.')).toBeInTheDocument();
        expect(getZoneReviews).toHaveBeenCalledWith(ZONE_ID);
        const form = screen.getByRole('button', { name: 'Reservar cupo' }).closest('form');
        expect(form.compareDocumentPosition(reviewsSection()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    test('without vehicles it shows the zone on top, the notice and the reviews', async () => {
        // Act
        renderScreen([]);

        // Assert
        const notice = await screen.findByText('Necesitas registrar un vehículo antes de hacer una reserva.');
        const name = screen.getByRole('heading', { level: 2, name: 'Parque Olaya' });
        expect(name.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(screen.getByText('Calificación promedio: 3,9 de 5, 7 reseñas')).toBeInTheDocument();
        expect(await within(reviewsSection()).findByText('Laura M.')).toBeInTheDocument();
        expect(notice.compareDocumentPosition(reviewsSection()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    test('when no vehicle fits the zone it shows the zone once, the notice and the reviews', async () => {
        // Act
        renderScreen([BIKE]);

        // Assert
        const notice = await screen.findByText('Esta zona recibe carros, y ninguno de tus vehículos es de ese tipo.');
        expect(screen.getAllByRole('heading', { name: 'Parque Olaya' })).toHaveLength(1);
        expect(screen.getByText('Calificación promedio: 3,9 de 5, 7 reseñas')).toBeInTheDocument();
        expect(await within(reviewsSection()).findByText('Laura M.')).toBeInTheDocument();
        expect(notice.compareDocumentPosition(reviewsSection()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    test('if the reviews fail, the form is still there to reserve', async () => {
        // Arrange
        const failed = Promise.reject(Object.assign(new Error('fail'), { response: { status: 500, data: { code: 'INTERNAL_ERROR' } } }));

        // Act
        renderScreen([KIA], failed);

        // Assert
        expect(await within(await screen.findByRole('region', { name: 'Reseñas' })).findByRole('alert')).toHaveTextContent('No pudimos cargar las reseñas.');
        expect(screen.getByRole('button', { name: 'Reservar cupo' })).toBeInTheDocument();
    });
});
