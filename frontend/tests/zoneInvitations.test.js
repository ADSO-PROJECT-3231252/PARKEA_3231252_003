import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ZoneInvitations from '../src/pages/ZoneInvitations';
import { AuthProvider } from '../src/context/AuthContext';
import { getMyInvitations, acceptInvitation, rejectInvitation } from '../src/services/zoneInvitationService';

jest.mock('../src/services/zoneInvitationService', () => ({
    getMyInvitations: jest.fn(),
    acceptInvitation: jest.fn(),
    rejectInvitation: jest.fn(),
}));

// HU-38 (#494): "Mis invitaciones" (/zone-invitations, user session). The
// invitations come as GET /zone-invitations sends them.
const USER = { id: 'user-1', fullName: 'Andrés Pérez', email: 'andres@test.co', role: 'user', session: 'user' };

const FROM_ZONE_ADMIN = {
    id: 'inv-1',
    status: 'Pending',
    requiresApproval: true,
    zone: { id: 'z1', name: 'Plaza Central', address: 'Calle 10 # 4-21, Centro' },
    inviterName: 'Laura M.',
    createdAt: '2026-12-19T01:40:00.000Z',
    expiresAt: '2026-12-26T01:40:00.000Z',
    respondedAt: null,
};
const FROM_ADMIN = {
    ...FROM_ZONE_ADMIN, id: 'inv-2', requiresApproval: false, inviterName: null, zone: { id: 'z2', name: 'El Prado', address: 'Cra. 5 # 1-2' },
};
const WAITING = {
    ...FROM_ZONE_ADMIN, id: 'inv-3', status: 'Accepted', zone: { id: 'z3', name: 'Olaya', address: 'Cra. 8 # 3-4' }, inviterName: 'Carlos R.', respondedAt: '2026-12-18T15:00:00.000Z',
};

function renderPage(user = USER) {
    localStorage.clear();
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ ...user, termsAccepted: true }));
    const events = userEvent.setup({ delay: null });
    render(<MemoryRouter><AuthProvider><ZoneInvitations /></AuthProvider></MemoryRouter>);
    return events;
}

const card = (zoneName) => screen.getByRole('heading', { name: zoneName, level: 2 }).closest('li');
const apiError = (code) => Object.assign(new Error(code), { response: { data: { code } } });

beforeEach(() => {
    jest.resetAllMocks();
    getMyInvitations.mockResolvedValue({ data: { invitations: [FROM_ZONE_ADMIN, FROM_ADMIN, WAITING] } });
});

