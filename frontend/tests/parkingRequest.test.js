import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ParkingRequest from '../src/pages/ParkingRequest';
import { AuthProvider } from '../src/context/AuthContext';
import { getMyZoneRequests, sendZoneRequest } from '../src/services/zoneRequestService';
import { getProfile } from '../src/services/userService';
import { translateError } from '../src/utils/errorMessages';
import { PHONE_RULE_MESSAGE } from '../src/utils/personRules';
import { REQUIRED_MESSAGE } from '../src/utils/validators';
import { REQUEST_MESSAGES } from '../src/utils/zoneRequest';

// The screen does not call the real API
jest.mock('../src/services/zoneRequestService', () => ({ getMyZoneRequests: jest.fn(), sendZoneRequest: jest.fn() }));
jest.mock('../src/services/userService', () => ({ getProfile: jest.fn() }));

// HU-33: "Registrar mi parqueadero" (/parking-request). The rules of the form
// are tested in zoneRequestRules.test.js; here, what the user sees and does.

const USER = { id: 'user-1', fullName: 'Laura Gómez', email: 'laura@test.co', role: 'user', session: 'user', termsAccepted: true };

const request = (changes = {}) => ({
    id: 'r-1',
    userId: USER.id,
    name: 'Parqueadero La 30',
    address: 'Calle 30 # 8-12',
    latitude: '4.8133000',
    longitude: '-75.6961000',
    open24h: true,
    contactPhone: '3001234567',
    nit: null,
    description: 'Cubierto.',
    status: 'Pending',
    rejectionReason: null,
    reviewedAt: null,
    zoneId: null,
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 20, hourlyRate: 3000 }],
    schedule: [],
    created_at: '2026-12-12T15:30:00.000Z',
    updated_at: '2026-12-12T15:30:00.000Z',
    ...changes,
});
const REJECTED = request({ id: 'r-0', status: 'Rejected', rejectionReason: 'La dirección no coincide con la ubicación del mapa.', reviewedAt: '2026-12-12T16:00:00.000Z' });
const APPROVED = request({ id: 'r-2', status: 'Approved', zoneId: 'zone-9', reviewedAt: '2026-12-12T16:00:00.000Z' });

const answer = (requests) => ({ data: { requests } });
// The dates of es-CO have non-breaking spaces
const read = (text) => text.replace(/\s/g, ' ');
const apiError = (status, data) => Object.assign(new Error('Request failed'), { response: { status, data } });

// Shows where "Ir a Mi parqueadero" went, with the email it carries
function Where() {
    const location = useLocation();
    return <p data-testid="where">{`${location.pathname} ${location.state?.email ?? ''}`}</p>;
}

function renderScreen({ requests = [], phone = '3001112233', role = 'user', profileFails = false, user = userEvent.setup({ delay: null }) } = {}) {
    getMyZoneRequests.mockResolvedValue(answer(requests));
    if (profileFails) getProfile.mockRejectedValue(apiError(500, { code: 'INTERNAL_ERROR' }));
    else getProfile.mockResolvedValue({ data: { user: { ...USER, phone, role } } });
    render(
        <MemoryRouter initialEntries={['/parking-request']}>
            <AuthProvider>
                <Routes>
                    <Route path="/parking-request" element={<ParkingRequest />} />
                    <Route path="/admin/login" element={<p>Inicio de sesión de administradores</p>} />
                </Routes>
                <Where />
            </AuthProvider>
        </MemoryRouter>,
    );
    return user;
}

// Fills what the first request needs, besides the phone that is already there
async function fillRequest(user, { name = 'Parqueadero La 30' } = {}) {
    await user.type(screen.getByLabelText(/^Nombre del parqueadero/), name);
    await user.type(screen.getByLabelText(/^Dirección/), 'Calle 30 # 8-12');
    await user.click(screen.getByRole('checkbox', { name: 'Carro' }));
    await user.type(screen.getByLabelText(/^Cupos de carros/), '20');
    await user.type(screen.getByLabelText(/^Tarifa por hora de carros/), '3000');
    fireEvent.change(screen.getByLabelText(/^Latitud/), { target: { value: '4.8133' } });
    fireEvent.change(screen.getByLabelText(/^Longitud/), { target: { value: '-75.6961' } });
    await user.click(screen.getByRole('radio', { name: /Abierta 24 horas/ }));
    await user.type(screen.getByLabelText(/^Descripción/), 'Cubierto, con vigilancia.');
}

