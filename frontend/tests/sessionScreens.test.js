import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Header from '../src/components/Header';
import Footer from '../src/components/Footer';
import ErrorBoundary from '../src/components/ErrorBoundary';
import NotFound from '../src/pages/NotFound';
import Home from '../src/pages/Home';
import { AuthProvider } from '../src/context/AuthContext';
import { getProfile } from '../src/services/userService';

// #482 (HU-32): the Header, the home, the footer and the pages of errors
// show what belongs to the role and the kind of session
jest.mock('../src/services/userService', () => ({
    getProfile: jest.fn(),
}));

const USER = { id: 'user-1', fullName: 'Laura Gómez', email: 'laura@example.com', role: 'user', session: 'user', termsAccepted: true };
const ZONE_ADMIN_USER = { id: 'zone-admin-1', fullName: 'Pedro Ruiz', email: 'pedro@example.com', role: 'zone_admin', session: 'user', termsAccepted: true };
const ZONE_ADMIN = { ...ZONE_ADMIN_USER, session: 'admin' };
const ADMIN = { id: 'admin-1', fullName: 'Administrador PARKEA', email: 'admin@example.com', role: 'admin', session: 'admin', termsAccepted: true };
// #481: a session saved before it has no `session`
const OLD_USER = { id: 'user-2', fullName: 'Ana Ríos', role: 'user', termsAccepted: true };

function signIn(user) {
    localStorage.setItem('token', 'a-token');
    localStorage.setItem('user', JSON.stringify(user));
}

function renderWith(element, user, path = '/') {
    if (user) signIn(user);
    render(
        <MemoryRouter initialEntries={[path]}>
            <AuthProvider>
                <Routes>
                    <Route path="*" element={element} />
                    <Route path="/my-parking" element={<h1>Mi parqueadero de prueba</h1>} />
                </Routes>
            </AuthProvider>
        </MemoryRouter>,
    );
}

const mainNav = () => screen.getByRole('navigation', { name: 'Navegación principal' });
const navLinks = () => within(mainNav()).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
const openUserMenu = () => userEvent.click(screen.getByRole('button', { name: /abrir menú de usuario/i }));
// The user menu, apart from the navigation, which also has "Mis vehículos"
const userMenu = () => screen.getByRole('link', { name: 'Mi perfil' }).parentElement;

// The tab goes to the back and comes back to the front
async function bringTabToFront() {
    let state = 'visible';
    jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
    state = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    state = 'visible';
    await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
    });
}

beforeEach(() => {
    getProfile.mockReset();
    getProfile.mockReturnValue(new Promise(() => {}));
});

afterEach(() => {
    localStorage.clear();
    jest.restoreAllMocks();
});

