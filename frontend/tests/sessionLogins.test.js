import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import AppRoutes from '../src/routes/AppRoutes';
import { AuthProvider } from '../src/context/AuthContext';
import { login, loginAdmin } from '../src/services/authService';

// #482 (HU-05, HU-06, HU-32): each login has its own kind of session (#481).
// The logins, the routes and the Header are the real ones; the other pages
// are replaced by their name.
jest.mock('../src/pages/Home', () => ({ __esModule: true, default: () => 'Page Home' }));
jest.mock('../src/pages/Zones', () => ({ __esModule: true, default: () => 'Page Zones' }));
jest.mock('../src/pages/Reservations', () => ({ __esModule: true, default: () => 'Page Reservations' }));
jest.mock('../src/pages/AdminZones', () => ({ __esModule: true, default: () => 'Page AdminZones' }));
jest.mock('../src/pages/Profile', () => ({ __esModule: true, default: () => 'Page Profile' }));

jest.mock('../src/services/authService', () => ({
    login: jest.fn(),
    loginAdmin: jest.fn(),
    resendVerification: jest.fn(),
}));
jest.mock('../src/services/userService', () => ({
    getProfile: jest.fn(() => new Promise(() => {})),
}));

const USER = { id: 'user-1', fullName: 'Laura Gómez', email: 'laura@example.com', role: 'user', session: 'user', termsAccepted: true };
const ZONE_ADMIN_USER = { id: 'zone-admin-1', fullName: 'Pedro Ruiz', email: 'pedro@example.com', role: 'zone_admin', session: 'user', termsAccepted: true };
const ZONE_ADMIN = { ...ZONE_ADMIN_USER, session: 'admin' };
const ADMIN = { id: 'admin-1', fullName: 'Administrador PARKEA', email: 'admin@example.com', role: 'admin', session: 'admin', termsAccepted: true };

const WRONG_PASSWORD = 'Correo o contraseña incorrectos';

function CurrentPath() {
    const { pathname, search } = useLocation();
    return <output aria-label="Ruta actual">{pathname + search}</output>;
}

function renderAt(path, signedIn = null) {
    if (signedIn) {
        localStorage.setItem('token', 'old-token');
        localStorage.setItem('user', JSON.stringify(signedIn));
    }
    render(
        <MemoryRouter initialEntries={[path]}>
            <AuthProvider>
                <AppRoutes />
                <CurrentPath />
            </AuthProvider>
        </MemoryRouter>,
    );
}

const currentPath = () => screen.getByLabelText('Ruta actual');
const emailField = async () => screen.findByLabelText(/correo electrónico/i);

async function typeCredentials(email = 'cuenta@example.com') {
    const user = userEvent.setup({ delay: null });
    const field = await emailField();
    await user.clear(field);
    await user.type(field, email);
    await user.type(screen.getByLabelText(/contraseña/i, { selector: 'input' }), 'Clave#123');
    await user.click(screen.getByRole('button', { name: /iniciar sesión/i }));
}

async function signInAs(account, service) {
    service.mockResolvedValue({ data: { token: 'new-token', user: account } });
    await typeCredentials(account.email);
}

function answerWith(service, code, status) {
    service.mockRejectedValue({ response: { status, data: { code } } });
}

const saveReturn = (path, userId) => sessionStorage.setItem('expiredSessionReturnTo', JSON.stringify({ path, userId }));

afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    jest.clearAllMocks();
});

