import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TodayReservations from '../src/components/TodayReservations';
import { getTodaysReservations } from '../src/services/myParkingService';

// The component does not call the real API
jest.mock('../src/services/myParkingService', () => ({
    getTodaysReservations: jest.fn(),
}));

// #487 (HU-34 AC-03 to AC-05): "Reservas de hoy" of a zone in "Mi
// parqueadero", with the search by plate or by the serial of a bicycle.

// 2026-12-14 in Colombia (UTC-5)
const reservation = (overrides) => ({
    id: 'r1',
    startTime: '2026-12-14T13:00:00.000Z',
    endTime: '2026-12-14T15:00:00.000Z',
    openEnded: false,
    inProgress: true,
    vehicle: { vehicleType: 'car', plate: 'GHT421', frameSerial: null },
    spot: { number: 3, vehicleType: 'car' },
    client: { name: 'Laura G.', phone: '3001234567' },
    ...overrides,
});
const RESERVATIONS = [
    reservation(),
    reservation({
        id: 'r2',
        startTime: '2026-12-14T14:00:00.000Z',
        endTime: null,
        openEnded: true,
        vehicle: { vehicleType: 'bicycle', plate: null, frameSerial: 'WTU123-X' },
        spot: { number: 2, vehicleType: 'bicycle' },
        client: { name: 'Juan C.', phone: null },
    }),
    reservation({
        id: 'r3',
        startTime: '2026-12-14T20:00:00.000Z',
        endTime: '2026-12-14T22:00:00.000Z',
        inProgress: false,
        vehicle: { vehicleType: 'bicycle', plate: null, frameSerial: null },
        spot: { number: 1, vehicleType: 'bicycle' },
        client: { name: 'Sofía M.', phone: '3157778899' },
    }),
];
const answer = (reservations, search = null) => ({ data: { zone: { id: 'zone-1', name: 'Centro' }, date: '2026-12-14', search, reservations } });

const items = () => within(screen.getByRole('list', { name: 'Reservas de hoy' })).getAllByRole('listitem');

beforeEach(() => {
    jest.clearAllMocks();
    getTodaysReservations.mockResolvedValue(answer(RESERVATIONS));
});