const send = () => screen.getByRole('button', { name: /^(Enviar solicitud|Enviando…)$/ });
const cards = () => within(screen.getByRole('region', { name: 'Mi solicitud' })).getAllByRole('listitem');

beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify(USER));
});

describe('The first request (AC-01, AC-02)', () => {
    test('the form opens at once and asks for every field; only the phone and the NIT are optional', async () => {
        // Act
        renderScreen();

        // Assert
        expect(await screen.findByRole('heading', { name: 'Datos del parqueadero' })).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Mi solicitud' })).not.toBeInTheDocument();
        for (const label of [/^Nombre del parqueadero \*/, /^Dirección \*/, /^Descripción \*/, /^Latitud \*/, /^Longitud \*/]) {
            expect(screen.getByLabelText(label)).toBeInTheDocument();
        }
        expect(screen.getByLabelText('Teléfono del parqueadero (opcional)')).toBeInTheDocument();
        // The NIT can be written with its dots and hyphen also on a phone
        expect(screen.getByLabelText('NIT o RUT (opcional)')).not.toHaveAttribute('inputmode');
        expect(screen.getByRole('group', { name: /Tipos de vehículo/ })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Horario personalizado/ })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
    });

    test('the phone starts with the one of the account, and can be changed or deleted', async () => {
        // Arrange
        const user = renderScreen({ phone: '3001112233' });
        const phone = await screen.findByLabelText(/^Teléfono del parqueadero/);
        expect(phone).toHaveValue('3001112233');
        expect(phone).toHaveAccessibleDescription('Es público: los usuarios lo verán al reservar para llamarte. Empieza con el teléfono de tu cuenta; puedes cambiarlo o borrarlo.');

        // Act: changed, then deleted
        await user.clear(phone);
        await user.type(phone, '320 987 6543');
        expect(phone).toHaveValue('320 987 6543');
        await user.clear(phone);
        await fillRequest(user);
        sendZoneRequest.mockResolvedValue({ data: { request: request() } });
        getMyZoneRequests.mockResolvedValue(answer([request({ contactPhone: null })]));
        await user.click(send());

        // Assert: no phone is sent as null
        await waitFor(() => expect(sendZoneRequest).toHaveBeenCalledTimes(1));
        expect(sendZoneRequest.mock.calls[0][0].contactPhone).toBeNull();
    });

    test('a changed phone is sent with its 10 digits', async () => {
        // Arrange
        const user = renderScreen();
        const phone = await screen.findByLabelText(/^Teléfono del parqueadero/);
        await user.clear(phone);
        await user.type(phone, '320 987-6543');
        await fillRequest(user);
        sendZoneRequest.mockResolvedValue({ data: { request: request() } });

        // Act
        await user.click(send());

        // Assert
        await waitFor(() => expect(sendZoneRequest).toHaveBeenCalledTimes(1));
        expect(sendZoneRequest.mock.calls[0][0].contactPhone).toBe('3209876543');
    });

    test('an account without a valid phone starts with it, and the form says to fix it before sending', async () => {
        // Arrange: a phone saved before the rule of 10 digits
        const user = renderScreen({ phone: '3101234' });
        expect(await screen.findByLabelText(/^Teléfono del parqueadero/)).toHaveValue('3101234');
        await fillRequest(user);

        // Act
        await user.click(send());

        // Assert
        expect(await screen.findByText(PHONE_RULE_MESSAGE)).toBeInTheDocument();
        expect(screen.getByLabelText(/^Teléfono del parqueadero/)).toHaveFocus();
        expect(sendZoneRequest).not.toHaveBeenCalled();
    });

    test('without the profile the phone starts empty and the form still opens', async () => {
        // Act
        renderScreen({ profileFails: true });

        // Assert
        expect(await screen.findByLabelText(/^Teléfono del parqueadero/)).toHaveValue('');
        expect(screen.queryByText(/No pudimos cargar tu solicitud/)).not.toBeInTheDocument();
    });

    test('a valid request is sent once, and "Mi solicitud" shows it Pending with the focus on its title', async () => {
        // Arrange
        const user = renderScreen();
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);
        await user.type(screen.getByLabelText(/^NIT o RUT/), '900.123.456-8');
        let finish;
        sendZoneRequest.mockReturnValue(new Promise((resolve) => { finish = resolve; }));

        // Act: a second click while it waits sends nothing
        await user.click(send());
        expect(send()).toHaveTextContent('Enviando…');
        expect(send()).toHaveAttribute('aria-disabled', 'true');
        await user.click(send());
        getMyZoneRequests.mockResolvedValue(answer([request()]));
        await act(async () => finish({ data: { request: request() } }));

        // Assert
        expect(sendZoneRequest).toHaveBeenCalledTimes(1);
        expect(sendZoneRequest).toHaveBeenCalledWith({
            name: 'Parqueadero La 30',
            address: 'Calle 30 # 8-12',
            vehicleTypes: [{ vehicleType: 'car', totalSlots: 20, hourlyRate: 3000 }],
            latitude: 4.8133,
            longitude: -75.6961,
            open24h: true,
            contactPhone: '3001112233',
            nit: '900.123.456-8',
            description: 'Cubierto, con vigilancia.',
        });
        const title = await screen.findByRole('heading', { name: 'Mi solicitud' });
        await waitFor(() => expect(title).toHaveFocus());
        expect(screen.getAllByText('Tu solicitud fue enviada.')).toHaveLength(2);
        expect(screen.getAllByRole('status').some((status) => status.textContent === 'Tu solicitud fue enviada.')).toBe(true);
        expect(cards()).toHaveLength(1);
        expect(within(cards()[0]).getByText('Pendiente')).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Datos del parqueadero' })).not.toBeInTheDocument();
    });
});

