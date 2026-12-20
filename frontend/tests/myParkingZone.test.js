import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MyParkingZone from '../src/pages/MyParkingZone';
import { getAllZones, toggleZone } from '../src/services/zoneService';
import { getParkingSummary, getTodaysReservations } from '../src/services/myParkingService';
import { getZoneReviews } from '../src/services/reviewService';

// The screen does not call the real API
jest.mock('../src/services/zoneService', () => ({
    getAllZones: jest.fn(),
    toggleZone: jest.fn(),
}));
// HU-38 (#494): the section "Administradores" has its own tests
jest.mock('../src/services/zoneInvitationService', () => ({ getZoneAdminsForPanel: jest.fn(() => new Promise(() => {})), inviteFromPanel: jest.fn() }));
jest.mock('../src/services/myParkingService', () => ({
    getParkingSummary: jest.fn(),
    getTodaysReservations: jest.fn(),
}));
// #491: the reviews of the zone are not part of these tests
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn(() => new Promise(() => {})), replyToReview: jest.fn() }));

// #487 (HU-34): the page of one zone in "Mi parqueadero": its summary of
// today (AC-02), "Reservas de hoy" (AC-03, its own test), the edit form
// (AC-06) and turning it on or off (AC-07).

const ZONE = {
    id: 'zone-1',
    name: 'Parqueadero La Pradera',
    address: 'Carrera 16 # 25-40, Dosquebradas',
    contactPhone: '3104567890',
    isActive: true,
    open24h: true,
    schedule: [],
    totalSlots: 30,
    availableSlots: 22,
    activeReservations: 5,
    vehicleTypes: [],
};
const OTHER = { ...ZONE, id: 'zone-2', name: 'Parqueadero El Lago' };
const SUMMARY = {
    zone: { id: 'zone-1', name: 'Parqueadero La Pradera', isActive: true },
    date: '2026-12-14',
    spots: {
        totalSlots: 30,
        availableSlots: 22,
        occupiedSlots: 8,
        vehicleTypes: [
            { vehicleType: 'truck', isAccepting: false, totalSlots: 4, availableSlots: 3, occupiedSlots: 1 },
            { vehicleType: 'car', isAccepting: true, totalSlots: 20, availableSlots: 14, occupiedSlots: 6 },
            { vehicleType: 'motorcycle', isAccepting: true, totalSlots: 10, availableSlots: 1, occupiedSlots: 9 },
        ],
    },
    reservationsToday: { inProgress: 3, upcoming: 3, finished: 4, total: 10 },
    incomeToday: 48750,
};

function renderZone({ state } = {}) {
    render(
        <MemoryRouter initialEntries={[{ pathname: '/my-parking/zones/zone-1', state }]}>
            <Routes>
                <Route path="/my-parking/zones/:id" element={<MyParkingZone />} />
                <Route path="/my-parking" element={<p>Mis zonas</p>} />
            </Routes>
        </MemoryRouter>,
    );
}

const title = () => screen.findByRole('heading', { level: 1, name: 'Parqueadero La Pradera' });
// The card of the summary whose name is `label`
const summaryCard = (label) => screen.getAllByText(label).find((element) => element.tagName === 'P').closest('div');

beforeEach(() => {
    jest.clearAllMocks();
    getAllZones.mockResolvedValue({ data: { zones: [ZONE, OTHER] } });
    getParkingSummary.mockResolvedValue({ data: SUMMARY });
    getTodaysReservations.mockResolvedValue({ data: { zone: { id: 'zone-1' }, date: '2026-12-14', search: null, reservations: [] } });
});

