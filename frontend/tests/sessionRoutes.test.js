import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import AppRoutes from '../src/routes/AppRoutes';
import { AuthProvider } from '../src/context/AuthContext';
import { getProfile } from '../src/services/userService';
import { endSession } from '../src/services/api';

// #482 (HU-32): each role and kind of session sees only its screens, and a
// screen of the other kind of session goes to the login that opens it. Each
// page is replaced by its name, so the test sees which one is shown and makes
// no request to the API. The logins show what they receive from the screen
// that sent the account there.
jest.mock('../src/pages/Home', () => ({ __esModule: true, default: () => 'Page Home' }));
jest.mock('../src/pages/Zones', () => ({ __esModule: true, default: () => 'Page Zones' }));
jest.mock('../src/pages/Profile', () => ({ __esModule: true, default: () => 'Page Profile' }));
jest.mock('../src/pages/Register', () => ({ __esModule: true, default: () => 'Page Register' }));
jest.mock('../src/pages/VehicleList', () => ({ __esModule: true, default: () => 'Page VehicleList' }));
jest.mock('../src/pages/Reservations', () => ({ __esModule: true, default: () => 'Page Reservations' }));
jest.mock('../src/pages/AdminZones', () => ({ __esModule: true, default: () => 'Page AdminZones' }));
jest.mock('../src/pages/AdminUsers', () => ({ __esModule: true, default: () => 'Page AdminUsers' }));
jest.mock('../src/pages/AdminParkingRequests', () => ({ __esModule: true, default: () => 'Page AdminParkingRequests' }));
jest.mock('../src/pages/AdminPqrs', () => ({ __esModule: true, default: () => 'Page AdminPqrs' }));
jest.mock('../src/pages/MyParking', () => ({ __esModule: true, default: () => 'Page MyParking' }));
// #487: the pages of one zone say which zone they opened, and the edit form
// whose form it is
jest.mock('../src/pages/MyParkingZone', () => {
    const { useParams } = jest.requireActual('react-router-dom');
    return {
        __esModule: true,
        default: function MyParkingZonePage() {
            return `Page MyParkingZone ${useParams().id}`;
        },
    };
});
jest.mock('../src/pages/EditZone', () => {
    const { useParams } = jest.requireActual('react-router-dom');
    return {
        __esModule: true,
        default: function EditZonePage({ forZoneAdmin = false }) {
            return `Page EditZone ${forZoneAdmin ? 'of a zone administrator' : 'of the super admin'} ${useParams().id}`;
        },
    };
});
jest.mock('../src/pages/ParkingRequest', () => ({ __esModule: true, default: () => 'Page ParkingRequest' }));
jest.mock('../src/pages/Pqrs', () => ({ __esModule: true, default: () => 'Page Pqrs' }));
jest.mock('../src/pages/ZoneInvitations', () => ({ __esModule: true, default: () => 'Page ZoneInvitations' }));
jest.mock('../src/pages/Login', () => {
    const { useLocation: useRouterLocation } = jest.requireActual('react-router-dom');
    return {
        __esModule: true,
        default: function LoginPage() {
            const { state } = useRouterLocation();
            return `Page Login ${JSON.stringify(state ?? null)}`;
        },
    };
});
jest.mock('../src/pages/AdminLogin', () => {
    const { useLocation: useRouterLocation } = jest.requireActual('react-router-dom');
    return {
        __esModule: true,
        default: function AdminLoginPage() {
            const { state } = useRouterLocation();
            return `Page AdminLogin ${JSON.stringify(state ?? null)}`;
        },
    };
});

// The screens of an administrator session ask the API for the current role (DEF-010)
jest.mock('../src/services/userService', () => ({
    getProfile: jest.fn(),
}));
jest.mock('../src/services/api', () => ({
    __esModule: true,
    default: {},
    endSession: jest.fn(),
}));
// #491: the reviews of the zone are not part of these tests
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn(() => new Promise(() => {})), replyToReview: jest.fn() }));

