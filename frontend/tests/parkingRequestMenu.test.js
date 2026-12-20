import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Header from '../src/components/Header';
import { AuthProvider } from '../src/context/AuthContext';
import { getProfile } from '../src/services/userService';

// The header reads the role again when the tab comes back (useRoleRefresh)
jest.mock('../src/services/userService', () => ({ getProfile: jest.fn() }));

// HU-33 AC-01: "Registrar mi parqueadero" is in the account menu of a user
// session, of a user or of a zone administrator (who asks for one more zone),
// and not in an administrator session.

const USER = { id: 'user-1', fullName: 'Laura Gómez', email: 'laura@test.co', role: 'user', session: 'user' };
const ZONE_ADMIN_USER = { id: 'zone-admin-1', fullName: 'Pedro Ruiz', email: 'pedro@test.co', role: 'zone_admin', session: 'user' };
const ZONE_ADMIN = { ...ZONE_ADMIN_USER, session: 'admin' };
const ADMIN = { id: 'admin-1', fullName: 'Administrador PARKEA', email: 'admin@test.co', role: 'admin', session: 'admin' };

async function openMenuOf(user) {
    localStorage.clear();
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ ...user, termsAccepted: true }));
    getProfile.mockResolvedValue({ data: { user } });
    const events = userEvent.setup({ delay: null });
    render(<MemoryRouter><AuthProvider><Header /></AuthProvider></MemoryRouter>);
    await events.click(screen.getByRole('button', { name: /abrir menú de usuario/ }));
}

describe('"Registrar mi parqueadero" in the account menu (HU-33)', () => {
    test.each([
        ['a user', USER],
        ['a zone administrator in a user session', ZONE_ADMIN_USER],
    ])('%s finds it, after "Mis vehículos"', async (_who, user) => {
        // Act
        await openMenuOf(user);

        // Assert
        const link = screen.getByRole('link', { name: 'Registrar mi parqueadero' });
        expect(link).toHaveAttribute('href', '/parking-request');
        const menu = within(screen.getByRole('link', { name: 'Mi perfil' }).parentElement);
        expect(menu.getAllByRole('link').map((a) => a.textContent).slice(0, 3)).toEqual(['Mi perfil', 'Mis vehículos', 'Registrar mi parqueadero']);
    });

    test.each([
        ['the super admin', ADMIN],
        ['a zone administrator in an administrator session', ZONE_ADMIN],
    ])('%s does not find it', async (_who, user) => {
        // Act
        await openMenuOf(user);

        // Assert
        expect(screen.getByRole('link', { name: 'Mi perfil' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Registrar mi parqueadero' })).not.toBeInTheDocument();
    });
});

// HU-38 (#494): "Mis invitaciones" follows it, in the same sessions
describe('"Mis invitaciones" in the account menu (HU-38)', () => {
    test.each([
        ['a user', USER],
        ['a zone administrator in a user session', ZONE_ADMIN_USER],
    ])('%s finds it, after "Registrar mi parqueadero"', async (_who, user) => {
        // Act
        await openMenuOf(user);

        // Assert
        expect(screen.getByRole('link', { name: 'Mis invitaciones' })).toHaveAttribute('href', '/zone-invitations');
        const menu = within(screen.getByRole('link', { name: 'Mi perfil' }).parentElement);
        expect(menu.getAllByRole('link').map((a) => a.textContent).slice(0, 4)).toEqual(['Mi perfil', 'Mis vehículos', 'Registrar mi parqueadero', 'Mis invitaciones']);
    });

    test.each([
        ['the super admin', ADMIN],
        ['a zone administrator in an administrator session', ZONE_ADMIN],
    ])('%s does not find it', async (_who, user) => {
        // Act
        await openMenuOf(user);

        // Assert
        expect(screen.queryByRole('link', { name: 'Mis invitaciones' })).not.toBeInTheDocument();
    });
});
