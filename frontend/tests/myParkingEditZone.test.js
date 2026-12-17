import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import EditZone from '../src/pages/EditZone';
import { getAllZones, getZone, updateZone } from '../src/services/zoneService';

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

// #487 (HU-34 AC-06): "Editar zona" of a zone administrator, in "Mi
// parqueadero". They change the hours, the vehicle types with their spots
// and rates, and the phone of the parking lot; the name, the address and the
// location show without being changed, and are never sent (the API answers
// ZONE_FIELD_LOCKED when they come).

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
const LISTED = {
    ...ZONE,
    activeReservations: 2,
    vehicleTypes: [{ ...ZONE.vehicleTypes[0], isAccepting: true, spotsInUse: 2, openReservations: 2 }],
};

// The page the form goes back to, with what it receives
function ZonePage() {
    const { pathname, state } = useLocation();
    return <p>{`Página ${pathname} ${JSON.stringify(state ?? null)}`}</p>;
}

async function renderEdit({ zone = ZONE, listed = [LISTED], wait = true } = {}) {
    getZone.mockResolvedValue({ data: { zone } });
    if (listed) getAllZones.mockResolvedValue({ data: { zones: listed } });
    else getAllZones.mockRejectedValue(new Error('Network Error'));
    updateZone.mockResolvedValue({ data: { zone } });
    const user = userEvent.setup();
    render(
        <MemoryRouter initialEntries={['/my-parking/zones/zone-1/edit']}>
            <Routes>
                <Route path="/my-parking/zones/:id/edit" element={<EditZone forZoneAdmin />} />
                <Route path="/my-parking/zones/:id" element={<ZonePage />} />
                <Route path="/my-parking" element={<p>Mi parqueadero</p>} />
            </Routes>
        </MemoryRouter>,
    );
    if (wait) await screen.findByLabelText(/Teléfono del parqueadero/);
    return user;
}

const phoneField = () => screen.getByLabelText(/Teléfono del parqueadero/);
const save = () => screen.getByRole('button', { name: 'Guardar cambios' });

beforeEach(() => {
    jest.clearAllMocks();
});

