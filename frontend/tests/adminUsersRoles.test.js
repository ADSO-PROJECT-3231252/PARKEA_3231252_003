import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminUsers from '../src/pages/AdminUsers';
import { AuthProvider } from '../src/context/AuthContext';
import { getUsers, getUserLogs, changeUserRole } from '../src/services/adminService';

// The screen does not call the real API
jest.mock('../src/services/adminService', () => ({
    getUsers: jest.fn(),
    getUserLogs: jest.fn(),
    changeUserRole: jest.fn(),
    changeUserStatus: jest.fn(),
}));

// #485 (HU-32): "Gestión de usuarios" knows the three roles: the super admin,
// the zone administrator and the user
const ANA = { id: 'user-1', fullName: 'Ana Ruiz', email: 'ana@correo.test', role: 'admin', isActive: true, documentNumber: '1000000001' };
const PEDRO = { id: 'user-2', fullName: 'Pedro Ríos', email: 'pedro@correo.test', role: 'zone_admin', isActive: true, documentNumber: '1000000002' };
const LAURA = { id: 'user-3', fullName: 'Laura Gómez', email: 'laura@correo.test', role: 'user', isActive: true, documentNumber: '1000000003' };

const listOf = (users) => ({
    data: { users, pagination: { total: users.length, totalPages: 1 }, summary: { total: users.length, active: users.length, inactive: 0, admins: 1 } },
});

// jsdom has no ResizeObserver, and "Gestión de usuarios" uses it
class FakeResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}

beforeAll(() => {
    globalThis.ResizeObserver = FakeResizeObserver;
});

afterAll(() => {
    delete globalThis.ResizeObserver;
});

beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', fullName: 'Administrador PARKEA', role: 'admin', session: 'admin' }));
    getUsers.mockResolvedValue(listOf([ANA, PEDRO, LAURA]));
    getUserLogs.mockResolvedValue({ data: { logs: [] } });
});

const renderScreen = () => render(<MemoryRouter><AuthProvider><AdminUsers /></AuthProvider></MemoryRouter>);

// The screen draws a table and cards: the first row is the one of the table
const rowOf = async (name) => (await screen.findAllByText(name))[0].closest('tr');

describe('The three roles in "Gestión de usuarios" (#485)', () => {
    test('the filter offers every role, the zone administrator between the other two', async () => {
        // Act
        renderScreen();

        // Assert
        const filter = await screen.findByLabelText('Filtrar por rol');
        expect(within(filter).getAllByRole('option').map((option) => option.textContent)).toEqual([
            'Todos los roles', 'Administrador', 'Administrador de zona', 'Usuario',
        ]);
    });

    test.each([
        ['zone_admin', 'Administrador de zona'],
        ['admin', 'Administrador'],
        ['user', 'Usuario'],
    ])('choosing %s asks the API for that role', async (role, label) => {
        // Arrange
        const user = userEvent.setup();
        renderScreen();
        const filter = await screen.findByLabelText('Filtrar por rol');

        // Act
        await user.selectOptions(filter, label);

        // Assert
        await waitFor(() => expect(getUsers).toHaveBeenLastCalledWith(expect.objectContaining({ role })));
    });

    test.each([
        ['Ana Ruiz', 'Administrador', 'bg-parkea-50'],
        ['Pedro Ríos', 'Administrador de zona', 'bg-info-soft'],
        ['Laura Gómez', 'Usuario', 'bg-neutral-100'],
    ])('the row of %s shows the role %s with its own badge', async (name, label, color) => {
        // Act
        renderScreen();

        // Assert
        const badge = within(await rowOf(name)).getByText(label, { selector: 'span' });
        expect(badge).toHaveClass(color);
    });

    test('the card of a zone administrator on a phone shows its role too', async () => {
        // Arrange
        getUsers.mockResolvedValue(listOf([PEDRO]));

        // Act
        renderScreen();

        // Assert: the one of the table and the one of the card
        const badges = await screen.findAllByText('Administrador de zona', { selector: 'span' });
        expect(badges).toHaveLength(2);
        expect(badges.find((badge) => !badge.closest('tr')).closest('dl')).not.toBeNull();
    });
});

