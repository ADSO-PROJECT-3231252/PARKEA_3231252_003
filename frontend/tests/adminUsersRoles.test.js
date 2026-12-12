import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminUsers from '../src/pages/AdminUsers';
import { AuthProvider } from '../src/context/AuthContext';
import { getUsers, getUserLogs } from '../src/services/adminService';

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
