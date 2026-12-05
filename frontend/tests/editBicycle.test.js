import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import EditVehicle from '../src/pages/EditVehicle';
import { getVehicle, updateVehicle } from '../src/services/vehicleService';

// The screen does not call the real API
jest.mock('../src/services/vehicleService', () => ({ getVehicle: jest.fn(), updateVehicle: jest.fn() }));

// #428: editing a bicycle. It has no plate ("Sin placa"), may have the serial
// of its frame, and its visual description is required. A vehicle can't
// become a bicycle or stop being one (until #429 locks the type).
const BICYCLE = {
    id: 'veh-1', plate: null, frameSerial: 'WTU123-X', vehicleType: 'bicycle',
    brand: 'GW', model: 'Zeus', color: 'Negro', visualDescription: 'Canasta delantera',
};
const CAR = { id: 'veh-1', plate: 'ABC123', frameSerial: null, vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo', visualDescription: '' };
const REQUIRED = 'Este campo es obligatorio.';
const SERIAL_RULE = 'Usa solo letras, números y guiones, con al menos una letra o un número, y máximo 30 caracteres.';

async function openEdit(vehicle = BICYCLE) {
    getVehicle.mockResolvedValue({ data: { vehicle } });
    const user = userEvent.setup();
    render(
        <MemoryRouter initialEntries={['/vehicles/veh-1/edit']}>
            <Routes>
                <Route path="/vehicles/:id/edit" element={<EditVehicle />} />
                <Route path="/vehicles" element={<p>Mis vehículos</p>} />
            </Routes>
        </MemoryRouter>,
    );
    await screen.findByRole('button', { name: 'Guardar cambios' });
    return user;
}

const field = (id) => document.getElementById(id);
const optionsOf = () => within(field('vehicleType')).getAllByRole('option').map((option) => option.value);
const save = (user) => user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
const sent = () => updateVehicle.mock.calls[0][1];

beforeEach(() => {
    getVehicle.mockReset();
    updateVehicle.mockReset().mockResolvedValue({ data: {} });
});

describe('The type of a vehicle that is edited (#428)', () => {
    test('a bicycle can only stay a bicycle', async () => {
        // Act
        await openEdit();

        // Assert
        expect(optionsOf()).toEqual(['bicycle']);
        expect(field('vehicleType')).toHaveDisplayValue('Bicicleta - (Sin placa)');
    });

    test.each([
        ['car', 'ABC123'],
        ['motorcycle', 'ABC12D'],
        ['tricycle', '123ABC'],
        ['truck', 'ABC123'],
    ])('a %s is never offered the bicycle, only the other four types', async (vehicleType, plate) => {
        // Act
        await openEdit({ ...CAR, vehicleType, plate });

        // Assert
        expect(optionsOf()).toEqual(['car', 'motorcycle', 'tricycle', 'truck']);
    });

    test('a car still gets the warning of HU-12 AC-05 under the type when the plate does not fit', async () => {
        // Arrange
        const user = await openEdit(CAR);

        // Act
        await user.selectOptions(field('vehicleType'), 'tricycle');

        // Assert
        expect(document.getElementById('vehicleType-error')).toHaveTextContent('El formato de la placa no corresponde al tipo de vehículo seleccionado');
    });
});

describe('Editing a bicycle (#428)', () => {
    test('its plate says "Sin placa" in normal text, without the note to change it', async () => {
        // Act
        await openEdit();

        // Assert
        expect(field('plate')).toHaveValue('Sin placa');
        expect(field('plate')).toBeDisabled();
        expect(field('plate')).not.toHaveClass('font-mono');
        expect(screen.queryByText(/La placa no se puede editar/)).toBeNull();
    });

    test('a car keeps its plate in the font of the plates, with its note', async () => {
        // Act
        await openEdit(CAR);

        // Assert
        expect(field('plate')).toHaveValue('ABC123');
        expect(field('plate')).toHaveClass('font-mono');
        expect(field('plate')).toHaveAccessibleDescription(/La placa no se puede editar/);
        expect(field('frameSerial')).toBeNull();
    });

    test('its serial is shown, with its hint, and its description is required', async () => {
        // Act
        await openEdit();

        // Assert
        expect(screen.getByLabelText('Número de serie del marco (opcional)')).toHaveValue('WTU123-X');
        expect(field('frameSerial')).toHaveAccessibleDescription('Suele estar grabado debajo del marco, donde van los pedales.');
        expect(document.querySelector('label[for="visualDescription"]')).toHaveTextContent(/^Descripción visual \*$/);
    });

    test('a bicycle without a serial shows the field empty', async () => {
        // Act
        await openEdit({ ...BICYCLE, frameSerial: null });

        // Assert
        expect(field('frameSerial')).toHaveValue('');
    });

    test('the serial is changed: shown and sent without spaces and in capitals', async () => {
        // Arrange
        const user = await openEdit();
        await user.clear(field('frameSerial'));

        // Act
        await user.type(field('frameSerial'), ' abc 99-z');
        const shown = field('frameSerial').value;
        await save(user);

        // Assert
        expect(shown).toBe('ABC99-Z');
        expect(sent()).toMatchObject({ vehicleType: 'bicycle', frameSerial: 'ABC99-Z' });
        expect(sent()).not.toHaveProperty('plate');
    });

    test('an empty serial is sent empty, so the one saved is removed', async () => {
        // Arrange
        const user = await openEdit();

        // Act
        await user.clear(field('frameSerial'));
        await save(user);

        // Assert
        expect(sent()).toMatchObject({ frameSerial: '' });
    });

    test('a car sends no serial', async () => {
        // Arrange
        const user = await openEdit(CAR);

        // Act
        await save(user);

        // Assert
        expect(sent()).not.toHaveProperty('frameSerial');
    });

    test.each([
        ['', 'empty'],
        ['   ', 'only spaces'],
    ])('emptying the description (%p, %s) marks it as required, with the focus, and saves nothing', async (description) => {
        // Arrange
        const user = await openEdit();
        await user.clear(field('visualDescription'));
        if (description) await user.type(field('visualDescription'), description);

        // Act
        await save(user);

        // Assert
        expect(document.getElementById('visualDescription-error')).toHaveTextContent(REQUIRED);
        await waitFor(() => expect(field('visualDescription')).toHaveFocus());
        expect(updateVehicle).not.toHaveBeenCalled();
    });

    test('a serial that breaks its rules is marked, with the focus, and saves nothing', async () => {
        // Arrange
        const user = await openEdit();
        await user.clear(field('frameSerial'));
        await user.type(field('frameSerial'), 'WTU.123');

        // Act
        await save(user);

        // Assert
        expect(document.getElementById('frameSerial-error')).toHaveTextContent(SERIAL_RULE);
        await waitFor(() => expect(field('frameSerial')).toHaveFocus());
        expect(updateVehicle).not.toHaveBeenCalled();
    });

    test('a serial of another vehicle is marked on the serial, with the focus there', async () => {
        // Arrange
        updateVehicle.mockRejectedValue({ response: { status: 409, data: { code: 'FRAME_SERIAL_ALREADY_REGISTERED' } } });
        const user = await openEdit();

        // Act
        await save(user);

        // Assert
        expect(await screen.findByText('Este número de serie ya está registrado')).toHaveAttribute('id', 'frameSerial-error');
        await waitFor(() => expect(field('frameSerial')).toHaveFocus());
        expect(screen.queryByText('Mis vehículos')).toBeNull();
    });

    test('a serial that the server rejects is marked with its rule', async () => {
        // Arrange
        updateVehicle.mockRejectedValue({ response: { status: 400, data: { code: 'VALIDATION_ERROR', errors: [{ path: 'frameSerial', msg: 'x' }] } } });
        const user = await openEdit();

        // Act
        await save(user);

        // Assert
        expect(await screen.findByText('Revisa los campos marcados')).toBeInTheDocument();
        expect(document.getElementById('frameSerial-error')).toHaveTextContent(SERIAL_RULE);
    });
});
