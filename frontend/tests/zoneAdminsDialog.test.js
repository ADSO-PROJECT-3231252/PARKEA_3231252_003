import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ZoneAdminsDialog from '../src/components/ZoneAdminsDialog';
import { getZoneAdmins, inviteToZone, removeZoneAdmin } from '../src/services/zoneInvitationService';

jest.mock('../src/services/zoneInvitationService', () => ({
    getZoneAdmins: jest.fn(),
    inviteToZone: jest.fn(),
    removeZoneAdmin: jest.fn(),
}));

// HU-38 (#494): "Administradores" of a zone for the super admin, opened from
// "Zonas". The list comes as GET /admin/zones/:id/admins sends it.
const ZONE = { id: 'z1', name: 'Plaza Central' };
const LIST = {
    zone: ZONE,
    admins: [
        { id: 'u1', fullName: 'Laura Martínez', email: 'laura@correo.co', since: '2026-12-12T15:00:00.000Z' },
        { id: 'u2', fullName: 'Carlos Rodríguez', email: 'carlos@correo.co', since: '2026-12-15T15:00:00.000Z' },
    ],
    invitations: [
        {
            id: 'inv-1', status: 'Accepted', requiresApproval: true,
            invitedUser: { id: 'u3', fullName: 'Andrés Pérez', email: 'andres@correo.co' },
            inviter: { id: 'u1', fullName: 'Laura Martínez' },
            createdAt: '2026-12-17T15:00:00.000Z', expiresAt: '2026-12-24T15:00:00.000Z', respondedAt: '2026-12-18T15:00:00.000Z',
        },
        {
            id: 'inv-2', status: 'Pending', requiresApproval: false,
            invitedUser: { id: 'u4', fullName: 'Sofía Gómez', email: 'sofia@correo.co' },
            inviter: { id: 'a1', fullName: 'Admin PARKEA' },
            createdAt: '2026-12-19T01:40:00.000Z', expiresAt: '2026-12-26T01:40:00.000Z', respondedAt: null,
        },
    ],
};
const apiError = (code) => Object.assign(new Error(code), { response: { data: { code } } });

function renderDialog({ zone = ZONE, onClose = jest.fn() } = {}) {
    const events = userEvent.setup({ delay: null });
    render(<><button type="button">Administradores de Plaza Central</button><ZoneAdminsDialog zone={zone} onClose={onClose} /></>);
    return { events, onClose };
}

beforeEach(() => {
    jest.resetAllMocks();
    getZoneAdmins.mockResolvedValue({ data: LIST });
});

test('closed, it renders nothing and reads nothing', () => {
    // Act
    renderDialog({ zone: null });

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(getZoneAdmins).not.toHaveBeenCalled();
});

test('shows the administrators with full name and email, and the open invitations', async () => {
    // Act
    renderDialog();

    // Assert
    const dialog = screen.getByRole('dialog', { name: 'Administradores de Plaza Central' });
    expect(screen.getByRole('heading', { name: 'Administradores de Plaza Central' })).toHaveFocus();
    const admins = await within(dialog).findByRole('list', { name: 'Administradores de la zona' });
    expect(within(admins).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
        'Laura Martínezlaura@correo.co · Desde el 12 de diciembre de 2026Quitar',
        'Carlos Rodríguezcarlos@correo.co · Desde el 15 de diciembre de 2026Quitar',
    ]);
    const invitations = within(dialog).getByRole('list', { name: 'Invitaciones de la zona' });
    expect(within(invitations).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
        'Andrés Pérezandres@correo.co · Invitación de Laura MartínezAceptada, por aprobar en "Solicitudes"',
        'Sofía Gómezsofia@correo.co · Invitación de Admin PARKEAPendiente · vence el 25 de diciembre de 2026, 8:40 p. m.',
    ]);
    expect(getZoneAdmins).toHaveBeenCalledWith('z1');
});

test('a zone without administrators says it belongs to PARKEA', async () => {
    // Arrange
    getZoneAdmins.mockResolvedValue({ data: { zone: ZONE, admins: [], invitations: [] } });

    // Act
    renderDialog();

    // Assert
    expect(await screen.findByText('Esta zona no tiene administradores: la maneja PARKEA.')).toBeInTheDocument();
});

test('removing asks first in the dialog, then removes and reads the list again', async () => {
    // Arrange
    removeZoneAdmin.mockResolvedValue({ data: { message: 'x' } });
    const { events } = renderDialog();
    await screen.findByRole('list', { name: 'Administradores de la zona' });

    // Act
    await events.click(screen.getByRole('button', { name: 'Quitar a Carlos Rodríguez' }));
    const confirm = screen.getByRole('region', { name: 'Quitar administrador' });
    // The button that had the focus is gone: the question gets it
    expect(screen.getByRole('heading', { name: 'Quitar administrador' })).toHaveFocus();
    expect(confirm).toHaveTextContent('Vas a quitar a Carlos Rodríguez como administrador de Plaza Central. Si no le quedan zonas, sigue siendo administrador de zona y verá su panel vacío. Sus vehículos y reservas no cambian.');
    expect(removeZoneAdmin).not.toHaveBeenCalled();
    await events.click(within(confirm).getByRole('button', { name: 'Quitar administrador' }));

    // Assert
    const notice = await screen.findByRole('status');
    expect(notice).toHaveTextContent('Quitaste a Carlos Rodríguez como administrador de Plaza Central.');
    await waitFor(() => expect(notice).toHaveFocus());
    expect(removeZoneAdmin).toHaveBeenCalledWith('z1', 'u2');
    await waitFor(() => expect(getZoneAdmins).toHaveBeenCalledTimes(2));
});

