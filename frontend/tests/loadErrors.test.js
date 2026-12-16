import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import api from '../src/services/api';
import { isNoResponse, loadErrorText, loadFailure } from '../src/utils/errorMessages';
import Zones from '../src/pages/Zones';
import AdminZones from '../src/pages/AdminZones';
import VehicleList from '../src/pages/VehicleList';
import Reservations from '../src/pages/Reservations';
import AdminUsers from '../src/pages/AdminUsers';
import ReservationConfirmation from '../src/pages/ReservationConfirmation';
import PayReservation from '../src/pages/PayReservation';
import ReserveSpot from '../src/pages/ReserveSpot';
import Home from '../src/pages/Home';
import AdminPanel from '../src/pages/AdminPanel';
import EditVehicle from '../src/pages/EditVehicle';
import EditZone from '../src/pages/EditZone';
import Profile from '../src/pages/Profile';

// #385: a screen that could not load its data says what failed and, when the
// API did not answer (no connection, the 60-second timeout or a page of the
// hosting), that the server did not answer. Any other error keeps the text the
// screen had. Every request goes through the real services and api.js to the
// adapter below, which fails as each test asks.

let mockAuth;
jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => mockAuth }));
// #491: the reviews of the zone are not part of these tests
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn(() => new Promise(() => {})) }));

const NO_ANSWER = 'El servidor no respondió. Intenta de nuevo en unos segundos.';

// The three ways a request can fail
const FAILURES = {
    // axios gives no response: no connection or the timeout
    'no connection': (config) => ({ message: 'Network Error', code: 'ERR_NETWORK', isAxiosError: true, config }),
    // the hosting answers its own page, without a code of the API
    'a 503 page of the hosting': (config) => ({
        isAxiosError: true,
        config,
        response: { status: 503, data: '<html><body>Service Unavailable</body></html>' },
    }),
    // the API answers with its code
    'an error of the API': (config) => ({
        isAxiosError: true,
        config,
        response: { status: 500, data: { code: 'INTERNAL_ERROR', message: 'Internal server error' } },
    }),
};
const noAnswer = (failure) => failure !== 'an error of the API';

// Requests whose URL matches `fails` are rejected; the others answer `answers`
let fails;
let failure;
const answers = {
    '/zones/7': { zone: null },
    '/vehicles': { vehicles: [] },
};
const realAdapter = api.defaults.adapter;

beforeEach(() => {
    localStorage.clear();
    mockAuth = { user: { id: 1, name: 'Laura Gómez', role: 'user' }, isAuthenticated: true };
    fails = () => true;
    api.defaults.adapter = (config) =>
        fails(config.url)
            ? Promise.reject(FAILURES[failure](config))
            : Promise.resolve({ data: answers[config.url] ?? {}, status: 200, statusText: 'OK', headers: {}, config });
});

afterEach(() => {
    api.defaults.adapter = realAdapter;
});

function renderAt(path, pattern, element) {
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path={pattern} element={element} />
            </Routes>
        </MemoryRouter>,
    );
}

describe('isNoResponse, loadFailure and loadErrorText', () => {
    test.each([
        ['no response', { message: 'Network Error' }, true],
        ['a page of the hosting', { response: { status: 503, data: '<html></html>' } }, true],
        ['an answer with no body', { response: { status: 502 } }, true],
        ['nothing at all', undefined, true],
        ['an answer of the API', { response: { status: 500, data: { code: 'INTERNAL_ERROR' } } }, false],
        ['a limit of the API', { response: { status: 429, data: { code: 'TOO_MANY_REQUESTS' } } }, false],
    ])('%s', (name, error, expected) => {
        expect(isNoResponse(error)).toBe(expected);
        expect(loadFailure(error)).toBe(expected ? 'noResponse' : true);
    });

    test.each([
        ['noResponse', undefined, `No pudimos cargar las zonas. ${NO_ANSWER}`],
        ['noResponse', null, `No pudimos cargar las zonas. ${NO_ANSWER}`],
        [true, undefined, 'No pudimos cargar las zonas. Intenta de nuevo.'],
        [true, null, 'No pudimos cargar las zonas.'],
        [true, 'Vuelve más tarde.', 'No pudimos cargar las zonas. Vuelve más tarde.'],
    ])('loadErrorText with %p and retry %p', (failed, retry, text) => {
        const args = retry === undefined ? [failed] : [failed, retry];
        expect(loadErrorText('No pudimos cargar las zonas.', ...args)).toBe(text);
    });
});