describe('The Header of each view (#482)', () => {
    test('a zone administrator with an administrator session only sees "Mi parqueadero"', () => {
        // Act
        renderWith(<Header />, ZONE_ADMIN);

        // Assert
        expect(navLinks()).toEqual([['Mi parqueadero', '/my-parking']]);
        expect(screen.getByRole('link', { name: 'Ir al inicio' })).toHaveAttribute('href', '/my-parking');
        expect(screen.getByText('Administrador de zona')).toBeInTheDocument();
        // On a phone it says "Administrador", and a screen reader hears the whole name
        expect(screen.getByText('Administrador')).toHaveTextContent('Administrador de zona');
    });

    test('its menu has no "Mis vehículos"', async () => {
        // Arrange
        renderWith(<Header />, ZONE_ADMIN);

        // Act
        await openUserMenu();

        // Assert
        expect(within(userMenu()).queryByRole('link', { name: 'Mis vehículos' })).not.toBeInTheDocument();
        expect(within(userMenu()).getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
    });

    test('a zone administrator with a user session sees the Header of a user', () => {
        // Act
        renderWith(<Header />, ZONE_ADMIN_USER);

        // Assert
        expect(navLinks()).toEqual([
            ['Inicio', '/'],
            ['Zonas', '/zones'],
            ['Mis reservas', '/reservations'],
            ['Mis vehículos', '/vehicles'],
        ]);
        expect(screen.queryByText(/administrador/i)).not.toBeInTheDocument();
    });

    test('its menu links "Mi parqueadero" to the login of administrators', async () => {
        // Arrange
        renderWith(<Header />, ZONE_ADMIN_USER);

        // Act
        await openUserMenu();

        // Assert
        expect(within(userMenu()).getByRole('link', { name: 'Mis vehículos' })).toBeInTheDocument();
        expect(within(userMenu()).getByRole('link', { name: 'Mi parqueadero' })).toHaveAttribute('href', '/admin/login');
    });

    test.each([['a user', USER], ['a user with a session saved before #481', OLD_USER]])('%s has no "Mi parqueadero"', async (_who, user) => {
        // Arrange
        renderWith(<Header />, user);

        // Act
        await openUserMenu();

        // Assert
        expect(within(userMenu()).getByRole('link', { name: 'Mis vehículos' })).toBeInTheDocument();
        expect(within(userMenu()).queryByRole('link', { name: 'Mi parqueadero' })).not.toBeInTheDocument();
    });

    test.each([
        ['a user', USER],
        ['a zone administrator with an administrator session', ZONE_ADMIN],
        ['a zone administrator with a user session', ZONE_ADMIN_USER],
    ])('%s keeps the spaces and the rules of the header of before #493', (_who, account) => {
        // Act
        renderWith(<Header />, account);

        // Assert: its items stay 16 px apart, and the rules for six items do not reach it
        expect(mainNav()).toHaveClass('gap-4', 'lg:gap-6');
        expect(mainNav()).not.toHaveClass('gap-3');
        expect(screen.getByRole('banner')).not.toHaveAttribute('data-admin-header');
    });

    test('the super admin keeps its Header', () => {
        // Act
        renderWith(<Header />, ADMIN);

        // Assert
        expect(navLinks()).toEqual([
            ['Inicio', '/admin/dashboard'],
            ['Panel', '/admin/panel'],
            ['Zonas', '/admin/zones'],
            ['Usuarios', '/admin/users'],
            ['Solicitudes', '/admin/parking-requests'],
            ['PQRS', '/admin/pqrs'],
        ]);
        // #493: only the six links of the super admin use the smaller gap
        // and the rules of index.css for six items go only on this header
        expect(mainNav()).toHaveClass('gap-3', 'lg:gap-6');
        expect(mainNav()).not.toHaveClass('gap-4');
        expect(screen.getByRole('banner')).toHaveAttribute('data-admin-header');
        expect(screen.getByText('Administrador')).toBeInTheDocument();
        expect(screen.queryByText('Administrador de zona')).not.toBeInTheDocument();
    });
});

describe('The role is read again when the tab comes back to the front (#482)', () => {
    test('an approved request shows "Mi parqueadero" in the menu of the user session', async () => {
        // Arrange
        getProfile.mockResolvedValue({ data: { user: { id: USER.id, role: 'zone_admin', session: 'user' } } });
        renderWith(<Header />, USER);

        // Act
        await bringTabToFront();
        await openUserMenu();

        // Assert
        expect(await within(userMenu()).findByRole('link', { name: 'Mi parqueadero' })).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({ id: USER.id, role: 'zone_admin', session: 'user' });
        expect(localStorage.getItem('token')).toBe('a-token');
    });

    test('a role taken away hides it again', async () => {
        // Arrange
        getProfile.mockResolvedValue({ data: { user: { id: ZONE_ADMIN_USER.id, role: 'user', session: 'user' } } });
        renderWith(<Header />, ZONE_ADMIN_USER);

        // Act
        await bringTabToFront();
        await openUserMenu();

        // Assert
        await waitFor(() => expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({ role: 'user' }));
        expect(screen.queryByRole('link', { name: 'Mi parqueadero' })).not.toBeInTheDocument();
    });

    // A session saved before #481 counts by its role: the new role must not
    // turn it into an administrator session
    test('a session saved before #481 stays a user session', async () => {
        // Arrange
        getProfile.mockResolvedValue({ data: { user: { id: OLD_USER.id, role: 'admin' } } });
        renderWith(<Header />, OLD_USER);

        // Act
        await bringTabToFront();

        // Assert
        await waitFor(() => expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({ role: 'admin', session: 'user' }));
        expect(screen.queryByText('Administrador')).not.toBeInTheDocument();
    });

    test('the answer for another account, signed in by another tab meanwhile, is not used', async () => {
        // Arrange
        getProfile.mockResolvedValue({ data: { user: { id: 'someone-else', role: 'zone_admin', session: 'user' } } });
        renderWith(<Header />, USER);

        // Act
        await bringTabToFront();

        // Assert
        await act(async () => {
            await getProfile.mock.results[0].value;
        });
        expect(JSON.parse(localStorage.getItem('user')).role).toBe('user');
    });

    test('a tab that goes to the back does not ask', async () => {
        // Arrange
        renderWith(<Header />, USER);
        jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

        // Act
        document.dispatchEvent(new Event('visibilitychange'));

        // Assert
        expect(getProfile).not.toHaveBeenCalled();
    });

    test('it asks once while the answer is on its way', async () => {
        // Arrange
        renderWith(<Header />, USER);

        // Act
        await bringTabToFront();
        await bringTabToFront();

        // Assert
        expect(getProfile).toHaveBeenCalledTimes(1);
    });

    test('without a connection the role stays and it asks again next time', async () => {
        // Arrange
        getProfile.mockRejectedValueOnce(new Error('Network Error'));
        renderWith(<Header />, USER);

        // Act
        await bringTabToFront();
        await bringTabToFront();

        // Assert
        expect(getProfile).toHaveBeenCalledTimes(2);
        expect(JSON.parse(localStorage.getItem('user')).role).toBe('user');
    });

    test.each([['an administrator session', ZONE_ADMIN], ['the super admin', ADMIN]])('%s does not ask: its screens check the role', async (_who, user) => {
        // Arrange
        renderWith(<Header />, user);

        // Act
        await bringTabToFront();

        // Assert
        expect(getProfile).not.toHaveBeenCalled();
    });

    test('a visitor does not ask', async () => {
        // Arrange
        renderWith(<Header />, null);

        // Act
        await bringTabToFront();

        // Assert
        expect(getProfile).not.toHaveBeenCalled();
    });
});

describe('The home page (#482)', () => {
    test('a zone administrator with an administrator session goes to "Mi parqueadero"', async () => {
        // Act
        renderWith(<Home />, ZONE_ADMIN);

        // Assert
        expect(await screen.findByRole('heading', { name: 'Mi parqueadero de prueba' })).toBeInTheDocument();
    });
});

describe('The footer (#482)', () => {
    test.each([['the super admin', ADMIN], ['a zone administrator with an administrator session', ZONE_ADMIN]])(
        '%s sees that the access is only for administrators',
        (_who, user) => {
            // Act
            renderWith(<Footer />, user);

            // Assert
            expect(screen.getByText('Acceso exclusivo para administradores')).toBeInTheDocument();
        },
    );

    test.each([['a user', USER], ['a zone administrator with a user session', ZONE_ADMIN_USER], ['a visitor', null]])(
        '%s does not see it',
        (_who, user) => {
            // Act
            renderWith(<Footer />, user);

            // Assert
            expect(screen.queryByText('Acceso exclusivo para administradores')).not.toBeInTheDocument();
        },
    );
});

describe('The start of the pages of errors (#482)', () => {
    function BrokenPage() {
        throw new Error('The page got data with a shape it does not expect');
    }

    test.each([
        ['a visitor', null, '/'],
        ['a user', USER, '/'],
        ['a zone administrator with a user session', ZONE_ADMIN_USER, '/'],
        ['a zone administrator with an administrator session', ZONE_ADMIN, '/my-parking'],
        ['the super admin', ADMIN, '/admin/dashboard'],
    ])('"Volver al inicio" of the 404 takes %s to %s', (_who, user, home) => {
        // Act
        renderWith(<NotFound />, user, '/does-not-exist');

        // Assert
        expect(screen.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', home);
    });

    test.each([
        ['a zone administrator with an administrator session', ZONE_ADMIN, '/my-parking'],
        ['a zone administrator with a user session', ZONE_ADMIN_USER, '/'],
        ['the super admin', ADMIN, '/admin/dashboard'],
    ])('"Volver al inicio" of "Algo salió mal" takes %s to %s', (_who, user, home) => {
        // Arrange: React writes the error of the page in the console
        jest.spyOn(console, 'error').mockImplementation(() => {});

        // Act
        renderWith(<ErrorBoundary><BrokenPage /></ErrorBoundary>, user, '/broken');

        // Assert
        expect(screen.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', home);
    });
});