describe('"Reservas de hoy" (#487)', () => {
    test('asks the reservations of the zone, without a search', async () => {
        // Act
        render(<TodayReservations zoneId="zone-1" />);

        // Assert
        expect(screen.getByText('Cargando las reservas de hoy…')).toHaveAttribute('role', 'status');
        await screen.findByRole('list', { name: 'Reservas de hoy' });
        expect(getTodaysReservations).toHaveBeenCalledTimes(1);
        expect(getTodaysReservations).toHaveBeenCalledWith('zone-1', '', { signal: expect.any(AbortSignal) });
        expect(screen.getByText('3 reservas')).toBeInTheDocument();
    });

    test('each one shows its state, its hours, the vehicle, its spot and the client (AC-03)', async () => {
        // Act
        render(<TodayReservations zoneId="zone-1" />);

        // Assert
        await screen.findByRole('list', { name: 'Reservas de hoy' });
        const [car, bicycle, noSerial] = items();
        expect(car).toHaveTextContent('En curso');
        expect(car).toHaveTextContent('08:00 a. m. – 10:00 a. m.');
        expect(car).toHaveTextContent('GHT421');
        expect(car).toHaveTextContent('Cupo 3 · Carro');
        expect(car).toHaveTextContent('Laura G.');

        expect(bicycle).toHaveTextContent('09:00 a. m. – Estadía abierta');
        expect(within(bicycle).getByText('Bicicleta')).toBeInTheDocument();
        expect(within(bicycle).getByText('WTU123-X')).toHaveClass('font-mono');
        expect(bicycle).toHaveTextContent('Cupo 2 · Bicicleta');

        expect(noSerial).toHaveTextContent('Por llegar');
        expect(within(noSerial).getByText('Sin serial')).not.toHaveClass('font-mono');
    });

    test('the phone of the client is a link to call it, and without one it says so (AC-03)', async () => {
        // Act
        render(<TodayReservations zoneId="zone-1" />);

        // Assert
        await screen.findByRole('list', { name: 'Reservas de hoy' });
        const [car, bicycle] = items();
        const call = within(car).getByRole('link', { name: 'Llamar a Laura G. al 300 123 4567' });
        expect(call).toHaveAttribute('href', 'tel:+573001234567');
        expect(call).toHaveTextContent('300 123 4567');
        expect(within(bicycle).queryByRole('link')).not.toBeInTheDocument();
        expect(bicycle).toHaveTextContent('Sin teléfono registrado');
    });

    test('a phone that is not of 10 digits (saved before #312) shows as it is, without a link to call it', async () => {
        // Arrange
        getTodaysReservations.mockResolvedValue(answer([reservation({ client: { name: 'Laura G.', phone: '(606) 123-4567' } })]));

        // Act
        render(<TodayReservations zoneId="zone-1" />);

        // Assert
        await screen.findByRole('list', { name: 'Reservas de hoy' });
        const [item] = items();
        expect(within(item).queryByRole('link')).not.toBeInTheDocument();
        expect(item).toHaveTextContent('Teléfono: (606) 123-4567');
        expect(item).not.toHaveTextContent('Sin teléfono registrado');
    });

    test('never shows a document or an email (AC-05)', async () => {
        // Arrange: even if the API sent them by mistake
        getTodaysReservations.mockResolvedValue(answer([
            reservation({ client: { name: 'Laura G.', phone: null, email: 'laura@correo.test', documentNumber: '1012345678' } }),
        ]));

        // Act
        render(<TodayReservations zoneId="zone-1" />);

        // Assert
        await screen.findByRole('list', { name: 'Reservas de hoy' });
        expect(screen.queryByText(/laura@correo\.test/)).not.toBeInTheDocument();
        expect(screen.queryByText(/1012345678/)).not.toBeInTheDocument();
    });

    test('the search is asked to the API when the person stops typing, and says what it found (AC-04)', async () => {
        // Arrange
        const user = userEvent.setup();
        render(<TodayReservations zoneId="zone-1" />);
        await screen.findByRole('list', { name: 'Reservas de hoy' });
        getTodaysReservations.mockResolvedValue(answer([RESERVATIONS[0]], 'GHT421'));

        // Act
        await user.type(screen.getByLabelText('Buscar por placa o serial'), 'ght 421');

        // Assert: one request for the whole search, not one per letter
        await waitFor(() => expect(getTodaysReservations).toHaveBeenCalledTimes(2));
        expect(getTodaysReservations).toHaveBeenLastCalledWith('zone-1', 'ght 421', { signal: expect.any(AbortSignal) });
        await waitFor(() => expect(items()).toHaveLength(1));
        expect(screen.getByText('1 resultado')).toBeInTheDocument();
        expect(screen.getByText('1 reserva encontrada.')).toBeInTheDocument();
    });

    test('a search that finds nothing says so, with what was looked for', async () => {
        // Arrange
        const user = userEvent.setup();
        render(<TodayReservations zoneId="zone-1" />);
        await screen.findByRole('list', { name: 'Reservas de hoy' });
        getTodaysReservations.mockResolvedValue(answer([], 'ZZZ999'));

        // Act
        await user.type(screen.getByLabelText('Buscar por placa o serial'), 'zzz999');

        // Assert
        expect(await screen.findByText('No encontramos esa placa o serial')).toBeInTheDocument();
        expect(screen.getByText('No hay reservas de hoy con esa placa o serial.')).toBeInTheDocument();
        expect(screen.getByText('zzz999')).toHaveClass('font-mono');
    });

    test('the search takes up to 30 characters, like the API', async () => {
        // Act
        render(<TodayReservations zoneId="zone-1" />);

        // Assert
        expect(screen.getByLabelText('Buscar por placa o serial')).toHaveAttribute('maxLength', '30');
        await screen.findByRole('list', { name: 'Reservas de hoy' });
    });

    test('the answer of an older search is cancelled, so it never replaces the new one', async () => {
        // Arrange: the first search answers only when the test says so
        const user = userEvent.setup();
        render(<TodayReservations zoneId="zone-1" />);
        await screen.findByRole('list', { name: 'Reservas de hoy' });
        let answerOld;
        getTodaysReservations.mockImplementationOnce(() => new Promise((resolve) => {
            answerOld = resolve;
        }));
        getTodaysReservations.mockResolvedValue(answer([RESERVATIONS[1]], 'WTU'));
        const search = screen.getByLabelText('Buscar por placa o serial');
        await user.type(search, 'ght');
        await waitFor(() => expect(getTodaysReservations).toHaveBeenCalledTimes(2));
        const oldSignal = getTodaysReservations.mock.calls[1][2].signal;

        // Act
        await user.clear(search);
        await user.type(search, 'wtu');
        await waitFor(() => expect(getTodaysReservations).toHaveBeenCalledTimes(3));
        await act(async () => answerOld(answer([RESERVATIONS[0]], 'GHT')));

        // Assert
        expect(oldSignal.aborted).toBe(true);
        await waitFor(() => expect(items()).toHaveLength(1));
        expect(items()[0]).toHaveTextContent('WTU123-X');
    });

    test('the button to clear the search shows all of them again and keeps the focus in the search', async () => {
        // Arrange
        const user = userEvent.setup();
        render(<TodayReservations zoneId="zone-1" />);
        await screen.findByRole('list', { name: 'Reservas de hoy' });
        getTodaysReservations.mockResolvedValue(answer([RESERVATIONS[0]], 'GHT'));
        await user.type(screen.getByLabelText('Buscar por placa o serial'), 'ght');
        await waitFor(() => expect(items()).toHaveLength(1));
        getTodaysReservations.mockResolvedValue(answer(RESERVATIONS));

        // Act
        await user.click(screen.getByRole('button', { name: 'Limpiar búsqueda' }));

        // Assert
        expect(screen.getByLabelText('Buscar por placa o serial')).toHaveValue('');
        expect(screen.getByLabelText('Buscar por placa o serial')).toHaveFocus();
        await waitFor(() => expect(items()).toHaveLength(3));
        expect(getTodaysReservations).toHaveBeenLastCalledWith('zone-1', '', { signal: expect.any(AbortSignal) });
    });

    test('without reservations it says what the list shows', async () => {
        // Arrange
        getTodaysReservations.mockResolvedValue(answer([]));

        // Act
        render(<TodayReservations zoneId="zone-1" />);

        // Assert
        expect(await screen.findByText('No hay reservas para el resto de hoy')).toBeInTheDocument();
        expect(screen.getByText('0 reservas')).toBeInTheDocument();
    });

    test('a failed reading says why and can be repeated', async () => {
        // Arrange
        getTodaysReservations.mockRejectedValueOnce(new Error('Network Error'));
        const user = userEvent.setup();
        render(<TodayReservations zoneId="zone-1" />);
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('No pudimos cargar las reservas de hoy.');

        // Act
        await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));

        // Assert
        await waitFor(() => expect(items()).toHaveLength(3));
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    test('a new refreshKey reads the list again', async () => {
        // Arrange
        const { rerender } = render(<TodayReservations zoneId="zone-1" refreshKey={0} />);
        await screen.findByRole('list', { name: 'Reservas de hoy' });
        getTodaysReservations.mockResolvedValue(answer([RESERVATIONS[0]]));

        // Act
        rerender(<TodayReservations zoneId="zone-1" refreshKey={1} />);

        // Assert: the list stays on screen while it is read
        expect(items()).toHaveLength(3);
        await waitFor(() => expect(items()).toHaveLength(1));
        expect(getTodaysReservations).toHaveBeenCalledTimes(2);
    });
});
