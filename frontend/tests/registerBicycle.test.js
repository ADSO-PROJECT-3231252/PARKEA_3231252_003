import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import RegisterVehicle from '../src/pages/RegisterVehicle';
import { createVehicle, getVehicleBrands } from '../src/services/vehicleService';
import { answerBrands, chooseType } from './helpers/vehicleBrands';

// The screen does not call the real API
jest.mock('../src/services/vehicleService', () => ({
    createVehicle: jest.fn(),
    getVehicleBrands: jest.fn(),
}));

// #428: registering a bicycle (no plate, the optional serial of its frame
// and a required visual description) and a motocarro (plate 123ABC)
const REQUIRED = 'Este campo es obligatorio.';
const SERIAL_RULE = 'Usa solo letras, números y guiones, con al menos una letra o un número, y máximo 30 caracteres.';
const field = (id) => document.getElementById(id);
const errorOf = (id) => document.getElementById(`${id}-error`);
const fill = (id, value) => fireEvent.change(field(id), { target: { value } });
const sent = () => createVehicle.mock.calls[0][0];

function renderForm() {
    render(<MemoryRouter initialEntries={['/vehicles/new']}>
        <Routes>
            <Route path="/vehicles/new" element={<RegisterVehicle />} />
            <Route path="/vehicles" element={<p>Mis vehículos</p>} />
        </Routes>
    </MemoryRouter>);
}

// A bicycle with its brand, model and color, and the fields given
async function submitBicycle(values = {}) {
    const user = userEvent.setup();
    renderForm();
    await chooseType('bicycle');
    const all = { brand: 'GW', model: 'Zeus', color: 'Negro', visualDescription: 'Canasta delantera', ...values };
    for (const [id, value] of Object.entries(all)) fill(id, value);
    await user.click(screen.getByRole('button', { name: 'Registrar vehículo' }));
    return user;
}

beforeEach(() => {
    createVehicle.mockReset().mockResolvedValue({ data: {} });
    getVehicleBrands.mockReset().mockImplementation(answerBrands);
});

describe('The type of a new vehicle (#428)', () => {
    test('the select shows each type with its help, in the order of the types', () => {
        // Act
        renderForm();

        // Assert
        const options = within(field('vehicleType')).getAllByRole('option').slice(1).map((option) => option.textContent);
        expect(options).toEqual([
            'Carro - (Automóvil, campero, camioneta o van)',
            'Moto - (Motocicleta)',
            'Bicicleta - (Sin placa)',
            'Motocarro - (De tres ruedas, placa como 123ABC)',
            'Vehículo pesado - (Camión, bus, buseta o volqueta)',
        ]);
    });
});

