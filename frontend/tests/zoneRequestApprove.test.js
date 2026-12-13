import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminParkingRequests from '../src/pages/AdminParkingRequests';
import { approveZoneRequest, getZoneRequests } from '../src/services/adminService';
import { answer, request } from './helpers/zoneRequests';

// The screen does not call the real API
jest.mock('../src/services/adminService', () => ({
    getZoneRequests: jest.fn(),
    approveZoneRequest: jest.fn(),
    rejectZoneRequest: jest.fn(),
}));

// #485 (HU-33 AC-06): "Aprobar" asks for a confirmation, creates the zone and
// updates the list without reloading the page

const MESSAGE = 'Vas a aprobar la solicitud de Carlos Mejía. Se creará la zona Parqueadero La Pradera con sus tipos de vehículo, cupos, tarifas, horario y teléfono, y aparecerá en la lista pública. Carlos Mejía la administrará como administrador de zona y le llegará un correo con el enlace al login de administradores.';
const SUCCESS = 'Aprobaste la solicitud de Carlos Mejía. La zona Parqueadero La Pradera ya está creada y aparece en la lista pública.';

const refused = (code, status = 409) => ({ response: { status, data: { code } } });

// The screen with its requests, the detail of the first one open and its
// approval dialog open
async function openApproval({ requests = [request()], pendingCount = 1, total } = {}) {
    getZoneRequests.mockResolvedValue(answer({ requests, pendingCount, total }));
    const user = userEvent.setup();
    render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: `Ver detalle de ${requests[0].name}` }));
    await user.click(screen.getByRole('button', { name: 'Aprobar' }));
    return { user, dialog: screen.getByRole('alertdialog') };
}

beforeEach(() => {
    jest.clearAllMocks();
    approveZoneRequest.mockResolvedValue({ data: { request: { id: 1, status: 'Approved', zoneId: 7 } } });
});

describe('"Aprobar" (#485)', () => {
    test('only a Pending request offers it', async () => {
        // Arrange
        getZoneRequests.mockResolvedValue(answer({
            requests: [
                request({ id: 2, name: 'Parqueadero El Lago', status: 'Approved', reviewedAt: '2026-12-07T15:02:00.000Z' }),
                request({ id: 3, name: 'Parqueadero San Fernando', status: 'Rejected', reviewedAt: '2026-12-08T23:10:00.000Z', rejectionReason: 'La dirección no coincide con el mapa.' }),
            ],
        }));
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);

        // Act
        await user.click(await screen.findByRole('button', { name: 'Ver detalle de Parqueadero El Lago' }));
        await user.click(screen.getByRole('button', { name: 'Ver detalle de Parqueadero San Fernando' }));

        // Assert
        expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
    });

    test('it asks for a confirmation that says what will happen', async () => {
        // Act
        const { dialog } = await openApproval();

        // Assert
        expect(within(dialog).getByRole('heading', { name: 'Aprobar solicitud' })).toBeInTheDocument();
        expect(dialog).toHaveTextContent(MESSAGE);
        expect(within(dialog).getByRole('button', { name: 'Aprobar solicitud' })).toBeEnabled();
        expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
        expect(approveZoneRequest).not.toHaveBeenCalled();
    });

    test('without a phone of the parking lot it does not promise one', async () => {
        // Act
        const { dialog } = await openApproval({ requests: [request({ contactPhone: null })] });

        // Assert
        expect(dialog).toHaveTextContent('con sus tipos de vehículo, cupos, tarifas y horario, y aparecerá en la lista pública.');
        expect(dialog).not.toHaveTextContent(/teléfono/);
    });

    test('"Cancelar" approves nothing', async () => {
        // Arrange
        const { user, dialog } = await openApproval();

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(approveZoneRequest).not.toHaveBeenCalled();
        expect(screen.getByRole('heading', { level: 2, name: 'Parqueadero La Pradera' })).toBeInTheDocument();
    });

    test('in "Pendientes" the card leaves the list, the count goes down, the page is read again and the focus goes to the message', async () => {
        // Arrange
        const { user, dialog } = await openApproval({
            requests: [request(), request({ id: 2, name: 'Parking Centro Victoria' })],
            pendingCount: 2,
        });
        getZoneRequests.mockResolvedValue(answer({ requests: [request({ id: 2, name: 'Parking Centro Victoria' })], pendingCount: 1 }));

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert
        expect(approveZoneRequest).toHaveBeenCalledWith(1);
        const message = await screen.findByText(SUCCESS);
        await waitFor(() => expect(message).toHaveFocus());
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(screen.queryByRole('heading', { level: 2, name: 'Parqueadero La Pradera' })).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 2, name: 'Parking Centro Victoria' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Pendientes (1)' })).toBeInTheDocument();
        await waitFor(() => expect(getZoneRequests).toHaveBeenCalledTimes(2));
        expect(getZoneRequests).toHaveBeenLastCalledWith({ status: 'Pending', page: 1, limit: 20 });
    });

    test('in "Todas" the card stays and its badge says "Aprobada"', async () => {
        // Arrange
        getZoneRequests.mockResolvedValue(answer());
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
        await screen.findByRole('button', { name: 'Pendientes (1)' });
        await user.click(screen.getByRole('button', { name: 'Todas' }));
        await user.click(await screen.findByRole('button', { name: 'Ver detalle de Parqueadero La Pradera' }));
        await user.click(screen.getByRole('button', { name: 'Aprobar' }));
        getZoneRequests.mockResolvedValue(answer({ requests: [request({ status: 'Approved', reviewedAt: '2026-12-12T23:00:00.000Z' })], pendingCount: 0 }));

        // Act
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert
        await screen.findByText(SUCCESS);
        const card = screen.getByRole('heading', { level: 2, name: 'Parqueadero La Pradera' }).closest('li');
        expect(within(card).getByText('Aprobada')).toBeInTheDocument();
        expect(within(card).queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Pendientes (0)' })).toBeInTheDocument();
    });

    test('the last request of the last page answered: the list goes to the page before', async () => {
        // Arrange: 21 pending, the 21st alone on page 2
        getZoneRequests.mockResolvedValue(answer({ requests: [request()], total: 21, pendingCount: 21 }));
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
        await user.click(await screen.findByRole('button', { name: 'Página 2' }));
        await user.click(await screen.findByRole('button', { name: 'Ver detalle de Parqueadero La Pradera' }));
        await user.click(screen.getByRole('button', { name: 'Aprobar' }));
        getZoneRequests.mockResolvedValue(answer({ requests: [], total: 20, pendingCount: 20 }));

        // Act
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert
        await waitFor(() => expect(getZoneRequests).toHaveBeenLastCalledWith({ status: 'Pending', page: 1, limit: 20 }));
    });
});