describe('The page of a zone in "Mi parqueadero" (#487)', () => {
    test('shows the zone with its status, its address, its hours and the phone of the parking lot', async () => {
        // Act
        renderZone();

        // Assert
        await title();
        expect(getParkingSummary).toHaveBeenCalledWith('zone-1');
        expect(screen.getByText('Activa')).toBeInTheDocument();
        expect(screen.getByText('Carrera 16 # 25-40, Dosquebradas')).toBeInTheDocument();
        expect(screen.getByText('Abierta 24 horas')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: '310 456 7890' })).toHaveAttribute('href', 'tel:+573104567890');
        expect(document.title).toBe('Parqueadero La Pradera | Mi parqueadero | PARKEA');
    });

    test('a zone without a phone says so', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [{ ...ZONE, contactPhone: null }, OTHER] } });

        // Act
        renderZone();

        // Assert
        await title();
        expect(screen.getByText('Sin teléfono del parqueadero')).toBeInTheDocument();
    });

    test('a phone that is not of 10 digits shows as it is, without a link to call it', async () => {
        // Arrange: saved before the rule of the phone of a parking lot (HU-33)
        getAllZones.mockResolvedValue({ data: { zones: [{ ...ZONE, contactPhone: '606 3334455 ext 2' }, OTHER] } });

        // Act
        renderZone();

        // Assert
        await title();
        const phone = screen.getByText('606 3334455 ext 2');
        expect(phone.closest('a')).toBeNull();
        expect(screen.queryByRole('link', { name: '606 3334455 ext 2' })).not.toBeInTheDocument();
    });

    test('the summary of today: free spots, reservations by state and the income of simulated payments (AC-02)', async () => {
        // Act
        renderZone();

        // Assert
        await title();
        expect(summaryCard('Cupos libres ahora')).toHaveTextContent('22 de 30');
        expect(summaryCard('Cupos libres ahora')).toHaveTextContent('8 cupos no disponibles en este momento');
        expect(summaryCard('Reservas de hoy')).toHaveTextContent('10');
        expect(summaryCard('Reservas de hoy')).toHaveTextContent('3 en curso · 3 por llegar · 4 terminadas');
        expect(summaryCard('Ingresos de hoy')).toHaveTextContent('$ 48.750');
        expect(summaryCard('Ingresos de hoy')).toHaveTextContent('De pagos simulados: no son cobros reales');
    });

    test('the spots of each type, in the order of every screen, with their state in words and what makes a spot not available (AC-02)', async () => {
        // Act
        renderZone();

        // Assert
        await title();
        const section = screen.getByRole('region', { name: 'Cupos por tipo' });
        const types = within(section).getAllByRole('listitem');
        expect(types.map((item) => item.textContent)).toEqual([
            'Carro:Disponible14 libres de 20 · 6 no disponibles',
            'Moto:Casi llena1 libre de 10 · 9 no disponibles',
            'Vehículo pesado:No recibe reservas nuevas3 libres de 4 · 1 no disponible',
        ]);
        // #373: the 30 minutes of the shortest stay and the 10 kept between two stays
        expect(section).toHaveTextContent(
            'Un cupo no disponible tiene un vehículo parqueado, o una reserva (pagada o por pagar) que empieza en menos de 40 minutos o que terminó hace menos de 10.',
        );
    });

    test('"Reservas de hoy" is on the page', async () => {
        // Act
        renderZone();

        // Assert
        await title();
        expect(screen.getByRole('region', { name: 'Reservas de hoy' })).toBeInTheDocument();
        await waitFor(() => expect(getTodaysReservations).toHaveBeenCalledWith('zone-1', '', expect.anything()));
    });

    test('"Editar zona" opens the form of the zone in "Mi parqueadero" (AC-06)', async () => {
        // Act
        renderZone();

        // Assert
        await title();
        expect(screen.getByRole('link', { name: 'Editar zona' })).toHaveAttribute('href', '/my-parking/zones/zone-1/edit');
    });

    test('with several zones it links back to the list', async () => {
        // Act
        renderZone();
        await title();

        // Assert
        expect(screen.getByRole('link', { name: 'Mis zonas' })).toHaveAttribute('href', '/my-parking');
    });

    test('with one zone it has no link back to the list', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [ZONE] } });

        // Act
        renderZone();

        // Assert
        await title();
        expect(screen.queryByRole('link', { name: 'Mis zonas' })).not.toBeInTheDocument();
    });

    test('shows the confirmation of the zone just saved', async () => {
        // Act
        renderZone({ state: { zoneUpdated: { id: 'zone-1', name: 'Parqueadero La Pradera', rateChanged: true } } });

        // Assert
        await title();
        expect(screen.getByText('Los cambios de la zona Parqueadero La Pradera se guardaron. La nueva tarifa aplica solo a las reservas nuevas.')).toBeInTheDocument();
    });

    test('an inactive zone says what that means', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [{ ...ZONE, isActive: false }, OTHER] } });

        // Act
        renderZone();

        // Assert
        await title();
        expect(screen.getByText('Inactiva')).toBeInTheDocument();
        expect(screen.getByText(/Esta zona está inactiva: no aparece en la lista pública ni recibe reservas nuevas/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Activar zona' })).toBeInTheDocument();
    });

    test('"Actualizar" reads the summary and "Reservas de hoy" again', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZone();
        await title();
        await waitFor(() => expect(getTodaysReservations).toHaveBeenCalledTimes(1));
        getParkingSummary.mockResolvedValue({ data: { ...SUMMARY, incomeToday: 52000 } });

        // Act
        await user.click(screen.getByRole('button', { name: 'Actualizar' }));

        // Assert
        expect(await screen.findByText('$ 52.000')).toBeInTheDocument();
        expect(getParkingSummary).toHaveBeenCalledTimes(2);
        await waitFor(() => expect(getTodaysReservations).toHaveBeenCalledTimes(2));
    });

    test('if "Actualizar" fails, the data on screen stay and it says why', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZone();
        await title();
        getParkingSummary.mockRejectedValue(new Error('Network Error'));

        // Act
        await user.click(screen.getByRole('button', { name: 'Actualizar' }));

        // Assert
        expect(await screen.findByText(/No pudimos actualizar los datos\./)).toBeInTheDocument();
        expect(screen.getByText('$ 48.750')).toBeInTheDocument();
    });
});

