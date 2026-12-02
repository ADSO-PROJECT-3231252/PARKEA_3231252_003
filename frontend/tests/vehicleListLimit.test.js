import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import VehicleList from '../src/pages/VehicleList';
import { MAX_ACTIVE_VEHICLES, translateError } from '../src/utils/errorMessages';
import { deleteVehicle, getVehicles, setDefaultVehicle } from '../src/services/vehicleService';

// The screen does not call the real API
jest.mock('../src/services/vehicleService', () => ({
    getVehicles: jest.fn(),
    setDefaultVehicle: jest.fn(),
    deleteVehicle: jest.fn(),
}));

const NOTICE = 'Tienes el máximo de 5 vehículos. Elimina uno para registrar otro.';

const vehiclesOf = (count) => Array.from({ length: count }, (_, index) => ({
    id: `veh-${index + 1}`,
    plate: `ABC10${index + 1}`,
    brand: 'Mazda',
    model: '3',
    color: 'Rojo',
    vehicleType: 'car',
    isDefault: index === 0,
}));

function renderList() {
    render(<MemoryRouter initialEntries={['/vehicles']}>
        <Routes>
            <Route path="/vehicles" element={<VehicleList />} />
            <Route path="/vehicles/new" element={<p>Formulario de registro</p>} />
        </Routes>
    </MemoryRouter>);
}

// The button of the header, not the one of the empty list
const addButton = () => screen.getAllByRole('button', { name: 'Agregar vehículo' })[0];

beforeEach(() => {
    jest.resetAllMocks();
    setDefaultVehicle.mockResolvedValue({});
});

// #389: with 5 vehicles the person learned of the limit only after filling in
// the whole form (409 of #299). Now "Mis vehículos" says it before.
describe('The limit of 5 vehicles in "Mis vehículos" (#389)', () => {
    test('the number of the notice and of the 409 message is the same constant', () => {
        // Assert
        expect(MAX_ACTIVE_VEHICLES).toBe(5);
        expect(translateError('VEHICLE_LIMIT_REACHED')).toContain(`máximo de ${MAX_ACTIVE_VEHICLES} vehículos`);
    });

    test('with 5 vehicles the notice is shown and tied to the button, which keeps the focus and does not open the form', async () => {
        // Arrange
        getVehicles.mockResolvedValue({ data: { vehicles: vehiclesOf(5) } });
        const user = userEvent.setup();
        renderList();
        const notice = await screen.findByText(NOTICE);

        // Act
        await user.click(addButton());

        // Assert
        expect(addButton()).toHaveAttribute('aria-disabled', 'true');
        expect(addButton()).not.toBeDisabled();
        expect(addButton()).toHaveAttribute('aria-describedby', notice.id);
        expect(addButton()).toHaveAccessibleDescription(NOTICE);
        expect(addButton()).toHaveFocus();
        expect(screen.queryByText('Formulario de registro')).not.toBeInTheDocument();
    });

    test('with 6 vehicles (an account from before #299 or the seeders) the notice is shown and the button does not open the form', async () => {
        // Arrange
        getVehicles.mockResolvedValue({ data: { vehicles: vehiclesOf(6) } });
        const user = userEvent.setup();
        renderList();
        await screen.findByText(NOTICE);

        // Act
        await user.click(addButton());

        // Assert
        expect(addButton()).toHaveAttribute('aria-disabled', 'true');
        expect(addButton()).toHaveAccessibleDescription(NOTICE);
        expect(addButton()).toHaveFocus();
        expect(screen.queryByText('Formulario de registro')).not.toBeInTheDocument();
    });

    test.each([['Enter', '{Enter}'], ['Space', ' ']])('with 5 vehicles, %s on the button does not open the form either', async (_name, key) => {
        // Arrange
        getVehicles.mockResolvedValue({ data: { vehicles: vehiclesOf(5) } });
        const user = userEvent.setup();
        renderList();
        await screen.findByText(NOTICE);
        addButton().focus();

        // Act
        await user.keyboard(key);

        // Assert
        expect(addButton()).toHaveFocus();
        expect(screen.queryByText('Formulario de registro')).not.toBeInTheDocument();
    });

    test('with 4 vehicles there is no notice and the button opens the form as before', async () => {
        // Arrange
        getVehicles.mockResolvedValue({ data: { vehicles: vehiclesOf(4) } });
        const user = userEvent.setup();
        renderList();
        await screen.findByText('ABC104');

        // Assert: before the click
        expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
        expect(addButton()).not.toHaveAttribute('aria-disabled');
        expect(addButton()).not.toHaveAttribute('aria-describedby');

        // Act
        await user.click(addButton());

        // Assert
        expect(await screen.findByText('Formulario de registro')).toBeInTheDocument();
    });

    test('deleting one of the 5 vehicles hides the notice and the button opens the form again', async () => {
        // Arrange
        const five = vehiclesOf(5);
        getVehicles
            .mockResolvedValueOnce({ data: { vehicles: five } })
            .mockResolvedValue({ data: { vehicles: five.slice(0, 4) } });
        deleteVehicle.mockResolvedValue({});
        const user = userEvent.setup();
        renderList();
        await screen.findByText(NOTICE);

        // Act
        await user.click(screen.getByRole('button', { name: /Eliminar .*ABC105/ }));
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirmar' }));

        // Assert
        await screen.findByText('Vehículo eliminado correctamente.');
        expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
        expect(addButton()).not.toHaveAttribute('aria-disabled');
        await user.click(addButton());
        expect(await screen.findByText('Formulario de registro')).toBeInTheDocument();
    });
});
