import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Zones from '../src/pages/Zones';
import { AuthProvider } from '../src/context/AuthContext';
import { getZones } from '../src/services/zoneService';

// #491 (HU-36): the card of each zone in "Zonas" shows the average of its
// visible reviews (averageRating and reviewCount of GET /zones)
jest.mock('../src/services/zoneService', () => ({ getZones: jest.fn() }));

const zone = (id, name, averageRating, reviewCount) => ({
    id,
    name,
    address: 'Calle 1 # 2-3',
    totalSlots: 10,
    availableSlots: 5,
    vehicleTypes: [{ vehicleType: 'car', availableSlots: 5, totalSlots: 10, hourlyRate: 3000 }],
    isActive: true,
    open24h: true,
    schedule: [],
    latitude: '4.8100000',
    longitude: '-75.6900000',
    averageRating,
    reviewCount,
});

function renderZones(zones) {
    getZones.mockResolvedValue({ data: { zones } });
    render(
        <MemoryRouter initialEntries={['/zones']}>
            <AuthProvider>
                <Routes>
                    <Route path="/zones" element={<Zones />} />
                </Routes>
            </AuthProvider>
        </MemoryRouter>,
    );
}

const card = async (name) => (await screen.findByRole('heading', { level: 2, name })).parentElement.parentElement;

beforeEach(() => {
    localStorage.clear();
    getZones.mockReset();
});

describe('The average of the reviews in the card of a zone (#491)', () => {
    test('a zone with reviews shows "3,9 (7 reseñas)" with one text for a screen reader', async () => {
        // Act
        renderZones([zone('z1', 'Parque Olaya', 3.857142, 7)]);

        // Assert
        const olaya = within(await card('Parque Olaya'));
        expect(olaya.getByText('Calificación promedio: 3,9 de 5, 7 reseñas')).toBeInTheDocument();
        expect(olaya.getByText('(7 reseñas)')).toBeInTheDocument();
    });

    test('a zone with one review says "(1 reseña)"', async () => {
        // Act
        renderZones([zone('z2', 'La Popa', 5, 1)]);

        // Assert
        const popa = within(await card('La Popa'));
        expect(popa.getByText('5,0')).toBeInTheDocument();
        expect(popa.getByText('(1 reseña)')).toBeInTheDocument();
    });

    test('a zone without reviews says "Sin reseñas todavía"', async () => {
        // Act
        renderZones([zone('z3', 'Centro Comercial', null, 0)]);

        // Assert
        const centro = within(await card('Centro Comercial'));
        expect(centro.getByText('Sin reseñas todavía')).toBeInTheDocument();
        expect(centro.queryByText(/Calificación promedio/)).not.toBeInTheDocument();
    });

    test('the average goes right under the address', async () => {
        // Act
        renderZones([zone('z1', 'Parque Olaya', 4.5, 2)]);

        // Assert
        const olaya = within(await card('Parque Olaya'));
        const address = olaya.getByText('Calle 1 # 2-3');
        expect(address.nextElementSibling).toHaveTextContent('Calificación promedio: 4,5 de 5, 2 reseñas');
    });
});