test('"Cancelar" goes back to the list without removing', async () => {
    // Arrange
    const { events } = renderDialog();
    await screen.findByRole('list', { name: 'Administradores de la zona' });

    // Act
    await events.click(screen.getByRole('button', { name: 'Quitar a Laura Martínez' }));
    await events.click(within(screen.getByRole('region', { name: 'Quitar administrador' })).getByRole('button', { name: 'Cancelar' }));

    // Assert
    expect(screen.getByRole('list', { name: 'Administradores de la zona' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Administradores de Plaza Central' })).toHaveFocus();
    expect(removeZoneAdmin).not.toHaveBeenCalled();
});

test('someone who no longer administers the zone: it says so and reads the list again', async () => {
    // Arrange
    removeZoneAdmin.mockRejectedValue(apiError('ZONE_ADMIN_NOT_FOUND'));
    const { events } = renderDialog();
    await screen.findByRole('list', { name: 'Administradores de la zona' });

    // Act
    await events.click(screen.getByRole('button', { name: 'Quitar a Laura Martínez' }));
    await events.click(screen.getByRole('button', { name: 'Quitar administrador' }));

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta persona ya no administra esta zona.');
    await waitFor(() => expect(getZoneAdmins).toHaveBeenCalledTimes(2));
});

test('inviting sends the email without spaces and says the same sentence as always', async () => {
    // Arrange
    inviteToZone.mockResolvedValue({ data: {} });
    const { events } = renderDialog();
    await screen.findByRole('list', { name: 'Administradores de la zona' });

    // Act
    await events.type(screen.getByLabelText(/^Invitar por correo/), ' sofia@correo.co ');
    await events.click(screen.getByRole('button', { name: 'Invitar' }));

    // Assert
    expect(await screen.findByRole('status')).toHaveTextContent('Si ese correo es de una cuenta que puede administrar esta zona, le enviamos la invitación. Tiene 7 días para aceptarla.');
    expect(inviteToZone).toHaveBeenCalledWith('z1', 'sofia@correo.co');
    expect(screen.getByLabelText(/^Invitar por correo/)).toHaveValue('');
});

test('a moment after inviting, it reads the list again to show the new invitation', async () => {
    // Arrange: the API saves the invitation just after its answer
    inviteToZone.mockResolvedValue({ data: {} });
    const { events } = renderDialog();
    await screen.findByRole('list', { name: 'Administradores de la zona' });

    // Act
    await events.type(screen.getByLabelText(/^Invitar por correo/), 'sofia@correo.co');
    await events.click(screen.getByRole('button', { name: 'Invitar' }));
    await screen.findByRole('status');

    // Assert: not at once, but 1.5 s later, and of the same zone
    expect(getZoneAdmins).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(getZoneAdmins).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(getZoneAdmins).toHaveBeenLastCalledWith('z1');
});

test('an invalid email is said under the field, and inviting oneself too', async () => {
    // Arrange
    inviteToZone.mockRejectedValue(apiError('ZONE_INVITATION_SELF'));
    const { events } = renderDialog();
    await screen.findByRole('list', { name: 'Administradores de la zona' });
    const field = screen.getByLabelText(/^Invitar por correo/);

    // Act + Assert
    await events.click(screen.getByRole('button', { name: 'Invitar' }));
    expect(screen.getByText('Escribe el correo de la persona.')).toBeInTheDocument();
    expect(inviteToZone).not.toHaveBeenCalled();
    await events.type(field, 'admin@parkea.co');
    await events.click(screen.getByRole('button', { name: 'Invitar' }));
    expect(await screen.findByText('No puedes invitarte a ti mismo.')).toBeInTheDocument();
    expect(field).toHaveFocus();
});

test('Escape and "Cerrar" close it, and the focus goes back to the button that opened it', async () => {
    // Arrange
    const onClose = jest.fn();
    const events = userEvent.setup({ delay: null });
    const { rerender } = render(<><button type="button">Abrir</button><ZoneAdminsDialog zone={null} onClose={onClose} /></>);
    screen.getByRole('button', { name: 'Abrir' }).focus();
    rerender(<><button type="button">Abrir</button><ZoneAdminsDialog zone={ZONE} onClose={onClose} /></>);
    await screen.findByRole('list', { name: 'Administradores de la zona' });

    // Act
    await events.keyboard('{Escape}');
    await events.click(screen.getAllByRole('button', { name: 'Cerrar' })[1]);
    rerender(<><button type="button">Abrir</button><ZoneAdminsDialog zone={null} onClose={onClose} /></>);

    // Assert
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Abrir' })).toHaveFocus();
});

test('a list that could not load says so, and "Reintentar" reads it again', async () => {
    // Arrange
    getZoneAdmins.mockRejectedValueOnce(apiError('INTERNAL_ERROR'));
    const { events } = renderDialog();

    // Act
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos cargar los administradores. Intenta de nuevo.');
    await events.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    // Assert
    expect(await screen.findByRole('list', { name: 'Administradores de la zona' })).toBeInTheDocument();
});

test.each([
    ['a format the API refuses', 'VALIDATION_ERROR', 'Escribe un correo válido.', 'field'],
    ['too many invitations', 'TOO_MANY_REQUESTS', 'Hiciste demasiados intentos. Espera unos minutos e intenta de nuevo', 'alert'],
])('%s is said, and the email stays', async (_, code, message, where) => {
    // Arrange
    inviteToZone.mockRejectedValue(apiError(code));
    const { events } = renderDialog();
    await screen.findByRole('list', { name: 'Administradores de la zona' });
    const field = screen.getByLabelText(/^Invitar por correo/);

    // Act
    await events.type(field, 'sofia@correo.co');
    await events.click(screen.getByRole('button', { name: 'Invitar' }));

    // Assert
    const text = await screen.findByText(message);
    if (where === 'alert') await waitFor(() => expect(text).toHaveFocus());
    else expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveValue('sofia@correo.co');
});

test('Tab never leaves the dialog, also after the button with the focus is gone', async () => {
    // Arrange
    const { events } = renderDialog();
    await screen.findByRole('list', { name: 'Administradores de la zona' });
    document.activeElement.blur();

    // Act
    await events.tab();

    // Assert
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
});

describe('From "Zonas"', () => {
    test('another zone opens a new dialog: nothing of the last one stays', async () => {
        // Arrange: two zones; in the first one "Quitar" was asked and the dialog closed with Escape
        const { MemoryRouter } = jest.requireActual('react-router-dom');
        const AdminZones = jest.requireActual('../src/pages/AdminZones').default;
        const zoneService = jest.requireActual('../src/services/zoneService');
        const base = { address: 'Calle 1', isActive: true, totalSlots: 1, availableSlots: 1, activeReservations: 0, vehicleTypes: [] };
        const spy = jest.spyOn(zoneService, 'getAllZones').mockResolvedValue({
            data: { zones: [{ ...base, id: 'z1', name: 'Plaza Central' }, { ...base, id: 'z2', name: 'El Prado' }] },
        });
        let release;
        getZoneAdmins.mockImplementation((id) => (id === 'z1' ? Promise.resolve({ data: LIST }) : new Promise((resolve) => { release = resolve; })));
        const events = userEvent.setup({ delay: null });
        render(<MemoryRouter><AdminZones /></MemoryRouter>);
        await events.click((await screen.findAllByRole('button', { name: 'Administradores de Plaza Central' }))[0]);
        await events.click(await screen.findByRole('button', { name: 'Quitar a Laura Martínez' }));
        await events.keyboard('{Escape}');

        // Act
        await events.click(screen.getAllByRole('button', { name: 'Administradores de El Prado' })[0]);

        // Assert: El Prado reads its own list, with no question to remove anyone
        const dialog = screen.getByRole('dialog', { name: 'Administradores de El Prado' });
        expect(within(dialog).queryByRole('region', { name: 'Quitar administrador' })).not.toBeInTheDocument();
        expect(within(dialog).queryByText('Laura Martínez')).not.toBeInTheDocument();
        expect(within(dialog).getByText('Cargando los administradores…')).toBeInTheDocument();
        release({ data: { zone: { id: 'z2', name: 'El Prado' }, admins: [], invitations: [] } });
        expect(await within(dialog).findByText('Esta zona no tiene administradores: la maneja PARKEA.')).toBeInTheDocument();
        spy.mockRestore();
    });

    test('each zone has "Administradores", which opens the dialog of that zone', async () => {
        // Arrange
        const { MemoryRouter } = jest.requireActual('react-router-dom');
        const AdminZones = jest.requireActual('../src/pages/AdminZones').default;
        const zoneService = jest.requireActual('../src/services/zoneService');
        const spy = jest.spyOn(zoneService, 'getAllZones').mockResolvedValue({
            data: { zones: [{ id: 'z1', name: 'Plaza Central', address: 'Calle 1', isActive: true, totalSlots: 1, availableSlots: 1, activeReservations: 0, vehicleTypes: [] }] },
        });
        const events = userEvent.setup({ delay: null });
        render(<MemoryRouter><AdminZones /></MemoryRouter>);

        // Act: the table and the card both have it; the first one opens it
        const [button] = await screen.findAllByRole('button', { name: 'Administradores de Plaza Central' });
        await events.click(button);

        // Assert
        expect(screen.getByRole('dialog', { name: 'Administradores de Plaza Central' })).toBeInTheDocument();
        expect(getZoneAdmins).toHaveBeenCalledWith('z1');
        spy.mockRestore();
    });
});