describe('The errors (AC-02, AC-03)', () => {
    test('the errors of the form show under their fields, with the focus on the first one, and nothing is sent', async () => {
        // Arrange
        const user = renderScreen();
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await user.type(screen.getByLabelText(/^NIT o RUT/), '900123456-7');

        // Act
        await user.click(send());

        // Assert
        expect(screen.getByLabelText(/^Nombre del parqueadero/)).toHaveFocus();
        expect(screen.getByLabelText(/^NIT o RUT/)).toHaveAccessibleDescription(REQUEST_MESSAGES.nit);
        expect(screen.getByLabelText(/^Descripción/)).toHaveAccessibleDescription(`${REQUIRED_MESSAGE} 0 de 500 caracteres`);
        expect(sendZoneRequest).not.toHaveBeenCalled();
    });

    test('the errors of the API go under their fields, with the focus on the first one on screen', async () => {
        // Arrange
        const user = renderScreen();
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);
        sendZoneRequest.mockRejectedValue(apiError(400, {
            code: 'VALIDATION_ERROR',
            errors: [
                { path: 'description', msg: 'description contains a word that is not allowed' },
                { path: 'nit', msg: 'nit must be a NIT or RUT with its check digit, like 900123456-8' },
            ],
        }));

        // Act
        await user.click(send());

        // Assert: the NIT is before the description
        await waitFor(() => expect(screen.getByLabelText(/^NIT o RUT/)).toHaveFocus());
        expect(screen.getByLabelText(/^NIT o RUT/)).toHaveAccessibleDescription(REQUEST_MESSAGES.nit);
        expect(screen.getByLabelText(/^Descripción/)).toHaveAccessibleDescription(`${REQUEST_MESSAGES.descriptionWords} 25 de 500 caracteres`);
        expect(send()).toHaveTextContent('Enviar solicitud');
    });

    test('a taken name goes under the name', async () => {
        // Arrange
        const user = renderScreen();
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user, { name: 'Centro' });
        sendZoneRequest.mockRejectedValue(apiError(409, { code: 'ZONE_NAME_TAKEN', message: 'A zone with this name already exists' }));

        // Act
        await user.click(send());

        // Assert
        const name = screen.getByLabelText(/^Nombre del parqueadero/);
        await waitFor(() => expect(name).toHaveFocus());
        expect(name).toHaveAccessibleDescription(translateError('ZONE_NAME_TAKEN'));
    });

    test('too many tries show one message on top, with the focus on it', async () => {
        // Arrange
        const user = renderScreen();
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);
        sendZoneRequest.mockRejectedValue(apiError(429, { code: 'TOO_MANY_REQUESTS' }));

        // Act
        await user.click(send());

        // Assert
        const alert = await screen.findByText(translateError('TOO_MANY_REQUESTS'));
        await waitFor(() => expect(alert).toHaveFocus());
    });

    test('a request sent meanwhile in another tab: the list shows it Pending and the form closes', async () => {
        // Arrange
        const user = renderScreen();
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);
        sendZoneRequest.mockRejectedValue(apiError(409, { code: 'ZONE_REQUEST_PENDING' }));
        getMyZoneRequests.mockResolvedValue(answer([request()]));

        // Act
        await user.click(send());

        // Assert
        const title = await screen.findByRole('heading', { name: 'Mi solicitud' });
        await waitFor(() => expect(title).toHaveFocus());
        expect(screen.getAllByText(`${translateError('ZONE_REQUEST_PENDING')}.`)).toHaveLength(2);
        expect(screen.queryByRole('heading', { name: 'Datos del parqueadero' })).not.toBeInTheDocument();
        expect(getMyZoneRequests).toHaveBeenCalledTimes(2);
    });

    test('if the requests cannot be read, it says so and "Reintentar" reads them again', async () => {
        // Arrange
        getMyZoneRequests.mockRejectedValueOnce(apiError(500, { code: 'INTERNAL_ERROR' }));
        const user = userEvent.setup({ delay: null });
        getProfile.mockResolvedValue({ data: { user: { ...USER, phone: '3001112233' } } });
        render(
            <MemoryRouter initialEntries={['/parking-request']}>
                <AuthProvider>
                    <ParkingRequest />
                </AuthProvider>
            </MemoryRouter>,
        );
        expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar tus solicitudes. Intenta de nuevo.');
        expect(screen.queryByRole('heading', { name: 'Datos del parqueadero' })).not.toBeInTheDocument();
        getMyZoneRequests.mockResolvedValue(answer([REJECTED]));

        // Act
        await user.click(screen.getByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(await screen.findByRole('heading', { name: 'Mi solicitud' })).toBeInTheDocument();
        expect(screen.queryByText(/No pudimos cargar tus solicitudes/)).not.toBeInTheDocument();
    });

    test('without an answer of the API it says that the server did not answer', async () => {
        // Act
        getMyZoneRequests.mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }));
        getProfile.mockResolvedValue({ data: { user: { ...USER, phone: '3001112233' } } });
        render(<MemoryRouter><AuthProvider><ParkingRequest /></AuthProvider></MemoryRouter>);

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(`No pudimos cargar tus solicitudes. ${translateError(undefined)}.`);
    });

    test('a request sent, and then the list cannot be read: the form closes and "Reintentar" shows it', async () => {
        // Arrange
        const user = renderScreen();
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);
        sendZoneRequest.mockResolvedValue({ data: { request: request() } });
        getMyZoneRequests.mockRejectedValueOnce(apiError(500, { code: 'INTERNAL_ERROR' }));

        // Act
        await user.click(send());

        // Assert: what was sent is not sent again from a form still open, and
        // the screen says that it was sent, not only the error
        expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar tus solicitudes.');
        expect(screen.getAllByText('Tu solicitud fue enviada.').filter((p) => p.getAttribute('role') !== 'status')).toHaveLength(1);
        expect(screen.queryByRole('heading', { name: 'Datos del parqueadero' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Enviando/ })).not.toBeInTheDocument();
        expect(screen.getAllByRole('status').some((status) => status.textContent === 'Tu solicitud fue enviada.')).toBe(true);
        getMyZoneRequests.mockResolvedValue(answer([request()]));
        await user.click(screen.getByRole('button', { name: 'Reintentar' }));
        const title = await screen.findByRole('heading', { name: 'Mi solicitud' });
        await waitFor(() => expect(title).toHaveFocus());
        expect(cards()).toHaveLength(1);
        expect(sendZoneRequest).toHaveBeenCalledTimes(1);
    });
});

