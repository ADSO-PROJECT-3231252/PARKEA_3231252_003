import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import CreateZone from '../src/pages/CreateZone';
import EditZone from '../src/pages/EditZone';
import { createZone, getAllZones, getZone, updateZone } from '../src/services/zoneService';

// The screens do not call the real API
jest.mock('../src/services/zoneService', () => ({
    getZone: jest.fn(),
    getAllZones: jest.fn(),
    createZone: jest.fn(),
    updateZone: jest.fn(),
    toggleZone: jest.fn(),
}));
// #491: the reviews of the zone are not part of these tests
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn(() => new Promise(() => {})) }));

// #531: "Crear zona" and "Editar zona" of the super admin have the phone of
// the parking lot (HU-33 AC-09), so a zone of the platform, which has no zone
// administrator (HU-32 AC-06), can have one too. It is optional, with the
// rule and the message of the other forms: a mobile of 10 digits that starts
// with 3. The rules themselves are tested in zoneRequestRules.test.js.

const PHONE_MESSAGE = 'Ingresa un celular de 10 dígitos que empiece por 3.';
const PHONE_HINT = 'Celular de 10 dígitos. Los usuarios lo ven al reservar para llamar al parqueadero. Déjalo vacío si no quieres mostrar ninguno.';

const phoneField = () => screen.getByLabelText(/^Teléfono del parqueadero/);
const button = (name) => screen.getByRole('button', { name });
const phoneApiError = { response: { data: { code: 'VALIDATION_ERROR', errors: [{ path: 'contactPhone' }] } } };

