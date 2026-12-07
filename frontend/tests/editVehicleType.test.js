import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import EditVehicle from '../src/pages/EditVehicle';
import { getVehicle, getVehicleBrands, updateVehicle } from '../src/services/vehicleService';

// The screen does not call the real API
jest.mock('../src/services/vehicleService', () => ({ getVehicle: jest.fn(), getVehicleBrands: jest.fn(), updateVehicle: jest.fn() }));

// #429: the type and the brand of a vehicle are not edited, like the plate. A
// wrong one is fixed by deleting the vehicle and registering it again. So the
// type of a vehicle with a reservation never changes either (HU-31 AC-13).
const VEHICLE = { id: 'veh-1', plate: 'ABC123', vehicleType: 'car', brand: 'Mercedes-Benz', model: 'C 200', color: 'Rojo', visualDescription: '' };
const NOTE = 'Si te equivocaste en el tipo o la marca, elimina el vehículo y regístralo de nuevo.';
const LOCKED = 'El tipo y la marca de un vehículo no se pueden cambiar. Si te equivocaste, elimina el vehículo y regístralo de nuevo';

async function openEdit(vehicle = VEHICLE) {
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

// A value that is not edited: the term and its value
const valueOf = (term) => screen.getByText(term, { selector: 'dt' }).nextElementSibling;
const save = (user) => user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

beforeEach(() => {
    getVehicle.mockReset();
    getVehicleBrands.mockReset();
    updateVehicle.mockReset().mockResolvedValue({ data: {} });
});

describe('The type and the brand in "Editar vehículo" (#429)', () => {
    test('are shown like the plate: as data and not as fields, without the mark of a required field', async () => {
        // Act
        await openEdit();

        // Assert
        expect(valueOf('Tipo de vehículo')).toHaveTextContent(/^Carro$/);
        expect(valueOf('Marca')).toHaveTextContent(/^Mercedes-Benz$/);
        expect(valueOf('Placa')).toHaveTextContent(/^ABC123$/);
        for (const term of ['Tipo de vehículo', 'Marca', 'Placa']) {
            expect(valueOf(term).tagName).toBe('DD');
            expect(screen.queryByLabelText(term)).toBeNull();
        }
    });

    test('the text of the card, which says how to fix the type or the brand, goes once, under the brand', async () => {
        // Act
        await openEdit();

        // Assert
        expect(screen.getAllByText(NOTE)).toHaveLength(1);
        expect(document.getElementById('vehicleType-note')).toBeNull();
        expect(valueOf('Marca').closest('dl').nextElementSibling).toBe(document.getElementById('brand-note'));
        expect(document.getElementById('brand-note')).toHaveTextContent(NOTE);
    });

    test('a long value goes on to the next line instead of being cut', async () => {
        // Act
        await openEdit({ ...VEHICLE, vehicleType: 'truck', brand: 'Ensamblada (sin marca)' });

        // Assert
        expect(valueOf('Tipo de vehículo')).toHaveClass('wrap-anywhere');
        expect(valueOf('Marca')).toHaveClass('wrap-anywhere');
    });

    test('there is no list of types or of brands, so the list of brands is not asked for', async () => {
        // Act
        await openEdit();

        // Assert
        expect(screen.queryByRole('combobox')).toBeNull();
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(getVehicleBrands).not.toHaveBeenCalled();
    });

    test.each([
        ['motorcycle', 'ABC12D', 'Moto'],
        ['tricycle', '123ABC', 'Motocarro'],
        ['truck', 'ABC123', 'Vehículo pesado'],
    ])('a %s shows the name of its type (%s, %s)', async (vehicleType, plate, label) => {
        // Act
        await openEdit({ ...VEHICLE, vehicleType, plate });

        // Assert
        expect(valueOf('Tipo de vehículo')).toHaveTextContent(new RegExp(`^${label}$`));
    });

    test('saving sends the type and the brand as they are saved, with the other changes', async () => {
        // Arrange
        const user = await openEdit();
        await user.clear(screen.getByLabelText(/^Color/));
        await user.type(screen.getByLabelText(/^Color/), 'Azul');

        // Act
        await save(user);

        // Assert
        expect(updateVehicle).toHaveBeenCalledWith('veh-1', expect.objectContaining({ vehicleType: 'car', brand: 'Mercedes-Benz', color: 'Azul' }));
        expect(await screen.findByText('Mis vehículos')).toBeInTheDocument();
    });

    test('a brand saved with other capitals is sent as it is saved', async () => {
        // Arrange: a vehicle saved before the list (#429)
        const user = await openEdit({ ...VEHICLE, brand: 'MERCEDES BENZ' });

        // Act
        await save(user);

        // Assert
        expect(updateVehicle.mock.calls[0][1]).toMatchObject({ brand: 'MERCEDES BENZ' });
    });

    test('if the API answers that they changed, the screen stays with the message', async () => {
        // Arrange
        updateVehicle.mockRejectedValue({ response: { status: 400, data: { code: 'VEHICLE_FIELD_LOCKED', fields: ['vehicleType'] } } });
        const user = await openEdit();

        // Act
        await save(user);

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(LOCKED);
        expect(screen.queryByText('Mis vehículos')).toBeNull();
    });
});

// #465: with a bigger text, the panel does not split the brand with a hyphen
describe('The brand of "Editar vehículo" with a bigger text (#465)', () => {
    test('the brand keeps its words whole, and the type does not need it', async () => {
        // Act
        await openEdit({ ...VEHICLE, vehicleType: 'truck', brand: 'International' });

        // Assert
        const brand = valueOf('Marca').querySelector('[data-whole-words]');
        expect(brand).toHaveTextContent(/^International$/);
        expect(document.querySelectorAll('[data-whole-words]')).toHaveLength(1);
    });
});