describe('Turning the zone on or off, with the dialog of "Gestión de zonas" (AC-07)', () => {
    test('reads the reservations of now, and the dialog counts them', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZone();
        await title();
        getAllZones.mockResolvedValue({ data: { zones: [{ ...ZONE, activeReservations: 7 }, OTHER] } });

        // Act
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));

        // Assert
        const dialog = await screen.findByRole('alertdialog');
        expect(dialog).toHaveTextContent('Vas a desactivar la zona Parqueadero La Pradera.');
        expect(dialog).toHaveTextContent('Tiene 7 reservas pendientes o activas, que seguirán válidas hasta que terminen.');
        expect(getAllZones).toHaveBeenCalledTimes(2);
    });

    test('confirming deactivates it, and the page says so', async () => {
        // Arrange
        toggleZone.mockResolvedValue({ data: { zone: { ...ZONE, isActive: false } } });
        const user = userEvent.setup();
        renderZone();
        await title();
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));
        const dialog = await screen.findByRole('alertdialog');

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Desactivar zona' }));

        // Assert
        expect(toggleZone).toHaveBeenCalledWith('zone-1', false);
        expect(await screen.findByText(/fue desactivada\. Ya no aparece en la lista pública ni acepta reservas nuevas\./)).toBeInTheDocument();
        expect(screen.getByText('Inactiva')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Activar zona' })).toBeInTheDocument();
    });

    test('without the count the dialog still opens, and says why it is missing', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZone();
        await title();
        getAllZones.mockRejectedValue(new Error('Network Error'));

        // Act
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));

        // Assert
        const dialog = await screen.findByRole('alertdialog');
        expect(dialog).toHaveTextContent('No pudimos consultar el número de reservas.');
    });

    test('a failed change shows its error in the dialog', async () => {
        // Arrange
        toggleZone.mockRejectedValue({ response: { data: { code: 'ZONE_NOT_FOUND' } } });
        const user = userEvent.setup();
        renderZone();
        await title();
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));
        const dialog = await screen.findByRole('alertdialog');

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Desactivar zona' }));

        // Assert
        expect(await within(dialog).findByText('Zona no encontrada')).toBeInTheDocument();
        expect(screen.getByText('Activa')).toBeInTheDocument();
    });
});