// Screens with one message: its path, what it says first, and whether it says
// "Intenta de nuevo." when the API did answer
const SCREENS = [
    ['Zonas', '/zones', '/zones', <Zones />, 'No pudimos cargar las zonas.', true],
    ['Gestión de zonas', '/admin/zones', '/admin/zones', <AdminZones />, 'No pudimos cargar las zonas.', true],
    ['Mis vehículos', '/vehicles', '/vehicles', <VehicleList />, 'No pudimos cargar tus vehículos.', true],
    ['Mis reservas', '/reservations', '/reservations', <Reservations />, 'No pudimos cargar tu historial de reservas.', true],
    ['the reservation', '/reservations/9', '/reservations/:id', <ReservationConfirmation />, 'No pudimos cargar esta reserva.', false],
    ['the payment', '/reservations/9/payment', '/reservations/:id/payment', <PayReservation />, 'No pudimos cargar esta reserva.', false],
    ['Reservar cupo', '/reserve/7', '/reserve/:zoneId', <ReserveSpot />, 'No pudimos cargar esta zona.', false],
    ['Editar vehículo', '/vehicles/3/edit', '/vehicles/:id/edit', <EditVehicle />, 'No pudimos cargar los datos del vehículo.', true],
    ['Editar zona', '/admin/zones/7/edit', '/admin/zones/:id/edit', <EditZone />, 'No pudimos cargar los datos de la zona.', true],
    ['Mi perfil', '/profile', '/profile', <Profile />, 'No pudimos cargar tu perfil.', true],
];

describe.each(Object.keys(FAILURES))('with %s', (name) => {
    beforeEach(() => {
        failure = name;
    });

    test.each(SCREENS)('%s', async (title, path, pattern, element, what, retry) => {
        // Arrange
        const text = noAnswer(name) ? `${what} ${NO_ANSWER}` : `${what}${retry ? ' Intenta de nuevo.' : ''}`;

        // Act
        renderAt(path, pattern, element);

        // Assert: screen readers hear it at once
        expect((await screen.findByText(text)).closest('[role="alert"]')).not.toBeNull();
        expect(screen.getByRole('button', { name: /Reintentar/ })).toBeInTheDocument();
    });

    test('Gestión de usuarios: the users and the log of changes', async () => {
        // Arrange
        mockAuth = { user: { id: 1, name: 'Admin', role: 'admin' }, isAuthenticated: true };
        const users = noAnswer(name) ? `No pudimos cargar los usuarios. ${NO_ANSWER}` : 'No pudimos cargar los usuarios. Intenta de nuevo.';
        const logs = noAnswer(name) ? `No pudimos cargar el historial de cambios. ${NO_ANSWER}` : 'No pudimos cargar el historial de cambios.';

        // Act
        renderAt('/admin/users', '/admin/users', <AdminUsers />);

        // Assert
        expect((await screen.findByText(users)).closest('[role="alert"]')).not.toBeNull();
        expect((await screen.findByText(logs)).closest('[role="alert"]')).not.toBeNull();
    });

    test('Reservar cupo: the vehicles of the user', async () => {
        // Arrange: only the list of vehicles fails
        fails = (url) => url === '/vehicles';
        answers['/zones/7'] = {
            zone: { id: 7, name: 'Zona Centro', isActive: true, address: 'Calle 1', is24Hours: true, schedule: [], vehicleTypes: [] },
        };
        const text = noAnswer(name) ? `No pudimos cargar tus vehículos. ${NO_ANSWER}` : 'No pudimos cargar tus vehículos.';

        // Act
        renderAt('/reserve/7', '/reserve/:zoneId', <ReserveSpot />);

        // Assert
        expect((await screen.findByText(text)).closest('[role="alert"]')).not.toBeNull();
        answers['/zones/7'] = { zone: null };
    });

    test('the home of a user: its three sections', async () => {
        // Arrange
        const text = noAnswer(name) ? `No pudimos cargar tu información. ${NO_ANSWER}` : 'No pudimos cargar tu información.';

        // Act
        renderAt('/', '/', <Home />);

        // Assert
        const shown = await screen.findAllByText(text);
        expect(shown).toHaveLength(3);
        shown.forEach((element) => expect(element.closest('[role="alert"]')).not.toBeNull());
    });

    test('Mi perfil: no form without the profile, and "Reintentar" reads it again', async () => {
        // Arrange
        const user = userEvent.setup();
        renderAt('/profile', '/profile', <Profile />);
        await screen.findByText(/No pudimos cargar tu perfil/);
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
        // From now on the profile arrives only when the test says so
        let answer;
        api.defaults.adapter = (config) =>
            new Promise((resolve) => {
                answer = () =>
                    resolve({
                        data: { user: { id: 1, fullName: 'Laura Gómez', phone: '3101234567', email: 'laura@correo.test' } },
                        status: 200,
                        statusText: 'OK',
                        headers: {},
                        config,
                    });
            });

        // Act
        await user.click(screen.getByRole('button', { name: /Reintentar/ }));

        // Assert: while it reads the profile again there is no empty form
        expect(screen.getByText('Cargando perfil...')).toBeInTheDocument();
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
        await waitFor(() => expect(answer).toBeInstanceOf(Function));
        await act(async () => answer());
        expect(await screen.findByDisplayValue('Laura Gómez')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    test('the dashboard: its five sections', async () => {
        // Arrange
        mockAuth = { user: { id: 1, name: 'Admin', role: 'admin' }, isAuthenticated: true };
        const text = noAnswer(name) ? `No pudimos cargar esta información. ${NO_ANSWER}` : 'No pudimos cargar esta información.';

        // Act
        renderAt('/admin/panel', '/admin/panel', <AdminPanel />);

        // Assert
        const shown = await screen.findAllByText(text);
        expect(shown).toHaveLength(5);
        shown.forEach((element) => expect(element.closest('[role="alert"]')).not.toBeNull());
    });
});