describe('The login of users (#482)', () => {
    test('the super admin is told to use the login of administrators, with a link that keeps its email', async () => {
        // Arrange
        renderAt('/login');
        answerWith(login, 'USE_ADMIN_LOGIN', 403);

        // Act
        await typeCredentials('admin@example.com');

        // Assert
        const alert = await screen.findByText(/esta cuenta es de administrador/i);
        expect(alert).toHaveTextContent(/^Esta cuenta es de administrador\. Inicia sesión en el login de administradoresIr al login de administradores$/);
        expect(alert).toHaveAttribute('role', 'alert');

        // Act
        await userEvent.click(within(alert).getByRole('link', { name: 'Ir al login de administradores' }));

        // Assert
        expect(await screen.findByRole('heading', { name: /acceso administrador/i })).toBeInTheDocument();
        expect(await emailField()).toHaveValue('admin@example.com');
    });

    test('a wrong password still says only "Correo o contraseña incorrectos"', async () => {
        // Arrange
        renderAt('/login');
        answerWith(login, 'INVALID_CREDENTIALS', 401);

        // Act
        await typeCredentials();

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(new RegExp(`^${WRONG_PASSWORD}$`));
        expect(screen.queryByRole('link', { name: 'Ir al login de administradores' })).not.toBeInTheDocument();
    });

    test('the link of USE_ADMIN_LOGIN goes away with the next answer', async () => {
        // Arrange
        renderAt('/login');
        answerWith(login, 'USE_ADMIN_LOGIN', 403);
        await typeCredentials('admin@example.com');
        await screen.findByRole('link', { name: 'Ir al login de administradores' });
        answerWith(login, 'INVALID_CREDENTIALS', 401);

        // Act
        await userEvent.click(screen.getByRole('button', { name: /iniciar sesión/i }));

        // Assert
        expect(await screen.findByText(WRONG_PASSWORD)).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Ir al login de administradores' })).not.toBeInTheDocument();
    });

    test('a zone administrator starts on the home of a user, with a user session', async () => {
        // Arrange
        renderAt('/login');

        // Act
        await signInAs(ZONE_ADMIN_USER, login);

        // Assert
        expect(await screen.findByText('Page Home')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/$/);
        expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({ role: 'zone_admin', session: 'user' });
    });

    test('a zone administrator in "Mi parqueadero" that opens "Mis reservas" changes to a user session and arrives there', async () => {
        // Arrange
        renderAt('/reservations', ZONE_ADMIN);
        expect(await emailField()).toHaveValue('pedro@example.com');

        // Act
        await signInAs(ZONE_ADMIN_USER, login);

        // Assert
        expect(await screen.findByText('Page Reservations')).toBeInTheDocument();
        expect(localStorage.getItem('token')).toBe('new-token');
        expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({ session: 'user' });
    });

    test('a user whose session expired goes back to the screen where it was', async () => {
        // Arrange
        saveReturn('/reservations', USER.id);
        renderAt('/login?expired=1');
        expect(await screen.findByRole('alert')).toHaveTextContent('Tu sesión expiró. Inicia sesión de nuevo.');

        // Act
        await signInAs(USER, login);

        // Assert
        expect(await screen.findByText('Page Reservations')).toBeInTheDocument();
    });

    test('a screen that needs a user session says so, and brings the account back to it', async () => {
        // Arrange
        saveReturn('/reservations', ZONE_ADMIN.id);
        renderAt('/login?wrongSession=1', ZONE_ADMIN);
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Esta pantalla es de otro tipo de sesión. Inicia sesión en este login para verla',
        );

        // Act
        await signInAs(ZONE_ADMIN_USER, login);

        // Assert
        expect(await screen.findByText('Page Reservations')).toBeInTheDocument();
    });

    // A zone administrator whose administrator session expired on "Mi
    // parqueadero" and that signs in on the login of users instead
    test('a screen that a user session does not open starts the account on its home, and not on the other login', async () => {
        // Arrange
        saveReturn('/my-parking', ZONE_ADMIN_USER.id);
        renderAt('/login?expired=1');

        // Act
        await signInAs(ZONE_ADMIN_USER, login);

        // Assert
        expect(await screen.findByText('Page Home')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/$/);
    });

    test('a screen of the admin panel kept from before is not opened by a user session', async () => {
        // Arrange
        saveReturn('/admin/zones', ZONE_ADMIN_USER.id);
        renderAt('/login?expired=1');

        // Act
        await signInAs(ZONE_ADMIN_USER, login);

        // Assert
        expect(await screen.findByText('Page Home')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/$/);
    });
});

