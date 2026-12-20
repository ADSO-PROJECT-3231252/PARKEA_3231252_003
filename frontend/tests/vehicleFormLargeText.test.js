import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import RegisterVehicle from '../src/pages/RegisterVehicle';
import EditVehicle from '../src/pages/EditVehicle';
import { getVehicle, getVehicleBrands } from '../src/services/vehicleService';
import { answerBrands, chooseType } from './helpers/vehicleBrands';

jest.mock('../src/services/vehicleService', () => ({
    createVehicle: jest.fn(),
    getVehicle: jest.fn(),
    getVehicleBrands: jest.fn(),
    updateVehicle: jest.fn(),
}));

// #496: jsdom has no layout, so these tests check the hooks that the rules of
// index.css use with a bigger text or more spacing below 26rem
// (a11yStyles.test.js checks the rules)

const VEHICLE = {
    id: 'veh-1',
    plate: 'ABC123',
    vehicleType: 'truck',
    brand: 'International',
    model: 'LT',
    color: 'Blanco',
    visualDescription: '',
};

function renderPage(path, route, page) {
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path={route} element={page} />
            </Routes>
        </MemoryRouter>,
    );
}

// The form has the hook of its rule, and every round icon of its fields has
// its own and is only decorative, so hiding it hides nothing
function expectHooks() {
    const form = document.querySelector('form');
    const icons = form.querySelectorAll('[data-field-row-icon]');

    expect(form).toHaveAttribute('data-vehicle-form');
    expect(icons.length).toBeGreaterThan(0);

    icons.forEach((icon) => {
        expect(icon.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    });
}

beforeEach(() => {
    getVehicle.mockReset().mockResolvedValue({ data: { vehicle: VEHICLE } });
    getVehicleBrands.mockReset().mockImplementation(answerBrands);
});

test('"Registrar vehículo" carries the hooks of the rules of large text', async () => {
    // Arrange
    renderPage('/vehicles/new', '/vehicles/new', <RegisterVehicle />);

    // Act
    await chooseType('car');

    // Assert
    expectHooks();
    expect(document.querySelector('[data-brand-list]')).not.toBeNull();
});

test('"Editar vehículo" carries the hooks of the rules of large text', async () => {
    // Arrange
    renderPage('/vehicles/veh-1/edit', '/vehicles/:id/edit', <EditVehicle />);

    // Act
    await screen.findByRole('button', { name: 'Guardar cambios' });

    // Assert
    expectHooks();
});