describe('"Mi solicitud" (AC-04)', () => {
    test('a Pending request says that it is being reviewed, and no form opens', async () => {
        // Act: sent at 9:30 p. m. of December 12 in Colombia, already the 13th in UTC
        renderScreen({ requests: [request({ created_at: '2026-12-13T02:30:00.000Z' })] });

        // Assert
        await screen.findByRole('heading', { name: 'Mi solicitud' });
        const card = cards()[0];
        expect(within(card).getByRole('heading', { name: 'Parqueadero La 30' })).toBeInTheDocument();
        expect(within(card).getByText('Pendiente').closest('span')).toHaveClass('bg-warning-soft');
        expect(within(card).getByText(/la está revisando/)).toBeInTheDocument();
        expect(screen.getByText('Podrás enviar otra solicitud cuando esta tenga respuesta.')).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Datos del parqueadero' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /solicitud|parqueadero/ })).not.toBeInTheDocument();
    });

    test('the day it was sent is the day of Colombia, also on a computer in UTC', async () => {
        // Arrange: a date without its own time zone reads as on a computer in
        // UTC, like the CI, so it would show the 13th even where the tests run
        // in Colombia
        const toLocaleDateString = Date.prototype.toLocaleDateString;
        const inUtc = jest.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (locale, options = {}) {
            return toLocaleDateString.call(this, locale, { ...options, timeZone: options.timeZone ?? 'UTC' });
        });
        try {
            // Act: sent at 9:30 p. m. of December 12 in Colombia, already the 13th in UTC
            renderScreen({ requests: [request({ created_at: '2026-12-13T02:30:00.000Z' })] });

            // Assert
            const card = (await screen.findAllByRole('listitem'))[0];
            expect(read(within(card).getByText(/^Enviada el/).textContent)).toBe('Enviada el 12 de dic de 2026');
        } finally {
            inUtc.mockRestore();
        }
    });

    test('a Rejected request shows its reason, and a new one starts with its data', async () => {
        // Arrange
        const user = renderScreen({ requests: [REJECTED] });
        const card = (await screen.findAllByRole('listitem'))[0];
        expect(within(card).getByText('Rechazada').closest('span')).toHaveClass('bg-danger-soft');
        expect(within(card).getByText('Motivo del rechazo')).toBeInTheDocument();
        expect(within(card).getByText(REJECTED.rejectionReason)).toBeInTheDocument();

        // Act
        await user.click(screen.getByRole('button', { name: 'Enviar una nueva solicitud' }));

        // Assert: the form starts with that request, its own phone, with the focus on its title
        const title = screen.getByRole('heading', { name: 'Datos del parqueadero' });
        expect(title).toHaveFocus();
        expect(screen.getByLabelText(/^Nombre del parqueadero/)).toHaveValue('Parqueadero La 30');
        expect(screen.getByLabelText(/^Teléfono del parqueadero/)).toHaveValue('3001234567');
        expect(screen.getByLabelText(/^Teléfono del parqueadero/)).toHaveAccessibleDescription('Es público: los usuarios lo verán al reservar para llamarte. Puedes cambiarlo o borrarlo.');
        expect(screen.getByLabelText(/^Descripción/)).toHaveValue('Cubierto.');
        expect(screen.getByRole('checkbox', { name: 'Carro' })).toBeChecked();
    });

    test('"Cancelar" closes the form and gives the focus back to its button', async () => {
        // Arrange
        const user = renderScreen({ requests: [REJECTED] });
        await user.click(await screen.findByRole('button', { name: 'Enviar una nueva solicitud' }));

        // Act
        await user.click(screen.getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(screen.queryByRole('heading', { name: 'Datos del parqueadero' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Enviar una nueva solicitud' })).toHaveFocus();
    });

    test('a new request after a rejection is sent, and the list shows both', async () => {
        // Arrange
        const user = renderScreen({ requests: [REJECTED] });
        await user.click(await screen.findByRole('button', { name: 'Enviar una nueva solicitud' }));
        await user.clear(screen.getByLabelText(/^Dirección/));
        await user.type(screen.getByLabelText(/^Dirección/), 'Calle 30 # 8-14');
        sendZoneRequest.mockResolvedValue({ data: { request: request() } });
        getMyZoneRequests.mockResolvedValue(answer([request({ address: 'Calle 30 # 8-14' }), REJECTED]));

        // Act
        await user.click(send());

        // Assert
        await waitFor(() => expect(cards()).toHaveLength(2));
        expect(sendZoneRequest.mock.calls[0][0]).toMatchObject({ address: 'Calle 30 # 8-14', contactPhone: '3001234567', nit: null });
        expect(cards().map((card) => within(card).getByText(/Pendiente|Rechazada/).textContent)).toEqual(['Pendiente', 'Rechazada']);
    });

    test('while the list is read again after sending, it says "Cargando…" instead of the old list', async () => {
        // Arrange
        const user = renderScreen({ requests: [REJECTED] });
        await user.click(await screen.findByRole('button', { name: 'Enviar una nueva solicitud' }));
        sendZoneRequest.mockResolvedValue({ data: { request: request() } });
        let finish;
        getMyZoneRequests.mockReturnValue(new Promise((resolve) => { finish = resolve; }));

        // Act
        await user.click(send());

        // Assert
        expect(await screen.findByText('Cargando…')).toBeInTheDocument();
        expect(screen.queryByText('Rechazada')).not.toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Datos del parqueadero' })).not.toBeInTheDocument();
        await act(async () => finish(answer([request(), REJECTED])));
        expect(cards()).toHaveLength(2);
        expect(screen.queryByText('Cargando…')).not.toBeInTheDocument();
    });

    test('an Approved request leads a zone administrator to "Mi parqueadero", and another parking lot can be asked for', async () => {
        // Arrange
        const user = renderScreen({ requests: [APPROVED, REJECTED], role: 'zone_admin' });
        const card = (await screen.findAllByRole('listitem'))[0];
        expect(within(card).getByText('Aprobada').closest('span')).toHaveClass('bg-parkea-50');
        expect(within(card).getByText('Tu solicitud fue aprobada. Gestiona tu parqueadero desde el inicio de sesión de administradores.')).toBeInTheDocument();

        // Act: another request starts empty, with the phone of the account
        await user.click(screen.getByRole('button', { name: 'Registrar otro parqueadero' }));
        expect(screen.getByLabelText(/^Nombre del parqueadero/)).toHaveValue('');
        expect(screen.getByLabelText(/^Teléfono del parqueadero/)).toHaveValue('3001112233');
        await user.click(within(card).getByRole('link', { name: 'Ir a Mi parqueadero' }));

        // Assert: the login of administrators, with the email of the account
        expect(screen.getByTestId('where')).toHaveTextContent(`/admin/login ${USER.email}`);
    });

    test('an account that is no longer a zone administrator sees it Approved, without the link (HU-32)', async () => {
        // Act: the role was changed back to user after the approval
        renderScreen({ requests: [APPROVED], role: 'user' });

        // Assert
        const card = (await screen.findAllByRole('listitem'))[0];
        expect(within(card).getByText('Tu solicitud fue aprobada.')).toBeInTheDocument();
        expect(within(card).queryByRole('link')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Registrar otro parqueadero' })).toBeInTheDocument();
    });
});