describe('The list', () => {
    test('a Pending invitation of a zone administrator says who, until when, and that the super admin reviews it', async () => {
        // Act
        renderPage();

        // Assert
        const item = within(await screen.findByRole('list', { name: 'Invitaciones' })).getAllByRole('listitem');
        expect(item).toHaveLength(3);
        const pending = card('Plaza Central');
        expect(within(pending).getByText('Pendiente')).toBeInTheDocument();
        expect(within(pending).getByText('Calle 10 # 4-21, Centro')).toBeInTheDocument();
        expect(within(pending).getByText('Te invitó: Laura M. · Vence el 25 de diciembre de 2026, 8:40 p. m.')).toBeInTheDocument();
        expect(within(pending).getByText('Si aceptas, el administrador de PARKEA revisará la invitación antes de que puedas administrar esta zona.')).toBeInTheDocument();
        expect(within(pending).getByRole('button', { name: 'Aceptar la invitación a Plaza Central' })).toBeInTheDocument();
        expect(within(pending).getByRole('button', { name: 'Rechazar la invitación a Plaza Central' })).toBeInTheDocument();
    });

    test('one of the super admin says so, and that accepting is enough', async () => {
        // Act
        renderPage();

        // Assert
        const item = await screen.findByRole('heading', { name: 'El Prado' });
        const li = item.closest('li');
        expect(within(li).getByText(/^Te invitó: el administrador de PARKEA · Vence el/)).toBeInTheDocument();
        expect(within(li).getByText('Si aceptas, administrarás esta zona desde el login de administradores.')).toBeInTheDocument();
    });

    test('an accepted one waits for approval, with no buttons', async () => {
        // Act
        renderPage();

        // Assert
        await screen.findByRole('heading', { name: 'Olaya' });
        const li = card('Olaya');
        expect(within(li).getByText('Esperando aprobación')).toBeInTheDocument();
        expect(within(li).getByText('Te invitó: Carlos R. · Aceptaste el 18 de diciembre de 2026.')).toBeInTheDocument();
        expect(within(li).getByText('El administrador de PARKEA la revisará. No vence mientras espera.')).toBeInTheDocument();
        expect(within(li).queryByRole('button')).not.toBeInTheDocument();
    });

    test('a zone administrator whose account was deleted is "un administrador de la zona"', async () => {
        // Arrange
        getMyInvitations.mockResolvedValue({ data: { invitations: [{ ...FROM_ZONE_ADMIN, inviterName: null }] } });

        // Act
        renderPage();

        // Assert
        expect(await screen.findByText(/^Te invitó: un administrador de la zona · Vence el/)).toBeInTheDocument();
    });

    test('without invitations it says how one arrives', async () => {
        // Arrange
        getMyInvitations.mockResolvedValue({ data: { invitations: [] } });

        // Act
        renderPage();

        // Assert
        expect(await screen.findByRole('heading', { name: 'No tienes invitaciones' })).toBeInTheDocument();
        expect(screen.getByText('Cuando alguien te invite a administrar un parqueadero, la verás aquí y te llegará un correo.')).toBeInTheDocument();
    });

    test('a list that could not load says so, and "Reintentar" reads it again', async () => {
        // Arrange
        getMyInvitations.mockRejectedValueOnce(apiError('INTERNAL_ERROR'));
        const events = renderPage();

        // Act
        const alert = await screen.findByRole('alert');
        await events.click(within(alert).getByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(alert).toHaveTextContent('No pudimos cargar tus invitaciones. Intenta de nuevo.');
        expect(await screen.findByRole('heading', { name: 'Plaza Central' })).toBeInTheDocument();
        expect(getMyInvitations).toHaveBeenCalledTimes(2);
    });
});

describe('Answering', () => {
    test('accepting one of a zone administrator: the dialog says it waits for review, and then the notice says the same', async () => {
        // Arrange
        acceptInvitation.mockResolvedValue({ data: { invitation: { id: 'inv-1', status: 'Accepted' } } });
        const events = renderPage();
        await screen.findByRole('heading', { name: 'Plaza Central' });

        // Act
        await events.click(screen.getByRole('button', { name: 'Aceptar la invitación a Plaza Central' }));
        const dialog = screen.getByRole('alertdialog');
        expect(within(dialog).getByText('¿Aceptar la invitación?')).toBeInTheDocument();
        expect(within(dialog).getByText('Vas a aceptar la invitación para administrar Plaza Central. El administrador de PARKEA la revisará antes de que puedas administrar esta zona.')).toBeInTheDocument();
        await events.click(within(dialog).getByRole('button', { name: 'Aceptar invitación' }));

        // Assert
        const notice = await screen.findByRole('status');
        expect(notice).toHaveTextContent('Aceptaste la invitación a Plaza Central. Cuando el administrador de PARKEA la apruebe, la verás en "Mi parqueadero" desde el login de administradores.');
        await waitFor(() => expect(notice).toHaveFocus());
        expect(acceptInvitation).toHaveBeenCalledWith('inv-1');
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(getMyInvitations).toHaveBeenCalledTimes(2);
        expect(JSON.parse(localStorage.getItem('user')).role).toBe('user');
    });

    test('accepting one of the super admin makes the account a zone administrator at once, in the same user session', async () => {
        // Arrange
        acceptInvitation.mockResolvedValue({ data: { invitation: { id: 'inv-2', status: 'Approved' } } });
        const events = renderPage();
        await screen.findByRole('heading', { name: 'El Prado' });

        // Act
        await events.click(screen.getByRole('button', { name: 'Aceptar la invitación a El Prado' }));
        expect(within(screen.getByRole('alertdialog')).getByText('Vas a aceptar la invitación para administrar El Prado. Administrarás esta zona desde el login de administradores.')).toBeInTheDocument();
        await events.click(screen.getByRole('button', { name: 'Aceptar invitación' }));

        // Assert
        expect(await screen.findByRole('status')).toHaveTextContent('Aceptaste la invitación. Ya administras El Prado: entra por el login de administradores para verla en "Mi parqueadero".');
        const saved = JSON.parse(localStorage.getItem('user'));
        expect([saved.role, saved.session]).toEqual(['zone_admin', 'user']);
    });

    test('rejecting asks in a red dialog, and then says it', async () => {
        // Arrange
        rejectInvitation.mockResolvedValue({ data: { invitation: { id: 'inv-1', status: 'Rejected' } } });
        const events = renderPage();
        await screen.findByRole('heading', { name: 'Plaza Central' });

        // Act
        await events.click(screen.getByRole('button', { name: 'Rechazar la invitación a Plaza Central' }));
        const dialog = screen.getByRole('alertdialog');
        expect(within(dialog).getByText('Vas a rechazar la invitación para administrar Plaza Central. Si cambias de opinión, pídele a quien te invitó que te invite de nuevo.')).toBeInTheDocument();
        await events.click(within(dialog).getByRole('button', { name: 'Rechazar invitación' }));

        // Assert
        expect(await screen.findByRole('status')).toHaveTextContent('Rechazaste la invitación a Plaza Central.');
        expect(rejectInvitation).toHaveBeenCalledWith('inv-1');
        expect(acceptInvitation).not.toHaveBeenCalled();
    });

    test('"Cancelar" closes the dialog and answers nothing', async () => {
        // Arrange
        const events = renderPage();
        await screen.findByRole('heading', { name: 'Plaza Central' });

        // Act
        await events.click(screen.getByRole('button', { name: 'Aceptar la invitación a Plaza Central' }));
        await events.click(screen.getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(acceptInvitation).not.toHaveBeenCalled();
    });

    test.each([
        ['ZONE_INVITATION_EXPIRED', 'Esta invitación ya venció. Pídele a quien te invitó que te invite de nuevo.'],
        ['ZONE_INVITATION_ALREADY_ANSWERED', 'Esta invitación ya fue respondida.'],
        ['ZONE_INVITATION_NOT_FOUND', 'Esta invitación ya no está disponible.'],
    ])('%s: the dialog says it, cannot try again, and the list is read again', async (code, message) => {
        // Arrange
        acceptInvitation.mockRejectedValue(apiError(code));
        const events = renderPage();
        await screen.findByRole('heading', { name: 'Plaza Central' });

        // Act
        await events.click(screen.getByRole('button', { name: 'Aceptar la invitación a Plaza Central' }));
        await events.click(screen.getByRole('button', { name: 'Aceptar invitación' }));

        // Assert
        const dialog = screen.getByRole('alertdialog');
        expect(await within(dialog).findByText(message)).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Cerrar' })).toBeInTheDocument();
        await waitFor(() => expect(getMyInvitations).toHaveBeenCalledTimes(2));
        await events.click(within(dialog).getByRole('button', { name: 'Aceptar invitación' }));
        expect(acceptInvitation).toHaveBeenCalledTimes(1);
    });

    test('an error that can pass (no answer) keeps the dialog to try again', async () => {
        // Arrange
        acceptInvitation.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValueOnce({ data: { invitation: { id: 'inv-1', status: 'Accepted' } } });
        const events = renderPage();
        await screen.findByRole('heading', { name: 'Plaza Central' });

        // Act
        await events.click(screen.getByRole('button', { name: 'Aceptar la invitación a Plaza Central' }));
        await events.click(screen.getByRole('button', { name: 'Aceptar invitación' }));
        expect(await within(screen.getByRole('alertdialog')).findByText('El servidor no respondió. Intenta de nuevo en unos segundos')).toBeInTheDocument();
        await events.click(screen.getByRole('button', { name: 'Aceptar invitación' }));

        // Assert
        expect(await screen.findByRole('status')).toHaveTextContent(/^Aceptaste la invitación a Plaza Central/);
        expect(acceptInvitation).toHaveBeenCalledTimes(2);
    });
});