// #485: "Cambiar rol" is one button. A zone administrator only goes back to
// user (the API answers 400 ZONE_ADMIN_ONLY_TO_USER to "admin")
describe('"Cambiar rol" with the three roles (#485)', () => {
    const openRoleDialog = async (user, name) => {
        await user.click((await screen.findAllByRole('button', { name: `Cambiar rol de ${name}` }))[0]);
        return screen.findByRole('alertdialog');
    };

    test('a zone administrator goes to "Usuario", and the dialog says what changes', async () => {
        // Arrange
        const user = userEvent.setup();
        changeUserRole.mockResolvedValue({ data: {} });
        renderScreen();

        // Act
        const dialog = await openRoleDialog(user, 'Pedro Ríos');

        // Assert
        expect(dialog).toHaveTextContent(
            'Vas a cambiar el rol de Pedro Ríos de Administrador de zona a Usuario. Dejará de administrar todas sus zonas, que siguen igual (una zona que se quede sin administradores pasa a la plataforma). Conserva su cuenta, sus vehículos, sus reservas y su saldo como usuario.',
        );

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Confirmar cambio' }));

        // Assert: "user", never "admin" or "zone_admin"
        expect(changeUserRole).toHaveBeenCalledTimes(1);
        expect(changeUserRole).toHaveBeenCalledWith('user-2', 'user');
        expect(await screen.findByText('Se actualizó el rol de Pedro Ríos a Usuario. Ya no administra ninguna zona.')).toBeInTheDocument();
    });

    test.each([
        ['Laura Gómez', 'user-3', 'admin', 'de Usuario a Administrador', 'Se actualizó el rol de Laura Gómez a Administrador.'],
        ['Ana Ruiz', 'user-1', 'user', 'de Administrador a Usuario', 'Se actualizó el rol de Ana Ruiz a Usuario.'],
    ])('%s still changes as before', async (name, id, nextRole, change, success) => {
        // Arrange
        const user = userEvent.setup();
        changeUserRole.mockResolvedValue({ data: {} });
        renderScreen();

        // Act
        const dialog = await openRoleDialog(user, name);
        await user.click(within(dialog).getByRole('button', { name: 'Confirmar cambio' }));

        // Assert
        expect(dialog).toHaveTextContent(`Vas a cambiar el rol de ${name} ${change}.`);
        expect(changeUserRole).toHaveBeenCalledWith(id, nextRole);
        expect(await screen.findByText(success)).toBeInTheDocument();
    });

    test('nobody can be made a zone administrator from here', async () => {
        // Arrange
        const user = userEvent.setup();
        changeUserRole.mockResolvedValue({ data: {} });
        renderScreen();

        // Act: each of the three roles
        for (const name of ['Ana Ruiz', 'Pedro Ríos', 'Laura Gómez']) {
            const dialog = await openRoleDialog(user, name);
            expect(dialog).not.toHaveTextContent(/a Administrador de zona/);
            await user.click(within(dialog).getByRole('button', { name: 'Confirmar cambio' }));
            await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
        }

        // Assert
        expect(changeUserRole.mock.calls.map(([, role]) => role)).toEqual(['user', 'user', 'admin']);
    });

    test('after that error, closing the dialog and opening another action works as usual (#526)', async () => {
        // Arrange
        const user = userEvent.setup();
        changeUserRole.mockRejectedValueOnce({ response: { status: 400, data: { code: 'ZONE_ADMIN_ONLY_TO_USER' } } });
        changeUserRole.mockResolvedValue({ data: {} });
        renderScreen();
        let dialog = await openRoleDialog(user, 'Laura Gómez');
        await user.click(within(dialog).getByRole('button', { name: 'Confirmar cambio' }));
        await within(dialog).findByRole('alert');
        await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

        // Act
        dialog = await openRoleDialog(user, 'Ana Ruiz');

        // Assert
        const confirmButton = within(dialog).getByRole('button', { name: 'Confirmar cambio' });
        expect(confirmButton).toBeEnabled();
        expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
        await user.click(confirmButton);
        expect(changeUserRole).toHaveBeenLastCalledWith('user-1', 'user');
        expect(await screen.findByText('Se actualizó el rol de Ana Ruiz a Usuario.')).toBeInTheDocument();
    });

    test('an old list: the account became a zone administrator, so the message stays in the dialog and the list is read again', async () => {
        // Arrange: the table still says "Usuario"
        const user = userEvent.setup();
        changeUserRole.mockRejectedValue({ response: { status: 400, data: { code: 'ZONE_ADMIN_ONLY_TO_USER' } } });
        renderScreen();
        const dialog = await openRoleDialog(user, 'Laura Gómez');
        expect(getUsers).toHaveBeenCalledTimes(1);
        expect(getUserLogs).toHaveBeenCalledTimes(1);
        getUsers.mockResolvedValue(listOf([ANA, PEDRO, { ...LAURA, role: 'zone_admin' }]));

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Confirmar cambio' }));

        // Assert
        expect(await within(dialog).findByRole('alert')).toHaveTextContent(
            'Esta cuenta ahora es administrador de zona, así que solo puede pasar a Usuario. Ya actualizamos la lista con su rol actual.',
        );
        expect(screen.getByRole('alertdialog')).toBeInTheDocument();
        // #526: the same change would fail again, so it cannot be sent twice
        const confirmButton = within(dialog).getByRole('button', { name: 'Confirmar cambio' });
        expect(confirmButton).toBeDisabled();
        await user.click(confirmButton);
        expect(changeUserRole).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(getUsers).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(getUserLogs).toHaveBeenCalledTimes(2));
        expect(within(await rowOf('Laura Gómez')).getByText('Administrador de zona', { selector: 'span' })).toBeInTheDocument();
    });
});
