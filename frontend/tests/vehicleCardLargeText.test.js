import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import VehicleList from '../src/pages/VehicleList';
import { getVehicles } from '../src/services/vehicleService';

jest.mock('../src/services/vehicleService', () => ({
    getVehicles: jest.fn(),
    setDefaultVehicle: jest.fn(),
    deleteVehicle: jest.fn(),
}));

// #465: jsdom has no layout, so these tests check the classes that keep the
// card inside 320 px

const bicycle = {
    id: 7,
    plate: null,
    frameSerial: 'WSBC604123456K',
    brand: 'Specialized',
    model: 'Rockhopper Expert 29',
    color: 'Negro mate',
    vehicleType: 'bicycle',
    visualDescription: 'Canasta trasera',
    isDefault: true,
};

async function renderCard() {
    getVehicles.mockResolvedValue({ data: { vehicles: [bicycle] } });
    render(
        <MemoryRouter initialEntries={['/vehicles']}>
            <VehicleList />
        </MemoryRouter>,
    );
    await screen.findByText('Rockhopper Expert 29');
}

test('below 360 px the circle of the type is 56 px and the buttons have less padding, so they fit in the card', async () => {
    // Act
    await renderCard();

    // Assert
    expect(document.querySelectorAll('svg.lucide-bike')).toHaveLength(1);
    const circle = document.querySelector('svg.lucide-bike').parentElement;
    expect(circle).toHaveClass('h-14', 'w-14', 'min-[22.5rem]:h-16', 'min-[22.5rem]:w-16');
    for (const name of [/^Editar /, /^Eliminar /]) {
        expect(screen.getByRole('button', { name })).toHaveClass('px-3', 'min-[22.5rem]:px-4');
    }
});