const USER = { id: 'user-1', fullName: 'Laura Gómez', email: 'laura@example.com', role: 'user', session: 'user' };
const ZONE_ADMIN_USER = { id: 'zone-admin-1', fullName: 'Pedro Ruiz', email: 'pedro@example.com', role: 'zone_admin', session: 'user' };
const ZONE_ADMIN = { ...ZONE_ADMIN_USER, session: 'admin' };
const ADMIN = { id: 'admin-1', fullName: 'Administrador PARKEA', email: 'admin@example.com', role: 'admin', session: 'admin' };
// #481: sessions saved before it have no `session`
const OLD_ADMIN = { id: 'admin-1', fullName: 'Administrador PARKEA', role: 'admin' };
const OLD_USER = { id: 'user-1', fullName: 'Laura Gómez', role: 'user' };

// Shows the address the router ended on
function CurrentPath() {
    const location = useLocation();
    return <output aria-label="Dirección">{location.pathname}</output>;
}

function renderAt(path, user) {
    localStorage.clear();
    if (user) {
        localStorage.setItem('token', 'a-token');
        localStorage.setItem('user', JSON.stringify({ ...user, termsAccepted: true }));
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

const currentPath = () => screen.getByRole('status', { name: 'Dirección' });

beforeEach(() => {
    getProfile.mockReset();
    // The role the API has for the account of the session
    getProfile.mockImplementation(() => {
        const saved = JSON.parse(localStorage.getItem('user'));
        return Promise.resolve({ data: { user: { id: saved.id, role: saved.role, session: saved.session } } });
    });
    endSession.mockReset();
});

const USER_SCREENS = [
    ['/vehicles', 'VehicleList'],
    ['/reservations', 'Reservations'],
    // HU-33: "Registrar mi parqueadero"
    ['/parking-request', 'ParkingRequest'],
    ['/pqrs', 'Pqrs'],
    // HU-38 (#494): "Mis invitaciones"
    ['/zone-invitations', 'ZoneInvitations'],
];
const ADMIN_SCREENS = [
    ['/admin/zones', 'AdminZones'],
    ['/admin/users', 'AdminUsers'],
    // #485: only the super admin answers the requests (HU-32 AC-09)
    ['/admin/parking-requests', 'AdminParkingRequests'],
    ['/admin/pqrs', 'AdminPqrs'],
];

describe('A user (#482)', () => {
    test.each(USER_SCREENS)('opens %s', async (path, page) => {
        // Act
        renderAt(path, USER);

        // Assert
        expect(await screen.findByText(`Page ${page}`)).toBeInTheDocument();
    });

    test.each([
        ...ADMIN_SCREENS,
        ['/my-parking', 'MyParking'],
        ['/my-parking/zones/zone-1', 'MyParkingZone'],
        ['/my-parking/zones/zone-1/edit', 'EditZone'],
    ])('on %s goes to the home page', async (path, page) => {
        // Act
        renderAt(path, USER);

        // Assert
        expect(await screen.findByText('Page Home')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/$/);
        expect(screen.queryByText(`Page ${page}`)).not.toBeInTheDocument();
    });

    test.each(['/login', '/admin/login', '/register'])('on %s goes to the home page', async (path) => {
        // Act
        renderAt(path, USER);

        // Assert
        expect(await screen.findByText('Page Home')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/$/);
    });

    test('with a session saved before #481 still sees the screens of a user', async () => {
        // Act
        renderAt('/reservations', OLD_USER);

        // Assert
        expect(await screen.findByText('Page Reservations')).toBeInTheDocument();
    });
});

describe('A zone administrator with a user session (#482)', () => {
    test.each([...USER_SCREENS, ['/zones', 'Zones'], ['/', 'Home'], ['/profile', 'Profile']])('opens %s like a user', async (path, page) => {
        // Act
        renderAt(path, ZONE_ADMIN_USER);

        // Assert
        expect(await screen.findByText(`Page ${page}`)).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(path);
    });

    // #487: also from the page of one of its zones and its edit form
    test.each(['/my-parking', '/my-parking/zones/zone-1', '/my-parking/zones/zone-1/edit'])(
        'on %s goes to the login of administrators, which brings it back',
        async (path) => {
            // Act
            renderAt(path, ZONE_ADMIN_USER);

            // Assert
            expect(await screen.findByText(`Page AdminLogin ${JSON.stringify({ from: path, email: 'pedro@example.com' })}`)).toBeInTheDocument();
            expect(currentPath()).toHaveTextContent(/^\/admin\/login$/);
        },
    );

    test('opens the login of administrators to change its session', async () => {
        // Act
        renderAt('/admin/login', ZONE_ADMIN_USER);

        // Assert
        expect(await screen.findByText('Page AdminLogin null')).toBeInTheDocument();
    });

    test('on the login of users goes to the home page: it already has that session', async () => {
        // Act
        renderAt('/login', ZONE_ADMIN_USER);

        // Assert
        expect(await screen.findByText('Page Home')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/$/);
    });

    // The admin panel is of the super admin: no login opens it for this account
    test.each(ADMIN_SCREENS)('on %s goes to the home page', async (path, page) => {
        // Act
        renderAt(path, ZONE_ADMIN_USER);

        // Assert
        expect(await screen.findByText('Page Home')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/$/);
        expect(screen.queryByText(`Page ${page}`)).not.toBeInTheDocument();
    });

    test('a user session does not ask the API for the role of an administrator', async () => {
        // Act
        renderAt('/reservations', ZONE_ADMIN_USER);

        // Assert
        expect(await screen.findByText('Page Reservations')).toBeInTheDocument();
        expect(getProfile).not.toHaveBeenCalled();
    });
});

describe('A zone administrator with an administrator session (#482)', () => {
    test('opens "Mi parqueadero"', async () => {
        // Act
        renderAt('/my-parking', ZONE_ADMIN);

        // Assert
        expect(await screen.findByText('Page MyParking')).toBeInTheDocument();
    });

    // #487 (HU-34)
    test.each([
        ['/my-parking/zones/zone-1', 'Page MyParkingZone zone-1'],
        ['/my-parking/zones/zone-1/edit', 'Page EditZone of a zone administrator zone-1'],
    ])('opens %s', async (path, page) => {
        // Act
        renderAt(path, ZONE_ADMIN);

        // Assert
        expect(await screen.findByText(page)).toBeInTheDocument();
    });

    test('the form of the super admin sends it to "Mi parqueadero"', async () => {
        // Act
        renderAt('/admin/zones/zone-1/edit', ZONE_ADMIN);

        // Assert
        expect(await screen.findByText('Page MyParking')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/my-parking$/);
    });

    test('opens its profile', async () => {
        // Act
        renderAt('/profile', ZONE_ADMIN);

        // Assert
        expect(await screen.findByText('Page Profile')).toBeInTheDocument();
    });

    test.each([
        ['/vehicles', 'VehicleList'],
        ['/reservations?status=Active', 'Reservations'],
    ])('on %s goes to the login of users, which brings it back', async (path, page) => {
        // Act
        renderAt(path, ZONE_ADMIN);

        // Assert
        expect(await screen.findByText(`Page Login ${JSON.stringify({ from: path, email: 'pedro@example.com' })}`)).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/login$/);
        expect(screen.queryByText(`Page ${page}`)).not.toBeInTheDocument();
    });

    test('opens the login of users to change its session', async () => {
        // Act
        renderAt('/login', ZONE_ADMIN);

        // Assert
        expect(await screen.findByText('Page Login null')).toBeInTheDocument();
    });

    test.each([
        ...ADMIN_SCREENS,
        ['/zones', 'Zones'],
        ['/admin/login', 'AdminLogin'],
        ['/register', 'Register'],
        ['/admin/dashboard', 'Home'],
    ])('on %s goes to "Mi parqueadero"', async (path, page) => {
        // Act
        renderAt(path, ZONE_ADMIN);

        // Assert
        expect(await screen.findByText('Page MyParking')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/my-parking$/);
        expect(screen.queryByText(new RegExp(`^Page ${page}`))).not.toBeInTheDocument();
    });

    // DEF-010 for the zone administrator: the role is read from the API
    test('"Mi parqueadero" ends the session when the API says the account is no longer a zone administrator', async () => {
        // Arrange
        getProfile.mockResolvedValue({ data: { user: { id: ZONE_ADMIN.id, role: 'user', session: 'admin' } } });

        // Act
        renderAt('/my-parking', ZONE_ADMIN);

        // Assert
        await waitFor(() => expect(endSession).toHaveBeenCalledWith('roleChanged'));
    });

    test('"Mi parqueadero" keeps the session while the role is the same', async () => {
        // Act
        renderAt('/my-parking', ZONE_ADMIN);

        // Assert
        expect(await screen.findByText('Page MyParking')).toBeInTheDocument();
        await waitFor(() => expect(getProfile).toHaveBeenCalled());
        await act(async () => {
            await getProfile.mock.results[0].value;
        });
        expect(endSession).not.toHaveBeenCalled();
    });
});

describe('The super admin (#482)', () => {
    test.each(ADMIN_SCREENS)('opens %s', async (path, page) => {
        // Act
        renderAt(path, ADMIN);

        // Assert
        expect(await screen.findByText(`Page ${page}`)).toBeInTheDocument();
    });

    test('edits a zone with the form of the super admin (#487)', async () => {
        // Act
        renderAt('/admin/zones/zone-1/edit', ADMIN);

        // Assert
        expect(await screen.findByText('Page EditZone of the super admin zone-1')).toBeInTheDocument();
    });

    // No login opens these for the super admin (#481)
    test.each([
        ...USER_SCREENS,
        ['/my-parking', 'MyParking'],
        ['/my-parking/zones/zone-1', 'MyParkingZone'],
        ['/my-parking/zones/zone-1/edit', 'EditZone'],
        ['/login', 'Login'],
        ['/admin/login', 'AdminLogin'],
    ])(
        'on %s goes to its dashboard',
        async (path, page) => {
            // Act
            renderAt(path, ADMIN);

            // Assert
            expect(await screen.findByText('Page Home')).toBeInTheDocument();
            expect(currentPath()).toHaveTextContent(/^\/admin\/dashboard$/);
            expect(screen.queryByText(new RegExp(`^Page ${page}`))).not.toBeInTheDocument();
        },
    );

    test('on the zones list goes to its own list of zones', async () => {
        // Act
        renderAt('/zones', ADMIN);

        // Assert
        expect(await screen.findByText('Page AdminZones')).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/admin\/zones$/);
    });

    test('with a session saved before #481 still sees the admin panel', async () => {
        // Act
        renderAt('/admin/zones', OLD_ADMIN);

        // Assert
        expect(await screen.findByText('Page AdminZones')).toBeInTheDocument();
    });

    test('an admin screen ends the session when the API says the account is no longer the super admin', async () => {
        // Arrange
        getProfile.mockResolvedValue({ data: { user: { id: ADMIN.id, role: 'zone_admin', session: 'admin' } } });

        // Act
        renderAt('/admin/zones', ADMIN);

        // Assert
        await waitFor(() => expect(endSession).toHaveBeenCalledWith('roleChanged'));
    });
});

