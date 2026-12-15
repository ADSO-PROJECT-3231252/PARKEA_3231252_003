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

// #485 (review of #526): the focus never ends in <body> when what had it is
// gone. It goes to the heading of the screen, which takes it (tabIndex -1).

const answered = { response: { status: 409, data: { code: 'ZONE_REQUEST_ALREADY_REVIEWED' } } };
const heading = () => screen.getByRole('heading', { level: 1, name: 'Solicitudes de parqueaderos' });

async function openDialog(button) {
    getZoneRequests.mockResolvedValue(answer());
    const user = userEvent.setup();
    render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: 'Ver detalle de Parqueadero La Pradera' }));
    await user.click(screen.getByRole('button', { name: button }));
    return { user, dialog: screen.getByRole('alertdialog') };
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('The focus when the request of a dialog is gone (#485)', () => {
    test('"Aprobar": another admin answered it, the list no longer has it, and Escape gives the focus to the heading', async () => {
        // Arrange
        approveZoneRequest.mockRejectedValue(answered);
        const { user, dialog } = await openDialog('Aprobar');
        getZoneRequests.mockResolvedValue(answer({ requests: [], pendingCount: 0 }));
        await user.click(within(dialog).getByRole('button', { name: 'Aprobar solicitud' }));
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument());

        // Act
        await user.keyboard('{Escape}');

        // Assert
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(heading()).toHaveFocus();
        expect(heading()).toHaveAttribute('tabindex', '-1');
    });

    test('"Rechazar": the same, closing with "Cancelar"', async () => {
        // Arrange
        rejectZoneRequest.mockRejectedValue(answered);
        const { user, dialog } = await openDialog('Rechazar');
        getZoneRequests.mockResolvedValue(answer({ requests: [], pendingCount: 0 }));
        await user.click(within(dialog).getByRole('textbox', { name: 'Motivo del rechazo' }));
        await user.paste('La dirección no coincide con el mapa.');
        await user.click(within(dialog).getByRole('button', { name: 'Rechazar solicitud' }));
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Rechazar' })).not.toBeInTheDocument());

        // Act
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(heading()).toHaveFocus();
    });

    // #526: the dialog closes before the list is read again
    function laterList() {
        let resolve;
        getZoneRequests.mockReturnValue(new Promise((done) => {
            resolve = done;
        }));
        return () => act(async () => resolve(answer({ requests: [], pendingCount: 0 })));
    }

    test('"Aprobar": closed before the list comes back, the focus goes to the heading and stays there', async () => {
        // Arrange
        approveZoneRequest.mockRejectedValue(answered);
        const { user, dialog } = await openDialog('Aprobar');
        const resolveList = laterList();
        await user.click(within(dialog).getByRole('button', { name: 'Aprobar solicitud' }));
        await within(dialog).findByRole('alert');

        // Act: Escape while the list is still being read, then the list arrives
        await user.keyboard('{Escape}');
        expect(screen.getByRole('button', { name: 'Aprobar' })).toBeInTheDocument();
        expect(heading()).toHaveFocus();
        await resolveList();

        // Assert
        expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
        expect(heading()).toHaveFocus();
    });

    test('"Rechazar": the same, closing with "Cancelar" before the list comes back', async () => {
        // Arrange
        rejectZoneRequest.mockRejectedValue(answered);
        const { user, dialog } = await openDialog('Rechazar');
        const resolveList = laterList();
        await user.click(within(dialog).getByRole('textbox', { name: 'Motivo del rechazo' }));
        await user.paste('La dirección no coincide con el mapa.');
        await user.click(within(dialog).getByRole('button', { name: 'Rechazar solicitud' }));
        await within(dialog).findByRole('alert');

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
        expect(heading()).toHaveFocus();
        await resolveList();

        // Assert
        expect(screen.queryByRole('button', { name: 'Rechazar' })).not.toBeInTheDocument();
        expect(heading()).toHaveFocus();
    });

    test('a dialog cancelled as usual gives the focus back to its button, as before', async () => {
        // Arrange
        const { user, dialog } = await openDialog('Aprobar');

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(screen.getByRole('button', { name: 'Aprobar' })).toHaveFocus();
    });

    test('after a request that is gone, the next dialog cancelled as usual gives the focus back to its button', async () => {
        // Arrange: "Rechazar" finds the first request answered, and the list that comes back still has the second one
        const second = request({ id: 2, name: 'Parqueadero El Lago' });
        getZoneRequests.mockResolvedValue(answer({ requests: [request(), second], pendingCount: 2 }));
        rejectZoneRequest.mockRejectedValue(answered);
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
        await user.click(await screen.findByRole('button', { name: 'Ver detalle de Parqueadero La Pradera' }));
        await user.click(screen.getByRole('button', { name: 'Rechazar' }));
        const dialog = screen.getByRole('alertdialog');
        getZoneRequests.mockResolvedValue(answer({ requests: [second], pendingCount: 1 }));
        await user.click(within(dialog).getByRole('textbox', { name: 'Motivo del rechazo' }));
        await user.paste('La dirección no coincide con el mapa.');
        await user.click(within(dialog).getByRole('button', { name: 'Rechazar solicitud' }));
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Ver detalle de Parqueadero La Pradera' })).not.toBeInTheDocument());
        await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
        expect(heading()).toHaveFocus();
        await user.click(screen.getByRole('button', { name: 'Ver detalle de Parqueadero El Lago' }));
        const approve = screen.getByRole('button', { name: 'Aprobar' });
        await user.click(approve);

        // Act
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));

        // Assert: the heading took the focus only once
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(approve).toHaveFocus();
    });
});

