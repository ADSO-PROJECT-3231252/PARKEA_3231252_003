import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Header from '../src/components/Header';
import { AuthProvider } from '../src/context/AuthContext';
import { getProfile } from '../src/services/userService';

// The header reads the role again when the tab comes back (useRoleRefresh)
jest.mock('../src/services/userService', () => ({ getProfile: jest.fn() }));

// #493: the session determines which inbox is available.
const USER = { id: 'user-1', fullName: 'Laura Gómez', email: 'laura@test.co', role: 'user', session: 'user' };
const ZONE_ADMIN_USER = {
    id: 'zone-admin-1',
    fullName: 'Pedro Ruiz',
    email: 'pedro@test.co',
    role: 'zone_admin',
    session: 'user',
};
const ZONE_ADMIN = { ...ZONE_ADMIN_USER, session: 'admin' };
const ADMIN = {
    id: 'admin-1',
    fullName: 'Administrador PARKEA',
    email: 'admin@test.co',
    role: 'admin',
    session: 'admin',
};

function renderHeader(user) {
    localStorage.clear();
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ ...user, termsAccepted: true }));
    getProfile.mockResolvedValue({ data: { user } });
    const events = userEvent.setup({ delay: null });
    render(
        <MemoryRouter>
            <AuthProvider>
                <Header />
            </AuthProvider>
        </MemoryRouter>,
    );
    return events;
}

describe('PQRS links by role and session (HU-37, #493)', () => {
    test.each([
        [USER, '/pqrs'],
        [ZONE_ADMIN_USER, '/pqrs'],
        [ADMIN, '/admin/pqrs'],
    ])('PQRS for %o links to %s', async (user, path) => {
        // Arrange
        const events = renderHeader(user);

        // Act
        await events.click(screen.getByRole('button', { name: /abrir menú de usuario/ }));

        // Assert
        expect(screen.getByRole('link', { name: 'PQRS' })).toHaveAttribute('href', path);
    });

    test('the zone management session has no PQRS link', async () => {
        // Arrange
        const events = renderHeader(ZONE_ADMIN);

        // Act
        await events.click(screen.getByRole('button', { name: /abrir menú de usuario/ }));

        // Assert
        expect(screen.queryByRole('link', { name: 'PQRS' })).not.toBeInTheDocument();
    });
});