describe('A zone that cannot be shown', () => {
    test('a zone of someone else is not found (HU-32 AC-08)', async () => {
        // Arrange
        getParkingSummary.mockRejectedValue({ response: { data: { code: 'ZONE_NOT_FOUND' } } });

        // Act
        renderZone();

        // Assert
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('No encontramos esta zona entre las tuyas.');
        expect(within(alert).queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
        expect(within(alert).getByRole('link', { name: 'Volver a Mi parqueadero' })).toHaveAttribute('href', '/my-parking');
    });

    test('a zone that is not in their list is not found either', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [OTHER] } });

        // Act
        renderZone();

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos esta zona entre las tuyas.');
    });

    test('if only their list fails, the page opens with the summary', async () => {
        // Arrange
        getAllZones.mockRejectedValue(new Error('Network Error'));

        // Act
        renderZone();

        // Assert
        await title();
        expect(summaryCard('Ingresos de hoy')).toHaveTextContent('$ 48.750');
        expect(screen.queryByText('Carrera 16 # 25-40, Dosquebradas')).not.toBeInTheDocument();
    });

    test('a failed reading says why and can be repeated', async () => {
        // Arrange
        getParkingSummary.mockRejectedValueOnce(new Error('Network Error'));
        const user = userEvent.setup();
        renderZone();
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('No pudimos cargar la zona.');

        // Act
        await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));

        // Assert
        await title();
    });
});