describe('The focus after "Reintentar" (#485)', () => {
    test('the list comes back empty: the heading takes the focus', async () => {
        // Arrange
        getZoneRequests.mockRejectedValueOnce({ response: { status: 500, data: { code: 'INTERNAL_ERROR' } } });
        getZoneRequests.mockResolvedValue(answer({ requests: [], pendingCount: 0 }));
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);

        // Act
        await user.click(await screen.findByRole('button', { name: 'Reintentar' }));

        // Assert
        await screen.findByText('No hay solicitudes pendientes.');
        expect(heading()).toHaveFocus();
    });

    test('the list comes back with requests: the range takes the focus', async () => {
        // Arrange
        getZoneRequests.mockRejectedValueOnce({ response: { status: 500, data: { code: 'INTERNAL_ERROR' } } });
        getZoneRequests.mockResolvedValue(answer());
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);

        // Act
        await user.click(await screen.findByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(await screen.findByText('Mostrando 1 a 1 de 1 solicitudes')).toHaveFocus();
    });
});

describe('The focus after a change of page or of filter (#526)', () => {
    test('a next page that cannot be read: the heading takes the focus', async () => {
        // Arrange: 21 pending, and page 2 fails
        getZoneRequests.mockResolvedValueOnce(answer({ total: 21, pendingCount: 21 }));
        getZoneRequests.mockRejectedValueOnce({ response: { status: 500, data: { code: 'INTERNAL_ERROR' } } });
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);

        // Act
        await user.click(await screen.findByRole('button', { name: 'Página siguiente' }));

        // Assert
        await screen.findByRole('alert');
        expect(heading()).toHaveFocus();
    });

    test('a change of filter forgets the focus a change of page asked for', async () => {
        // Arrange: page 2 is still being read when the filter changes
        getZoneRequests.mockResolvedValueOnce(answer({ total: 21, pendingCount: 21 }));
        getZoneRequests.mockReturnValueOnce(new Promise(() => {}));
        getZoneRequests.mockResolvedValue(answer());
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
        await user.click(await screen.findByRole('button', { name: 'Página siguiente' }));

        // Act
        await user.click(screen.getByRole('button', { name: 'Todas' }));

        // Assert: the button pressed keeps the focus, the range does not take it
        await screen.findByText('Mostrando 1 a 1 de 1 solicitudes');
        expect(screen.getByRole('button', { name: 'Todas' })).toHaveFocus();
    });

    test('a change of filter forgets the focus that "Reintentar" asked for', async () => {
        // Arrange: the first list fails, and the second one is still being read when the filter changes
        getZoneRequests.mockRejectedValueOnce({ response: { status: 500, data: { code: 'INTERNAL_ERROR' } } });
        getZoneRequests.mockReturnValueOnce(new Promise(() => {}));
        getZoneRequests.mockResolvedValue(answer());
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
        await user.click(await screen.findByRole('button', { name: 'Reintentar' }));

        // Act
        await user.click(screen.getByRole('button', { name: 'Todas' }));

        // Assert: the button pressed keeps the focus, the range does not take it
        await screen.findByText('Mostrando 1 a 1 de 1 solicitudes');
        expect(screen.getByRole('button', { name: 'Todas' })).toHaveFocus();
    });
});
