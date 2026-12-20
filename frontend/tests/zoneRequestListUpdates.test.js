import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminParkingRequests from '../src/pages/AdminParkingRequests';
import { approveZoneRequest, getZoneRequests, rejectZoneRequest } from '../src/services/adminService';
import { answer, request } from './helpers/zoneRequests';

jest.mock('../src/services/adminService', () => ({
    getZoneRequests: jest.fn(),
    approveZoneRequest: jest.fn(),
    rejectZoneRequest: jest.fn(),
}));

// #485 (review of #526): the list changes at once after an answer, without
// waiting for the page to be read again, and an old answer of the API never
// replaces the list of the filter on screen

const TWO = [request(), request({ id: 2, name: 'Parking Centro Victoria' })];

// A promise the test resolves when it wants
function deferred() {
    let resolve;
    const promise = new Promise((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

async function openDetail() {
    getZoneRequests.mockResolvedValueOnce(answer({ requests: TWO, pendingCount: 2 }));
    // The page read again after the answer never comes back during the test
    getZoneRequests.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: 'Ver detalle de Parqueadero La Pradera' }));
    return user;
}

beforeEach(() => {
    jest.clearAllMocks();
    approveZoneRequest.mockResolvedValue({ data: {} });
    rejectZoneRequest.mockResolvedValue({ data: {} });
});

describe('The list after an answer, before the API reads it again (#485)', () => {
    test('approving in "Pendientes": the card leaves and the count goes down at once', async () => {
        // Arrange
        const user = await openDetail();
        await user.click(screen.getByRole('button', { name: 'Aprobar' }));

        // Act
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert: the second reading of the page has not answered
        await screen.findByText(/^Aprobaste la solicitud/);
        expect(getZoneRequests).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole('heading', { level: 2, name: 'Parqueadero La Pradera' })).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 2, name: 'Parking Centro Victoria' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Pendientes (1)' })).toBeInTheDocument();
    });

    test('rejecting in "Pendientes": the same', async () => {
        // Arrange
        const user = await openDetail();
        await user.click(screen.getByRole('button', { name: 'Rechazar' }));
        const dialog = screen.getByRole('alertdialog');
        await user.click(within(dialog).getByRole('textbox', { name: 'Motivo del rechazo' }));
        await user.paste('La dirección no coincide con el mapa.');

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Rechazar solicitud' }));

        // Assert
        await screen.findByText(/^Rechazaste la solicitud/);
        expect(getZoneRequests).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole('heading', { level: 2, name: 'Parqueadero La Pradera' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Pendientes (1)' })).toBeInTheDocument();
    });
});

describe('An old answer of the API (#485)', () => {
    test('a quick change of filter: the answer of the filter before, arriving late, does not replace the list nor the count', async () => {
        // Arrange: "Pendientes" answers first; then "Aprobadas" and "Todas" are asked
        getZoneRequests.mockResolvedValueOnce(answer({ requests: TWO, pendingCount: 2 }));
        const approved = deferred();
        const all = deferred();
        getZoneRequests.mockReturnValueOnce(approved.promise).mockReturnValueOnce(all.promise);
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
        await screen.findByRole('button', { name: 'Pendientes (2)' });
        await user.click(screen.getByRole('button', { name: 'Aprobadas' }));
        await user.click(screen.getByRole('button', { name: 'Todas' }));

        // Act: they answer in the opposite order
        await act(async () => {
            all.resolve(answer({ requests: [request({ id: 9, name: 'Parqueadero El Lago', status: 'Approved', reviewedAt: '2026-12-07T15:02:00.000Z' })], pendingCount: 5 }));
        });
        await act(async () => {
            approved.resolve(answer({ requests: [request({ id: 8, name: 'Parqueadero San Fernando', status: 'Approved', reviewedAt: '2026-12-08T15:02:00.000Z' })], pendingCount: 9 }));
        });

        // Assert: the list and the count of "Todas", the filter on screen
        await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Parqueadero El Lago' })).toBeInTheDocument());
        expect(screen.queryByRole('heading', { level: 2, name: 'Parqueadero San Fernando' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Pendientes (5)' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Todas' })).toHaveAttribute('aria-pressed', 'true');
    });
});