// #549: an "Actualizar" that was still waiting when the zone was turned on or
// off answers with the state from before, so the page keeps the state shown
describe('An older "Actualizar" after turning the zone on or off (#549)', () => {
    // An answer that waits until `release` is called
    function held() {
        let release;
        const promise = new Promise((resolve) => {
            release = resolve;
        });
        return { promise, release };
    }

    // "Actualizar" is pressed and its two readings wait; then the zone is
    // turned on or off with the dialog, which reads the list again
    async function changeWhileRefreshing(user, { buttonName, after }) {
        const zones = held();
        const summary = held();
        getAllZones.mockReturnValueOnce(zones.promise);
        getParkingSummary.mockReturnValueOnce(summary.promise);
        await user.click(screen.getByRole('button', { name: 'Actualizar' }));
        expect(await screen.findByRole('button', { name: 'Actualizando…' })).toBeInTheDocument();

        toggleZone.mockResolvedValue({ data: { zone: { ...ZONE, isActive: after } } });
        await user.click(screen.getByRole('button', { name: buttonName }));
        const dialog = await screen.findByRole('alertdialog');
        await user.click(within(dialog).getByRole('button', { name: buttonName }));
        await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
        return { zones, summary };
    }

    test('deactivating it while "Actualizar" waits keeps it inactive, and the rest of the answer is used', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZone();
        await title();
        const { zones, summary } = await changeWhileRefreshing(user, { buttonName: 'Desactivar zona', after: false });

        // Act: the older answer still says the zone is active
        zones.release({ data: { zones: [ZONE, OTHER] } });
        summary.release({ data: { ...SUMMARY, incomeToday: 52000 } });

        // Assert
        expect(await screen.findByText('$ 52.000')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Actualizar' })).toBeInTheDocument();
        expect(screen.getByText('Inactiva')).toBeInTheDocument();
        expect(screen.queryByText('Activa')).not.toBeInTheDocument();
        expect(screen.getByText(/Esta zona está inactiva: no aparece en la lista pública/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Activar zona' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Desactivar zona' })).not.toBeInTheDocument();
    });

    test('activating it while "Actualizar" waits keeps it active', async () => {
        // Arrange
        const inactive = { ...ZONE, isActive: false };
        const inactiveSummary = { ...SUMMARY, zone: { ...SUMMARY.zone, isActive: false } };
        getAllZones.mockResolvedValue({ data: { zones: [inactive, OTHER] } });
        getParkingSummary.mockResolvedValue({ data: inactiveSummary });
        const user = userEvent.setup();
        renderZone();
        await title();
        const { zones, summary } = await changeWhileRefreshing(user, { buttonName: 'Activar zona', after: true });

        // Act: the older answer still says the zone is inactive
        zones.release({ data: { zones: [inactive, OTHER] } });
        summary.release({ data: { ...inactiveSummary, incomeToday: 52000 } });

        // Assert
        expect(await screen.findByText('$ 52.000')).toBeInTheDocument();
        expect(screen.getByText('Activa')).toBeInTheDocument();
        expect(screen.queryByText('Inactiva')).not.toBeInTheDocument();
        expect(screen.queryByText(/Esta zona está inactiva/)).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Desactivar zona' })).toBeInTheDocument();
    });

    test('when only the summary answers, its older state does not come back either', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZone();
        await title();
        const { zones, summary } = await changeWhileRefreshing(user, { buttonName: 'Desactivar zona', after: false });

        // Act: the list fails, so the page takes the zone of the summary
        zones.release(Promise.reject(new Error('Network Error')));
        summary.release({ data: { ...SUMMARY, incomeToday: 52000 } });

        // Assert
        expect(await screen.findByText('$ 52.000')).toBeInTheDocument();
        expect(screen.getByText('Inactiva')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Activar zona' })).toBeInTheDocument();
    });

    test('when the dialog finds the zone deactivated by someone else, the older answer does not bring it back', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZone();
        await title();
        const zones = held();
        const summary = held();
        getAllZones.mockReturnValueOnce(zones.promise);
        getParkingSummary.mockReturnValueOnce(summary.promise);
        await user.click(screen.getByRole('button', { name: 'Actualizar' }));
        getAllZones.mockResolvedValueOnce({ data: { zones: [{ ...ZONE, isActive: false }, OTHER] } });
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));
        const dialog = await screen.findByRole('alertdialog');
        expect(dialog).toHaveTextContent('Activar zona');
        await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

        // Act: the older answer still says the zone is active
        zones.release({ data: { zones: [ZONE, OTHER] } });
        summary.release({ data: { ...SUMMARY, incomeToday: 52000 } });

        // Assert
        expect(await screen.findByText('$ 52.000')).toBeInTheDocument();
        expect(screen.getByText('Inactiva')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Activar zona' })).toBeInTheDocument();
    });

    test('a dialog that finds the same state does not stop an older answer', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZone();
        await title();
        const zones = held();
        const summary = held();
        getAllZones.mockReturnValueOnce(zones.promise);
        getParkingSummary.mockReturnValueOnce(summary.promise);
        await user.click(screen.getByRole('button', { name: 'Actualizar' }));
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));
        const dialog = await screen.findByRole('alertdialog');
        await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

        // Act: nothing changed on the page, so its answer is used as it comes
        zones.release({ data: { zones: [{ ...ZONE, isActive: false }, OTHER] } });
        summary.release({ data: { ...SUMMARY, zone: { ...SUMMARY.zone, isActive: false } } });

        // Assert
        expect(await screen.findByText('Inactiva')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Activar zona' })).toBeInTheDocument();
    });

    test('an "Actualizar" asked after the change shows the state as it comes', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZone();
        await title();
        toggleZone.mockResolvedValue({ data: { zone: { ...ZONE, isActive: false } } });
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));
        const dialog = await screen.findByRole('alertdialog');
        await user.click(within(dialog).getByRole('button', { name: 'Desactivar zona' }));
        expect(await screen.findByText('Inactiva')).toBeInTheDocument();
        // Someone else activated it again
        getAllZones.mockResolvedValue({ data: { zones: [ZONE, OTHER] } });
        getParkingSummary.mockResolvedValue({ data: { ...SUMMARY, incomeToday: 52000 } });

        // Act
        await user.click(screen.getByRole('button', { name: 'Actualizar' }));

        // Assert
        expect(await screen.findByText('$ 52.000')).toBeInTheDocument();
        expect(screen.getByText('Activa')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Desactivar zona' })).toBeInTheDocument();
    });
});

describe('The reviews of the zone in "Mi parqueadero" (#491)', () => {
    test('the section "Reseñas" goes under "Reservas de hoy" and reads the reviews of the zone', async () => {
        // Act
        renderZone();

        // Assert
        await title();
        const section = screen.getByRole('region', { name: 'Reseñas' });
        expect(within(section).getByText('Cargando reseñas…')).toBeInTheDocument();
        expect(getZoneReviews).toHaveBeenCalledWith('zone-1');
    });
});