describe('"Editar zona" of a zone administrator (#487)', () => {
    test('shows the name, the address and the location without fields to change them', async () => {
        // Act
        await renderEdit();

        // Assert: the values are on screen, and no field holds them
        expect(screen.getByText('Parqueadero La Pradera')).toBeInTheDocument();
        expect(screen.getByText('Carrera 16 # 25-40, Dosquebradas')).toBeInTheDocument();
        expect(screen.getByText('4.8336')).toBeInTheDocument();
        expect(screen.getByText('-75.6756')).toBeInTheDocument();
        expect(screen.queryByRole('textbox', { name: /Nombre de la zona/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('textbox', { name: /Dirección/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('textbox', { name: /Latitud/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('textbox', { name: /Longitud/ })).not.toBeInTheDocument();
        expect(screen.getByText('Solo el administrador de PARKEA puede cambiar el nombre, la dirección y la ubicación.')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Ubicación' })).toBeInTheDocument();
    });

    test('the phone of the parking lot starts with the saved one and is optional', async () => {
        // Act
        await renderEdit();

        // Assert
        expect(phoneField()).toHaveValue('3104567890');
        expect(phoneField()).not.toBeRequired();
        expect(screen.getByText('(opcional)')).toBeInTheDocument();
    });

    test('saving sends the hours, the types and the phone, never the name, the address or the location', async () => {
        // Arrange
        const user = await renderEdit();
        await user.clear(phoneField());
        await user.type(phoneField(), '315 777 8899');

        // Act
        await user.click(save());

        // Assert
        expect(updateZone).toHaveBeenCalledTimes(1);
        const [id, body] = updateZone.mock.calls[0];
        expect(id).toBe('zone-1');
        expect(body).toEqual({
            contactPhone: '3157778899',
            vehicleTypes: [{ vehicleType: 'car', totalSlots: 20, hourlyRate: 3000 }],
            open24h: true,
        });
    });

    test('an empty phone is sent as null, which removes it', async () => {
        // Arrange
        const user = await renderEdit();
        await user.clear(phoneField());

        // Act
        await user.click(save());

        // Assert
        expect(updateZone.mock.calls[0][1].contactPhone).toBeNull();
    });

    test('a phone that is not a mobile is not sent, and its message goes next to it with the focus', async () => {
        // Arrange
        const user = await renderEdit();
        await user.clear(phoneField());
        await user.type(phoneField(), '6063334444');

        // Act
        await user.click(save());

        // Assert
        expect(updateZone).not.toHaveBeenCalled();
        expect(screen.getByText('Ingresa un celular de 10 dígitos que empiece por 3.')).toBeInTheDocument();
        expect(phoneField()).toHaveFocus();
        expect(phoneField()).toHaveAttribute('aria-invalid', 'true');
    });

    test('an error of the phone from the API goes next to it', async () => {
        // Arrange
        const user = await renderEdit();
        updateZone.mockRejectedValue({ response: { data: { code: 'VALIDATION_ERROR', errors: [{ path: 'contactPhone' }] } } });

        // Act
        await user.click(save());

        // Assert
        expect(await screen.findByText('Ingresa un celular de 10 dígitos que empiece por 3.')).toBeInTheDocument();
        expect(phoneField()).toHaveFocus();
    });

    test('a zone saved with a location outside Colombia (before #232) can still be saved', async () => {
        // Arrange
        const user = await renderEdit({ zone: { ...ZONE, latitude: '40.4168000', longitude: '-3.7038000' } });

        // Act
        await user.click(save());

        // Assert
        expect(updateZone).toHaveBeenCalledTimes(1);
    });

    test('after saving it goes back to the zone, with the confirmation', async () => {
        // Arrange
        const user = await renderEdit();

        // Act
        await user.click(save());

        // Assert
        expect(await screen.findByText(/^Página \/my-parking\/zones\/zone-1 /)).toHaveTextContent(
            JSON.stringify({ zoneUpdated: { id: 'zone-1', name: 'Parqueadero La Pradera', rateChanged: false } }),
        );
    });

    test('"Cancelar" goes back to the zone without saving', async () => {
        // Arrange
        const user = await renderEdit();

        // Act
        await user.click(screen.getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(await screen.findByText('Página /my-parking/zones/zone-1 null')).toBeInTheDocument();
        expect(updateZone).not.toHaveBeenCalled();
    });

    test('a zone that is not in their list is not found, though GET /zones/:id is public (HU-32 AC-08)', async () => {
        // Act
        await renderEdit({ listed: [{ ...LISTED, id: 'zone-2' }], wait: false });

        // Assert
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('No encontramos esta zona entre las tuyas. Puede que el enlace esté incompleto o que ya no la administres.');
        expect(within(alert).getByRole('link', { name: 'Volver a Mi parqueadero' })).toHaveAttribute('href', '/my-parking');
        expect(screen.queryByLabelText(/Teléfono del parqueadero/)).not.toBeInTheDocument();
    });

    test('without their list the form does not open, and it can be read again', async () => {
        // Arrange
        await renderEdit({ listed: null, wait: false });
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('No pudimos cargar los datos de la zona.');
        expect(within(alert).getByRole('link', { name: 'Volver a la zona' })).toHaveAttribute('href', '/my-parking/zones/zone-1');
        getAllZones.mockResolvedValue({ data: { zones: [LISTED] } });

        // Act
        await userEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(await screen.findByLabelText(/Teléfono del parqueadero/)).toBeInTheDocument();
    });
});

// HU-33: the phone of the parking lot is changed by its zone administrator.
// "Editar zona" of the super admin neither shows it nor sends it, so saving
// there keeps the phone the zone has.
describe('"Editar zona" of the super admin keeps the phone of the parking lot (#487)', () => {
    test('a zone with a phone opens without its field, and saving does not send it', async () => {
        // Arrange
        getZone.mockResolvedValue({ data: { zone: ZONE } });
        getAllZones.mockResolvedValue({ data: { zones: [LISTED] } });
        updateZone.mockResolvedValue({ data: { zone: ZONE } });
        const user = userEvent.setup();
        render(
            <MemoryRouter initialEntries={['/admin/zones/zone-1/edit']}>
                <Routes>
                    <Route path="/admin/zones/:id/edit" element={<EditZone />} />
                    <Route path="/admin/zones" element={<p>Lista de zonas</p>} />
                </Routes>
            </MemoryRouter>,
        );
        await screen.findByLabelText(/Nombre de la zona/);

        // Act
        await user.click(save());

        // Assert
        expect(screen.queryByLabelText(/Teléfono del parqueadero/)).not.toBeInTheDocument();
        expect(updateZone).toHaveBeenCalledTimes(1);
        expect(updateZone.mock.calls[0][1]).not.toHaveProperty('contactPhone');
        expect(updateZone.mock.calls[0][1]).toHaveProperty('name', 'Parqueadero La Pradera');
    });
});