describe('Registering a bicycle (#428)', () => {
    test('the plate is not shown at all, and the serial of the frame is, with its hint', async () => {
        // Act
        renderForm();
        await chooseType('bicycle');

        // Assert
        expect(field('plate')).toBeNull();
        expect(screen.queryByLabelText(/^Placa/)).toBeNull();
        expect(screen.getByLabelText('Número de serie del marco (opcional)')).toBe(field('frameSerial'));
        expect(field('frameSerial')).toHaveAccessibleDescription('Suele estar grabado debajo del marco, donde van los pedales.');
    });

    test('the visual description is required: its label has the asterisk instead of "(opcional)"', async () => {
        // Arrange
        renderForm();
        const label = () => document.querySelector('label[for="visualDescription"]');
        expect(label()).toHaveTextContent('(opcional)');

        // Act
        await chooseType('bicycle');

        // Assert
        expect(label()).toHaveTextContent(/^Descripción visual \*$/);
    });

    test('a bicycle without a serial sends no plate and no serial', async () => {
        // Act
        await submitBicycle();

        // Assert
        expect(createVehicle).toHaveBeenCalledTimes(1);
        expect(sent()).toEqual({ vehicleType: 'bicycle', brand: 'GW', model: 'Zeus', color: 'Negro', visualDescription: 'Canasta delantera' });
    });

    test('the serial is shown and sent without spaces and in capitals, keeping its hyphens', async () => {
        // Arrange
        const user = userEvent.setup();
        renderForm();
        await chooseType('bicycle');

        // Act
        await user.type(field('frameSerial'), ' wtu 123-x ');
        const shown = field('frameSerial').value;
        for (const [id, value] of Object.entries({ brand: 'GW', model: 'Zeus', color: 'Negro', visualDescription: 'Roja' })) fill(id, value);
        await user.click(screen.getByRole('button', { name: 'Registrar vehículo' }));

        // Assert
        expect(shown).toBe('WTU123-X');
        expect(sent()).toMatchObject({ frameSerial: 'WTU123-X' });
        expect(sent()).not.toHaveProperty('plate');
    });

    test.each([
        ['', 'empty'],
        ['    ', 'only spaces'],
    ])('without a visual description (%p, %s), it is marked as required, gets the focus and nothing is sent', async (visualDescription) => {
        // Act
        await submitBicycle({ visualDescription });

        // Assert
        expect(errorOf('visualDescription')).toHaveTextContent(REQUIRED);
        expect(field('visualDescription')).toHaveAttribute('aria-invalid', 'true');
        await waitFor(() => expect(field('visualDescription')).toHaveFocus());
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test.each([
        ['WTU.123', 'a period'],
        ['---', 'only hyphens'],
        ['A'.repeat(31), '31 characters'],
    ])('a serial %s (%s) is marked, gets the focus and nothing is sent', async (frameSerial) => {
        // Act
        await submitBicycle({ frameSerial });

        // Assert
        expect(errorOf('frameSerial')).toHaveTextContent(SERIAL_RULE);
        expect(field('frameSerial')).toHaveAttribute('aria-invalid', 'true');
        await waitFor(() => expect(field('frameSerial')).toHaveFocus());
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a serial of 30 characters is sent', async () => {
        // Act
        await submitBicycle({ frameSerial: 'A'.repeat(30) });

        // Assert
        expect(sent()).toMatchObject({ frameSerial: 'A'.repeat(30) });
    });

    test('the serial comes before the brand: with both wrong, the focus goes to the serial', async () => {
        // Act
        await submitBicycle({ frameSerial: 'WTU.123', brand: '' });

        // Assert
        expect(errorOf('brand')).toHaveTextContent(REQUIRED);
        await waitFor(() => expect(field('frameSerial')).toHaveFocus());
    });

    test('a serial already registered is marked on its field, with the focus there', async () => {
        // Arrange
        createVehicle.mockRejectedValue({ response: { status: 409, data: { code: 'FRAME_SERIAL_ALREADY_REGISTERED' } } });

        // Act
        await submitBicycle({ frameSerial: 'WTU123' });

        // Assert
        expect(await screen.findByText('Este número de serie ya está registrado')).toHaveAttribute('id', 'frameSerial-error');
        await waitFor(() => expect(field('frameSerial')).toHaveFocus());
    });

    test('a serial that the server rejects is marked with its rule, and the banner says to check the marked fields', async () => {
        // Arrange
        createVehicle.mockRejectedValue({ response: { status: 400, data: { code: 'VALIDATION_ERROR', errors: [{ path: 'frameSerial', msg: 'x' }] } } });

        // Act
        await submitBicycle({ frameSerial: 'WTU123' });

        // Assert
        expect(await screen.findByText('Revisa los campos marcados')).toBeInTheDocument();
        expect(errorOf('frameSerial')).toHaveTextContent(SERIAL_RULE);
    });
});

describe('Changing the type clears what the new type cannot have (#428)', () => {
    test('changing to a bicycle clears the plate and its error, so going back shows it empty', async () => {
        // Arrange
        const user = userEvent.setup();
        renderForm();
        await chooseType('car');
        fill('plate', 'ABC12');
        await user.click(screen.getByRole('button', { name: 'Registrar vehículo' }));
        expect(errorOf('plate')).not.toBeNull();

        // Act
        await chooseType('bicycle');
        await chooseType('car');

        // Assert
        expect(field('plate')).toHaveValue('');
        expect(errorOf('plate')).toBeNull();
    });

    test('changing away from a bicycle clears the serial and its error, and the description is optional again', async () => {
        // Arrange
        await submitBicycle({ frameSerial: 'WTU.123', visualDescription: '' });
        expect(errorOf('frameSerial')).not.toBeNull();
        expect(errorOf('visualDescription')).not.toBeNull();

        // Act
        await chooseType('motorcycle');
        await chooseType('bicycle');

        // Assert
        expect(field('frameSerial')).toHaveValue('');
        expect(errorOf('frameSerial')).toBeNull();
        expect(errorOf('visualDescription')).toBeNull();
    });

    test('a car is still sent with its plate and without a serial', async () => {
        // Arrange
        const user = userEvent.setup();
        renderForm();
        await chooseType('bicycle');
        fill('frameSerial', 'WTU123');

        // Act
        await chooseType('car');
        for (const [id, value] of Object.entries({ plate: 'ABC123', brand: 'Mazda', model: '3', color: 'Rojo' })) fill(id, value);
        await user.click(screen.getByRole('button', { name: 'Registrar vehículo' }));

        // Assert
        expect(sent()).toEqual({ vehicleType: 'car', plate: 'ABC123', brand: 'Mazda', model: '3', color: 'Rojo' });
    });
});

describe('Registering a motocarro (#428)', () => {
    test('the plate says its format: three numbers and three letters', async () => {
        // Act
        renderForm();
        await chooseType('tricycle');

        // Assert
        expect(field('plate')).toHaveAttribute('placeholder', 'Ejemplo: 123ABC');
        expect(document.getElementById('plate-hint')).toHaveTextContent('Tres números y tres letras.');
    });

    test('123 abc is sent as 123ABC', async () => {
        // Arrange
        const user = userEvent.setup();
        renderForm();
        await chooseType('tricycle');

        // Act
        await user.type(field('plate'), '123 abc');
        for (const [id, value] of Object.entries({ brand: 'Bajaj', model: 'RE', color: 'Verde' })) fill(id, value);
        await user.click(screen.getByRole('button', { name: 'Registrar vehículo' }));

        // Assert
        expect(sent()).toMatchObject({ vehicleType: 'tricycle', plate: '123ABC' });
    });

    test.each(['ABC123', 'ABC12D'])('a plate %s is rejected before it is sent', async (plate) => {
        // Arrange
        const user = userEvent.setup();
        renderForm();
        await chooseType('tricycle');

        // Act
        for (const [id, value] of Object.entries({ plate, brand: 'Bajaj', model: 'RE', color: 'Verde' })) fill(id, value);
        await user.click(screen.getByRole('button', { name: 'Registrar vehículo' }));

        // Assert
        expect(errorOf('plate')).toHaveTextContent('El formato de la placa no corresponde al tipo de vehículo seleccionado');
        expect(createVehicle).not.toHaveBeenCalled();
    });
});