describe('A visitor (#482)', () => {
    test.each(USER_SCREENS)('on %s goes to the login of users, which brings it back', async (path) => {
        // Act
        renderAt(path, null);

        // Assert
        expect(await screen.findByText(`Page Login ${JSON.stringify({ from: path })}`)).toBeInTheDocument();
        expect(currentPath()).toHaveTextContent(/^\/login$/);
    });

    test.each([...ADMIN_SCREENS, ['/admin/dashboard'], ['/my-parking'], ['/my-parking/zones/zone-1'], ['/my-parking/zones/zone-1/edit']])(
        'on %s goes to the login of administrators, which brings it back',
        async (path) => {
            // Act
            renderAt(path, null);

            // Assert
            expect(await screen.findByText(`Page AdminLogin ${JSON.stringify({ from: path })}`)).toBeInTheDocument();
            expect(currentPath()).toHaveTextContent(/^\/admin\/login$/);
        },
    );

    test('on its profile goes to the login of users', async () => {
        // Act
        renderAt('/profile', null);

        // Assert
        expect(await screen.findByText(`Page Login ${JSON.stringify({ from: '/profile' })}`)).toBeInTheDocument();
    });

    test.each([['/login', 'Login'], ['/admin/login', 'AdminLogin']])('opens %s', async (path, page) => {
        // Act
        renderAt(path, null);

        // Assert
        expect(await screen.findByText(`Page ${page} null`)).toBeInTheDocument();
    });
});