describe('The errors of the API in the dialog of "Aprobar" (#485)', () => {
    test('a name already taken: its own text, and "Aprobar solicitud" is turned off so only "Cancelar" is left', async () => {
        // Arrange
        approveZoneRequest.mockRejectedValue(refused('ZONE_NAME_TAKEN'));
        const { user, dialog } = await openApproval();

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert
        expect(await within(dialog).findByRole('alert')).toHaveTextContent(
            'Ya existe una zona con este nombre. Rechaza la solicitud y pide en el motivo que envíe una nueva con otro nombre.',
        );
        expect(within(dialog).getByRole('button', { name: 'Aprobar solicitud' })).toBeDisabled();
        expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeEnabled();
        await user.click(within(dialog).getByRole('button', { name: 'Aprobar solicitud' }));
        expect(approveZoneRequest).toHaveBeenCalledTimes(1);
        expect(screen.queryByText(/Aprobaste/)).not.toBeInTheDocument();
    });

    test('a request another admin answered: its text, the button off and the list read again', async () => {
        // Arrange
        approveZoneRequest.mockRejectedValue(refused('ZONE_REQUEST_ALREADY_REVIEWED'));
        const { user, dialog } = await openApproval();

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert
        expect(await within(dialog).findByRole('alert')).toHaveTextContent('Otro administrador ya respondió esta solicitud. Actualiza la lista para ver cómo quedó.');
        expect(within(dialog).getByRole('button', { name: 'Aprobar solicitud' })).toBeDisabled();
        await waitFor(() => expect(getZoneRequests).toHaveBeenCalledTimes(2));
    });

    test('a deactivated account: its text, and it can be tried again once the account is active', async () => {
        // Arrange
        approveZoneRequest.mockRejectedValueOnce(refused('ZONE_REQUEST_ACCOUNT_DEACTIVATED'));
        const { user, dialog } = await openApproval();

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert
        expect(await within(dialog).findByRole('alert')).toHaveTextContent(
            'La cuenta que envió esta solicitud está desactivada. Actívala en "Gestión de usuarios" para aprobarla, o recházala.',
        );
        expect(within(dialog).getByRole('button', { name: 'Aprobar solicitud' })).toBeEnabled();
        expect(getZoneRequests).toHaveBeenCalledTimes(1);
    });

    test('a dialog opened again starts without the error of before', async () => {
        // Arrange
        approveZoneRequest.mockRejectedValueOnce(refused('ZONE_NAME_TAKEN'));
        const { user, dialog } = await openApproval();
        await user.click(within(dialog).getByRole('button', { name: 'Aprobar solicitud' }));
        await within(dialog).findByRole('alert');
        await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

        // Act
        await user.click(screen.getByRole('button', { name: 'Aprobar' }));

        // Assert
        const again = screen.getByRole('alertdialog');
        expect(within(again).queryByRole('alert')).not.toBeInTheDocument();
        expect(within(again).getByRole('button', { name: 'Aprobar solicitud' })).toBeEnabled();
    });
});