// The page the form goes back to, with what it receives
function ZoneList() {
    const { state } = useLocation();
    return <p>{`Lista de zonas ${JSON.stringify(state ?? null)}`}</p>;
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('"Crear zona" with the phone of the parking lot (#531)', () => {
    // "Crear zona" with its name, address, location, a type and its hours filled in
    async function renderCreate() {
        createZone.mockResolvedValue({ data: { zone: { id: 'zone-9', name: 'Centro' } } });
        const user = userEvent.setup({ delay: null });
        render(
            <MemoryRouter initialEntries={['/admin/zones/new']}>
                <Routes>
                    <Route path="/admin/zones/new" element={<CreateZone />} />
                    <Route path="/admin/zones" element={<ZoneList />} />
                </Routes>
            </MemoryRouter>,
        );
        await user.click(screen.getByLabelText(/Nombre de la zona/));
        await user.paste('Centro');
        await user.click(screen.getByLabelText(/Dirección/));
        await user.paste('Calle 1 # 2-3');
        fireEvent.change(screen.getByLabelText(/^Latitud/), { target: { value: '4.81' } });
        fireEvent.change(screen.getByLabelText(/^Longitud/), { target: { value: '-75.69' } });
        await user.click(screen.getByRole('checkbox', { name: 'Carro' }));
        await user.type(screen.getByLabelText(/^Cupos de carros/), '20');
        await user.type(screen.getByLabelText(/^Tarifa por hora de carros/), '3000');
        await user.click(screen.getByRole('radio', { name: /Abierta 24 horas/ }));
        return user;
    }

    test('the phone is optional and empty, after the address, with its hint', async () => {
        // Act
        await renderCreate();

        // Assert
        expect(screen.getByLabelText('Teléfono del parqueadero (opcional)')).toBe(phoneField());
        expect(phoneField()).toHaveValue('');
        expect(phoneField()).not.toBeRequired();
        expect(phoneField()).toHaveAttribute('type', 'tel');
        expect(phoneField()).toHaveAccessibleDescription(PHONE_HINT);
        const fields = [...document.querySelectorAll('input[type="text"], input[type="tel"]')].map((input) => input.id);
        expect(fields.slice(0, 3)).toEqual(['name', 'address', 'contactPhone']);
    });

    test('without a phone the zone is created with contactPhone null, and the list confirms it', async () => {
        // Arrange
        const user = await renderCreate();

        // Act
        await user.click(button('Guardar zona'));

        // Assert
        expect(createZone).toHaveBeenCalledTimes(1);
        expect(createZone.mock.calls[0][0]).toEqual({
            name: 'Centro',
            address: 'Calle 1 # 2-3',
            latitude: 4.81,
            longitude: -75.69,
            vehicleTypes: [{ vehicleType: 'car', totalSlots: 20, hourlyRate: 3000 }],
            open24h: true,
            contactPhone: null,
        });
        expect(await screen.findByText(/Lista de zonas .*"zoneCreated":\{"id":"zone-9","name":"Centro"\}/)).toBeInTheDocument();
    });

    test('a phone typed with spaces, dashes and parentheses is sent with its digits only', async () => {
        // Arrange
        const user = await renderCreate();
        await user.type(phoneField(), '(315) 777-88 99');

        // Act
        await user.click(button('Guardar zona'));

        // Assert
        expect(createZone.mock.calls[0][0].contactPhone).toBe('3157778899');
    });

    test('a phone that is not a mobile is not sent, and its message goes next to it with the focus', async () => {
        // Arrange
        const user = await renderCreate();
        await user.type(phoneField(), '6063334444');

        // Act
        await user.click(button('Guardar zona'));

        // Assert
        expect(createZone).not.toHaveBeenCalled();
        expect(phoneField()).toHaveFocus();
        expect(phoneField()).toHaveAttribute('aria-invalid', 'true');
        expect(phoneField()).toHaveAccessibleDescription(PHONE_MESSAGE);
    });

    test('an error of the phone from the API goes next to it, with the focus', async () => {
        // Arrange
        const user = await renderCreate();
        await user.type(phoneField(), '3157778899');
        createZone.mockRejectedValue(phoneApiError);

        // Act
        await user.click(button('Guardar zona'));

        // Assert
        expect(await screen.findByText(PHONE_MESSAGE)).toBeInTheDocument();
        expect(phoneField()).toHaveFocus();
        expect(button('Guardar zona')).not.toHaveAttribute('aria-disabled');
    });
});

describe('"Editar zona" of the super admin with the phone of the parking lot (#531)', () => {
    const ZONE = {
        id: 'zone-1',
        name: 'Parqueadero La Pradera',
        address: 'Carrera 16 # 25-40, Dosquebradas',
        latitude: '4.8336000',
        longitude: '-75.6756000',
        contactPhone: '3104567890',
        isActive: true,
        open24h: true,
        schedule: [],
        totalSlots: 20,
        availableSlots: 18,
        vehicleTypes: [{ vehicleType: 'car', totalSlots: 20, availableSlots: 18, hourlyRate: 3000 }],
    };
    const listed = (zone) => ({
        ...zone,
        activeReservations: 2,
        vehicleTypes: [{ ...zone.vehicleTypes[0], isAccepting: true, spotsInUse: 2, openReservations: 2 }],
    });

    async function renderEdit(zone = ZONE) {
        getZone.mockResolvedValue({ data: { zone } });
        getAllZones.mockResolvedValue({ data: { zones: [listed(zone)] } });
        updateZone.mockResolvedValue({ data: { zone } });
        const user = userEvent.setup();
        render(
            <MemoryRouter initialEntries={['/admin/zones/zone-1/edit']}>
                <Routes>
                    <Route path="/admin/zones/:id/edit" element={<EditZone />} />
                    <Route path="/admin/zones" element={<ZoneList />} />
                </Routes>
            </MemoryRouter>,
        );
        await screen.findByLabelText(/^Teléfono del parqueadero/);
        return user;
    }

    test('the phone starts with the saved one, optional and after the address, and the name can still be changed', async () => {
        // Act
        await renderEdit();

        // Assert
        expect(phoneField()).toHaveValue('3104567890');
        expect(phoneField()).not.toBeRequired();
        expect(phoneField()).toHaveAccessibleDescription(PHONE_HINT);
        expect(screen.getByLabelText(/^Nombre de la zona/)).toHaveValue('Parqueadero La Pradera');
        const fields = [...document.querySelectorAll('input[type="text"], input[type="tel"]')].map((input) => input.id);
        expect(fields.slice(0, 3)).toEqual(['name', 'address', 'contactPhone']);
    });

    test('saving without touching it sends the saved phone with the rest of the zone', async () => {
        // Arrange
        const user = await renderEdit();

        // Act
        await user.click(button('Guardar cambios'));

        // Assert
        expect(updateZone).toHaveBeenCalledTimes(1);
        const [id, body] = updateZone.mock.calls[0];
        expect(id).toBe('zone-1');
        expect(body).toEqual({
            name: 'Parqueadero La Pradera',
            address: 'Carrera 16 # 25-40, Dosquebradas',
            latitude: 4.8336,
            longitude: -75.6756,
            vehicleTypes: [{ vehicleType: 'car', totalSlots: 20, hourlyRate: 3000 }],
            open24h: true,
            contactPhone: '3104567890',
        });
        expect(await screen.findByText(/Lista de zonas .*"zoneUpdated"/)).toBeInTheDocument();
    });

    test('a zone without a phone opens with the field empty, and saving keeps it without one', async () => {
        // Arrange: the API sends null, and the field must get an empty text
        // instead (React warns about an input whose value is null)
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
        const user = await renderEdit({ ...ZONE, contactPhone: null });
        expect(phoneField()).toHaveValue('');

        // Act
        await user.click(button('Guardar cambios'));

        // Assert
        expect(updateZone.mock.calls[0][1].contactPhone).toBeNull();
        expect(consoleError).not.toHaveBeenCalled();
        consoleError.mockRestore();
    });

    test('a phone is given to a zone without one, with its digits only', async () => {
        // Arrange
        const user = await renderEdit({ ...ZONE, contactPhone: null });
        await user.type(phoneField(), '315 777 8899');

        // Act
        await user.click(button('Guardar cambios'));

        // Assert
        expect(updateZone.mock.calls[0][1].contactPhone).toBe('3157778899');
    });

    test('an emptied field is sent as null, which removes the phone', async () => {
        // Arrange
        const user = await renderEdit();
        await user.clear(phoneField());

        // Act
        await user.click(button('Guardar cambios'));

        // Assert
        expect(updateZone.mock.calls[0][1]).toHaveProperty('contactPhone', null);
    });

    test('a phone that is not a mobile is not sent, and its message goes next to it with the focus', async () => {
        // Arrange
        const user = await renderEdit();
        await user.clear(phoneField());
        await user.type(phoneField(), '3101234');

        // Act
        await user.click(button('Guardar cambios'));

        // Assert
        expect(updateZone).not.toHaveBeenCalled();
        expect(phoneField()).toHaveFocus();
        expect(phoneField()).toHaveAttribute('aria-invalid', 'true');
        expect(phoneField()).toHaveAccessibleDescription(PHONE_MESSAGE);
    });

    test('with an empty name and a wrong phone, both show their message and the focus goes to the name', async () => {
        // Arrange
        const user = await renderEdit();
        await user.clear(screen.getByLabelText(/^Nombre de la zona/));
        await user.clear(phoneField());
        await user.type(phoneField(), '6063334444');

        // Act
        await user.click(button('Guardar cambios'));

        // Assert
        expect(updateZone).not.toHaveBeenCalled();
        expect(screen.getByLabelText(/^Nombre de la zona/)).toHaveFocus();
        expect(phoneField()).toHaveAccessibleDescription(PHONE_MESSAGE);
    });

    test('an error of the phone from the API goes next to it, with the focus', async () => {
        // Arrange
        const user = await renderEdit();
        updateZone.mockRejectedValue(phoneApiError);

        // Act
        await user.click(button('Guardar cambios'));

        // Assert
        expect(await screen.findByText(PHONE_MESSAGE)).toBeInTheDocument();
        expect(phoneField()).toHaveFocus();
    });
});
