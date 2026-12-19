import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MyParkingAdmins from '../src/components/MyParkingAdmins';
import { getZoneAdminsForPanel, inviteFromPanel } from '../src/services/zoneInvitationService';

jest.mock('../src/services/zoneInvitationService', () => ({
    getZoneAdminsForPanel: jest.fn(),
    inviteFromPanel: jest.fn(),
}));

// HU-38 (#494): "Administradores" of a zone in "Mi parqueadero". The list
// comes as GET /my-parking/zones/:id/admins sends it: short names, no emails.
const LIST = {
    admins: [
        { id: 'u1', name: 'Laura M.', you: true, since: '2026-12-12T15:00:00.000Z' },
        { id: 'u2', name: 'Carlos R.', you: false, since: '2026-12-15T15:00:00.000Z' },
    ],
    awaitingApproval: [{ id: 'inv-1', name: 'Andrés P.', acceptedAt: '2026-12-18T15:00:00.000Z' }],
};
const SENT = 'Si ese correo es de una cuenta que puede administrar esta zona, le enviamos la invitación. Tiene 7 días para aceptarla.';
const apiError = (code) => Object.assign(new Error(code), { response: { data: { code } } });

function renderSection() {
    const events = userEvent.setup({ delay: null });
    render(<MyParkingAdmins zoneId="z1" />);
    return events;
}

const field = () => screen.getByLabelText(/^Correo de la persona/);

beforeEach(() => {
    jest.resetAllMocks();
    getZoneAdminsForPanel.mockResolvedValue({ data: LIST });
});

