import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import VehicleList from '../src/pages/VehicleList';
import { getVehicles } from '../src/services/vehicleService';
import { isBicycle, vehicleIdText } from '../src/utils/vehicleIdentity';

jest.mock('../src/services/vehicleService', () => ({
    getVehicles: jest.fn(),
    setDefaultVehicle: jest.fn(),
    deleteVehicle: jest.fn(),
}));

// #428: in "Mis vehículos" a bicycle shows the serial of its frame (its
// reference) where the plate goes, in a box like the plate but without the
// Colombian stripe, or "Sin referencia". A car keeps its plate.
const WITH_SERIAL = { id: 1, plate: null, frameSerial: 'WTU123-X', vehicleType: 'bicycle', brand: 'GW', model: 'Zeus', color: 'Negro', visualDescription: 'Canasta', isDefault: true };
const WITHOUT_SERIAL = { id: 2, plate: null, frameSerial: null, vehicleType: 'bicycle', brand: 'Trek', model: 'Marlin 5', color: 'Rojo', visualDescription: 'Parrilla', isDefault: false };
const CAR = { id: 3, plate: 'GHT421', frameSerial: null, vehicleType: 'car', brand: 'Mazda', model: 'CX-30', color: 'Gris', isDefault: false };
const LONG_SERIAL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123';

async function renderList(vehicles) {
    getVehicles.mockResolvedValue({ data: { vehicles } });
    render(<MemoryRouter initialEntries={['/vehicles']}><VehicleList /></MemoryRouter>);
    await screen.findByText(vehicles[0].brand);
}

// The card of a vehicle, by its brand
const cardOf = (brand) => screen.getByText(brand).closest('.rounded-lg');

beforeEach(() => {
    jest.resetAllMocks();
});

describe('How a vehicle is told apart (#428)', () => {
    test.each([
        [CAR, 'placa GHT421'],
        [WITH_SERIAL, 'referencia WTU123-X'],
        [WITHOUT_SERIAL, 'sin referencia'],
    ])('%o is "%s"', (vehicle, text) => {
        expect(vehicleIdText(vehicle)).toBe(text);
    });

    test('only a bicycle is a bicycle', () => {
        expect([CAR, WITH_SERIAL, { vehicleType: 'tricycle' }, undefined].map(isBicycle)).toEqual([false, true, false, false]);
    });
});

describe('A bicycle in "Mis vehículos" (#428)', () => {
    test('shows its reference where the plate goes, without "Colombia" and without "Sin placa"', async () => {
        // Act
        await renderList([WITH_SERIAL, CAR]);

        // Assert
        const card = cardOf('GW');
        expect(within(card).getByText('WTU123-X')).toHaveClass('font-mono');
        expect(within(card).getByText('WTU123-X')).toHaveTextContent('Referencia WTU123-X');
        expect(within(card).queryByText('Colombia')).toBeNull();
        expect(within(card).queryByText(/sin placa/i)).toBeNull();
    });

    test('without a serial, the same box says "Sin referencia"', async () => {
        // Act
        await renderList([WITHOUT_SERIAL]);

        // Assert
        const card = cardOf('Trek');
        expect(within(card).getByText('Sin referencia')).toBeInTheDocument();
        expect(within(card).queryByText('Colombia')).toBeNull();
    });

    test('a long serial goes on to the next line inside the box, which keeps the width of the plate', async () => {
        // Act
        await renderList([{ ...WITH_SERIAL, frameSerial: LONG_SERIAL }]);

        // Assert
        const text = screen.getByText(LONG_SERIAL);
        expect(text).toHaveClass('wrap-anywhere');
        expect(text.parentElement).toHaveClass('w-[128px]', 'shrink-0');
    });

    test('the reference and "Sin referencia" can shrink inside the box, so a bigger text or spacing never takes them out of it', async () => {
        // Act
        await renderList([WITH_SERIAL, WITHOUT_SERIAL]);

        // Assert: the accessibility panel sets overflow-wrap: break-word from
        // 64rem, and a flex child without min-w-0 does not shrink
        expect(screen.getByText('WTU123-X')).toHaveClass('min-w-0');
        expect(screen.getByText('Sin referencia')).toHaveClass('min-w-0');
    });

    test('a car keeps its plate with the Colombian stripe', async () => {
        // Act
        await renderList([WITH_SERIAL, CAR]);

        // Assert
        const card = cardOf('Mazda');
        expect(within(card).getByText('GHT421')).toBeInTheDocument();
        expect(within(card).getByText('Colombia')).toBeInTheDocument();
    });

    test('its buttons say its reference instead of a plate', async () => {
        // Act
        await renderList([WITH_SERIAL, WITHOUT_SERIAL]);

        // Assert
        expect(screen.getByRole('button', { name: 'Editar GW Zeus, referencia WTU123-X' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Eliminar Trek Marlin 5, sin referencia' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /placa null/i })).toBeNull();
    });

    test.each([
        [WITH_SERIAL, '¿Estás seguro de que deseas eliminar tu GW Zeus (referencia WTU123-X)? Esta acción no se puede deshacer.'],
        [WITHOUT_SERIAL, '¿Estás seguro de que deseas eliminar tu Trek Marlin 5 (sin referencia)? Esta acción no se puede deshacer.'],
        [CAR, '¿Estás seguro de que deseas eliminar tu Mazda CX-30 (placa GHT421)? Esta acción no se puede deshacer.'],
    ])('the delete dialog names it by what tells it apart (%#)', async (vehicle, message) => {
        // Arrange
        const user = userEvent.setup();
        await renderList([vehicle]);

        // Act
        await user.click(screen.getByRole('button', { name: new RegExp(`^Eliminar ${vehicle.brand}`) }));

        // Assert
        // #465: the brand and the model are an element of their own, so the
        // sentence is checked as a screen reader hears it
        expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(message);
    });
});