describe('The login of administrators (#482)', () => {
    test('a user is told to use the login of users, with a link that keeps its email', async () => {
        // Arrange
        renderAt('/admin/login');
        answerWith(loginAdmin, 'NOT_ADMIN_ACCOUNT', 403);

        // Act
        await typeCredentials('laura@example.com');

        // Assert
        const alert = await screen.findByText(/esta cuenta es de usuario/i);
        expect(alert).toHaveTextContent(/^Esta cuenta es de usuario\. Inicia sesión en el login de usuariosIr al login de usuarios$/);
        expect(alert).toHaveAttribute('role', 'alert');

        // Act
        await userEvent.click(within(alert).getByRole('link', { name: 'Ir al login de usuarios' }));

        // Assert
        expect(await screen.findByRole('heading', { name: /iniciar sesión/i })).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/login$/);
        expect(await emailField()).toHaveValue('laura@example.com');
    });

    test('a wrong password still says only "Correo o contraseña incorrectos"', async () => {
        // Arrange
        renderAt('/admin/login');
        answerWith(loginAdmin, 'INVALID_CREDENTIALS', 401);

        // Act
        await typeCredentials();

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(new RegExp(`^${WRONG_PASSWORD}$`));
        expect(screen.queryByRole('link', { name: 'Ir al login de usuarios' })).not.toBeInTheDocument();
    });

    test('the super admin starts on its dashboard', async () => {
        // Arrange
        renderAt('/admin/login');

        // Act
        await signInAs(ADMIN, loginAdmin);

        // Assert
        expect(await screen.findByText('Page Home')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/admin\/dashboard$/);
    });

    test('a zone administrator starts on "Mi parqueadero", with an administrator session', async () => {
        // Arrange
        renderAt('/admin/login');

        // Act
        await signInAs(ZONE_ADMIN, loginAdmin);

        // Assert
        expect(await screen.findByRole('heading', { name: 'Mi parqueadero' })).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/my-parking$/);
        expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({ role: 'zone_admin', session: 'admin' });
    });

    test('a zone administrator sent from the admin panel starts on "Mi parqueadero" and not there', async () => {
        // Arrange
        renderAt('/admin/zones');

        // Act
        await signInAs(ZONE_ADMIN, loginAdmin);

        // Assert
        expect(await screen.findByRole('heading', { name: 'Mi parqueadero' })).toBeInTheDocument();
        expect(screen.queryByText('Page AdminZones')).not.toBeInTheDocument();
    });

    test('the super admin sent from the admin panel goes back there', async () => {
        // Arrange
        renderAt('/admin/zones');

        // Act
        await signInAs(ADMIN, loginAdmin);

        // Assert
        expect(await screen.findByText('Page AdminZones')).toBeInTheDocument();
    });

    test.each([
        ['expired', 'Tu sesión expiró. Inicia sesión de nuevo.'],
        ['deactivated', 'Tu cuenta ha sido desactivada. Contacta al administrador'],
        ['roleChanged', 'Tus permisos cambiaron. Inicia sesión de nuevo.'],
        ['wrongSession', 'Esta pantalla es de otro tipo de sesión. Inicia sesión en este login para verla'],
    ])('tells why the session ended (%s)', async (reason, text) => {
        // Act
        renderAt(`/admin/login?${reason}=1`);

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(text);
    });

    test('a zone administrator whose session expired goes back to "Mi parqueadero"', async () => {
        // Arrange
        saveReturn('/my-parking', ZONE_ADMIN.id);
        renderAt('/admin/login?expired=1');

        // Act
        await signInAs(ZONE_ADMIN, loginAdmin);

        // Assert
        expect(await screen.findByRole('heading', { name: 'Mi parqueadero' })).toBeInTheDocument();
        expect(sessionStorage.getItem('expiredSessionReturnTo')).toBeNull();
    });

    test('the super admin whose session expired goes back to its admin screen', async () => {
        // Arrange
        saveReturn('/admin/zones', ADMIN.id);
        renderAt('/admin/login?expired=1');

        // Act
        await signInAs(ADMIN, loginAdmin);

        // Assert
        expect(await screen.findByText('Page AdminZones')).toBeInTheDocument();
    });

    test('the super admin whose session expired on its profile goes back to it', async () => {
        // Arrange
        saveReturn('/profile', ADMIN.id);
        renderAt('/admin/login?expired=1');

        // Act
        await signInAs(ADMIN, loginAdmin);

        // Assert
        expect(await screen.findByText('Page Profile')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/profile$/);
    });

    test('a saved screen is only used after an expired session', async () => {
        // Arrange
        saveReturn('/admin/zones', ADMIN.id);
        renderAt('/admin/login');

        // Act
        await signInAs(ADMIN, loginAdmin);

        // Assert
        expect(await screen.findByText('Page Home')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/admin\/dashboard$/);
    });

    test('the error of the server hides the reason of the session that ended', async () => {
        // Arrange
        renderAt('/admin/login?expired=1');
        answerWith(loginAdmin, 'INVALID_CREDENTIALS', 401);

        // Act
        await typeCredentials();

        // Assert
        expect(await screen.findByText(WRONG_PASSWORD)).toBeInTheDocument();
        expect(screen.queryByText('Tu sesión expiró. Inicia sesión de nuevo.')).not.toBeInTheDocument();
    });
});

describe('From the user menu to "Mi parqueadero" (#482)', () => {
    test('a zone administrator with a user session signs in as administrator and arrives at "Mi parqueadero"', async () => {
        // Arrange
        renderAt('/reservations', ZONE_ADMIN_USER);
        await userEvent.click(await screen.findByRole('button', { name: /abrir menú de usuario/i }));

        // Act
        await userEvent.click(screen.getByRole('link', { name: 'Mi parqueadero' }));

        // Assert
        expect(await screen.findByRole('heading', { name: /acceso administrador/i })).toBeInTheDocument();
        expect(await emailField()).toHaveValue('pedro@example.com');

        // Act
        await signInAs(ZONE_ADMIN, loginAdmin);

        // Assert
        expect(await screen.findByRole('heading', { name: 'Mi parqueadero' })).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({ session: 'admin' });
    });
});