describe('The list', () => {
    test('the administrators, "(tú)" for the account of the session, and the ones waiting for approval, never an email', async () => {
        // Act
        renderSection();

        // Assert
        const admins = await screen.findByRole('list', { name: 'Administradores de la zona' });
        expect(within(admins).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
            'Laura M. (tú)Desde el 12 de diciembre de 2026',
            'Carlos R.Desde el 15 de diciembre de 2026',
        ]);
        expect(screen.getByRole('heading', { name: 'Esperando aprobación', level: 3 })).toBeInTheDocument();
        const waiting = screen.getByRole('list', { name: 'Invitaciones esperando aprobación' });
        expect(waiting).toHaveTextContent('Andrés P.Aceptó la invitación el 18 de diciembre de 2026. El administrador de PARKEA la revisará.');
        expect(getZoneAdminsForPanel).toHaveBeenCalledWith('z1');
        expect(screen.getByText('Solo el administrador de PARKEA puede quitar a un administrador de esta zona.')).toBeInTheDocument();
    });

    test('without invitations waiting, that part is not there', async () => {
        // Arrange
        getZoneAdminsForPanel.mockResolvedValue({ data: { ...LIST, awaitingApproval: [] } });

        // Act
        renderSection();

        // Assert
        await screen.findByRole('list', { name: 'Administradores de la zona' });
        expect(screen.queryByRole('heading', { name: 'Esperando aprobación' })).not.toBeInTheDocument();
    });

    test('a list that could not load says so, and "Reintentar" reads it again', async () => {
        // Arrange
        getZoneAdminsForPanel.mockRejectedValueOnce(new Error('Network Error'));
        const events = renderSection();

        // Act
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('No pudimos cargar los administradores. El servidor no respondió. Intenta de nuevo en unos segundos.');
        await events.click(within(alert).getByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(await screen.findByRole('list', { name: 'Administradores de la zona' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Administradores' })).toHaveFocus();
    });
});

describe('Inviting', () => {
    test('a valid email is sent without spaces, the field empties and the same sentence as always gets the focus', async () => {
        // Arrange
        inviteFromPanel.mockResolvedValue({ data: { message: 'x' } });
        const events = renderSection();
        await screen.findByRole('list', { name: 'Administradores de la zona' });

        // Act
        await events.type(field(), '  andres@correo.co ');
        await events.click(screen.getByRole('button', { name: 'Invitar' }));

        // Assert
        const notice = await screen.findByRole('status');
        expect(notice).toHaveTextContent(SENT);
        await waitFor(() => expect(notice).toHaveFocus());
        expect(inviteFromPanel).toHaveBeenCalledWith('z1', 'andres@correo.co');
        expect(field()).toHaveValue('');
    });

    test.each([
        ['an empty field', '   ', 'Escribe el correo de la persona.'],
        ['not an email', 'andres@correo', 'Escribe un correo válido.'],
        ['more than 100 characters', `a@${'b'.repeat(50)}.${'c'.repeat(50)}.co`, 'El correo puede tener máximo 100 caracteres.'],
    ])('%s says why under the field and sends nothing', async (_, text, message) => {
        // Arrange
        const events = renderSection();
        await screen.findByRole('list', { name: 'Administradores de la zona' });

        // Act
        await events.type(field(), text);
        await events.click(screen.getByRole('button', { name: 'Invitar' }));

        // Assert
        expect(screen.getByText(message)).toBeInTheDocument();
        expect(field()).toHaveAttribute('aria-invalid', 'true');
        expect(field()).toHaveFocus();
        expect(inviteFromPanel).not.toHaveBeenCalled();
    });

    test('inviting oneself is a field error', async () => {
        // Arrange
        inviteFromPanel.mockRejectedValue(apiError('ZONE_INVITATION_SELF'));
        const events = renderSection();
        await screen.findByRole('list', { name: 'Administradores de la zona' });

        // Act
        await events.type(field(), 'laura@correo.co');
        await events.click(screen.getByRole('button', { name: 'Invitar' }));

        // Assert
        expect(await screen.findByText('No puedes invitarte a ti mismo.')).toHaveAttribute('id', 'zone-invite-error');
        expect(field()).toHaveAttribute('aria-invalid', 'true');
        expect(field()).toHaveValue('laura@correo.co');
        expect(field()).toHaveFocus();
    });

    test('an email the API refuses (400 VALIDATION_ERROR) is said under the field', async () => {
        // Arrange
        inviteFromPanel.mockRejectedValue(apiError('VALIDATION_ERROR'));
        const events = renderSection();
        await screen.findByRole('list', { name: 'Administradores de la zona' });

        // Act
        await events.type(field(), 'andrés@correo.co');
        await events.click(screen.getByRole('button', { name: 'Invitar' }));

        // Assert
        expect(await screen.findByText('Escribe un correo válido.')).toHaveAttribute('id', 'zone-invite-error');
        expect(field()).toHaveAttribute('aria-invalid', 'true');
        expect(field()).toHaveValue('andrés@correo.co');
        expect(field()).toHaveFocus();
    });

    test('too many invitations says so, and keeps the email', async () => {
        // Arrange
        inviteFromPanel.mockRejectedValue(apiError('TOO_MANY_REQUESTS'));
        const events = renderSection();
        await screen.findByRole('list', { name: 'Administradores de la zona' });

        // Act
        await events.type(field(), 'andres@correo.co');
        await events.click(screen.getByRole('button', { name: 'Invitar' }));

        // Assert
        const alert = await screen.findByText('Hiciste demasiados intentos. Espera unos minutos e intenta de nuevo');
        await waitFor(() => expect(alert).toHaveFocus());
        expect(field()).toHaveValue('andres@correo.co');
    });

    test('a second click while sending sends once', async () => {
        // Arrange
        let finish;
        inviteFromPanel.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
        const events = renderSection();
        await screen.findByRole('list', { name: 'Administradores de la zona' });

        // Act
        await events.type(field(), 'andres@correo.co');
        await events.click(screen.getByRole('button', { name: 'Invitar' }));
        await events.click(screen.getByRole('button', { name: 'Invitando…' }));
        finish({ data: {} });

        // Assert
        expect(await screen.findByRole('status')).toHaveTextContent(SENT);
        expect(inviteFromPanel).toHaveBeenCalledTimes(1);
    });
});
