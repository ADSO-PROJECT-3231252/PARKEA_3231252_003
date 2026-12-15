import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ParkingRequest from '../src/pages/ParkingRequest';
import { AuthProvider } from '../src/context/AuthContext';
import { getMyRequestPhoto, getMyZoneRequests, sendZoneRequest } from '../src/services/zoneRequestService';
import { getProfile } from '../src/services/userService';
import { preparePhoto } from '../src/utils/photoResize';

// The screen does not call the real API, and jsdom cannot draw: the photo
// the browser makes is a fake
jest.mock('../src/services/zoneRequestService', () => ({ getMyZoneRequests: jest.fn(), sendZoneRequest: jest.fn(), getMyRequestPhoto: jest.fn() }));
jest.mock('../src/services/userService', () => ({ getProfile: jest.fn() }));
jest.mock('../src/utils/photoResize', () => ({
    ...jest.requireActual('../src/utils/photoResize'),
    preparePhoto: jest.fn(),
}));

// HU-35 AC-01 (#489): a request (HU-33) can carry an optional photo, which
// moves to the zone when it is approved. While it is Pending, the account
// that sent it sees it in "Mi solicitud".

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
const apiError = (status, data) => Object.assign(new Error('Request failed'), { response: { status, data } });

const PREPARED = {
    photo: 'UklGRg==',
    thumbnail: 'UklGRh==',
    contentType: 'image/webp',
    preview: 'data:image/webp;base64,UklGRh==',
    large: 'data:image/webp;base64,UklGRg==',
};
const FILE = new File(['foto'], 'entrada.jpg', { type: 'image/jpeg' });

function renderScreen({ requests = [] } = {}) {
    getMyZoneRequests.mockResolvedValue(answer(requests));
    getProfile.mockResolvedValue({ data: { user: { ...USER, phone: '3001112233' } } });
    render(
        <MemoryRouter initialEntries={['/parking-request']}>
            <AuthProvider>
                <Routes>
                    <Route path="/parking-request" element={<ParkingRequest />} />
                </Routes>
            </AuthProvider>
        </MemoryRouter>,
    );
    return userEvent.setup({ delay: null });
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

const photoField = () => screen.getByRole('group', { name: /^Foto del parqueadero/ });

beforeEach(() => {
    jest.clearAllMocks();
    localStorage.setItem('token', 'token');
    localStorage.setItem('user', JSON.stringify(USER));
    preparePhoto.mockResolvedValue(PREPARED);
});

afterEach(() => localStorage.clear());

describe('The photo of a request (HU-35 AC-01, AC-02)', () => {
    test('the form has an optional photo, and its field says "Que no se vean personas ni placas"', async () => {
        // Act
        renderScreen();
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });

        // Assert
        expect(photoField()).toHaveTextContent('Foto del parqueadero (opcional)');
        const field = within(photoField()).getByLabelText('Elegir foto');
        expect(field).toHaveAttribute('type', 'file');
        expect(field).toHaveAccessibleDescription(/^Que no se vean personas ni placas\./);
        expect(within(photoField()).queryByRole('button', { name: 'Quitar foto' })).not.toBeInTheDocument();
    });

    test('the chosen photo is seen before sending, and goes with the request', async () => {
        // Arrange
        const user = renderScreen();
        sendZoneRequest.mockResolvedValue({ data: {} });
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);

        // Act
        await user.upload(within(photoField()).getByLabelText('Elegir foto'), FILE);
        expect(await within(photoField()).findByRole('img', { name: 'Foto elegida del parqueadero' })).toHaveAttribute('src', PREPARED.preview);
        await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));

        // Assert
        expect(preparePhoto).toHaveBeenCalledWith(FILE);
        await waitFor(() => expect(sendZoneRequest).toHaveBeenCalledTimes(1));
        const body = sendZoneRequest.mock.calls[0][0];
        expect(body).toMatchObject({ name: 'Parqueadero La 30', description: 'Cubierto, con vigilancia.', photo: PREPARED.photo, thumbnail: PREPARED.thumbnail });
        expect(body).not.toHaveProperty('preview');
        expect(body).not.toHaveProperty('large');
        expect(body).not.toHaveProperty('contentType');
    });

    test('while the photo is being made, "Enviar solicitud" waits for it, so the request never goes without it', async () => {
        // Arrange: the photo is ready only when the test says so
        let ready;
        preparePhoto.mockReturnValue(new Promise((resolve) => {
            ready = resolve;
        }));
        const user = renderScreen();
        sendZoneRequest.mockResolvedValue({ data: {} });
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);
        await user.upload(within(photoField()).getByLabelText('Elegir foto'), FILE);

        // Act
        await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));

        // Assert: nothing is sent while it is made
        expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toHaveAttribute('aria-disabled', 'true');
        expect(sendZoneRequest).not.toHaveBeenCalled();

        // Act: the photo is ready, and the request is sent with it
        ready(PREPARED);
        await within(photoField()).findByRole('img', { name: 'Foto elegida del parqueadero' });
        expect(screen.getByRole('button', { name: 'Enviar solicitud' })).not.toHaveAttribute('aria-disabled');
        await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));

        // Assert
        await waitFor(() => expect(sendZoneRequest).toHaveBeenCalledTimes(1));
        expect(sendZoneRequest.mock.calls[0][0]).toMatchObject({ photo: PREPARED.photo, thumbnail: PREPARED.thumbnail });
    });

    test('without a photo the request is sent as before', async () => {
        // Arrange
        const user = renderScreen();
        sendZoneRequest.mockResolvedValue({ data: {} });
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);

        // Act
        await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));

        // Assert
        await waitFor(() => expect(sendZoneRequest).toHaveBeenCalledTimes(1));
        expect(sendZoneRequest.mock.calls[0][0]).not.toHaveProperty('photo');
        expect(sendZoneRequest.mock.calls[0][0]).not.toHaveProperty('thumbnail');
    });

    test('"Quitar foto" takes it out before sending, and the focus goes to the field', async () => {
        // Arrange
        const user = renderScreen();
        sendZoneRequest.mockResolvedValue({ data: {} });
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);
        await user.upload(within(photoField()).getByLabelText('Elegir foto'), FILE);

        // Act
        await user.click(await within(photoField()).findByRole('button', { name: 'Quitar foto' }));

        // Assert
        expect(within(photoField()).queryByRole('img')).not.toBeInTheDocument();
        expect(within(photoField()).getByLabelText('Elegir foto')).toHaveFocus();
        await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
        await waitFor(() => expect(sendZoneRequest).toHaveBeenCalledTimes(1));
        expect(sendZoneRequest.mock.calls[0][0]).not.toHaveProperty('photo');
    });

    test.each([
        ['a photo refused by the API', apiError(400, { code: 'VALIDATION_ERROR', errors: [{ path: 'photo', msg: 'photo must be a JPEG or WebP image' }] })],
        ['a small version refused by the API', apiError(400, { code: 'VALIDATION_ERROR', errors: [{ path: 'thumbnail', msg: 'thumbnail must be at most 40 KB' }] })],
        ['a body too large', apiError(413, { code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large' })],
    ])('%s says so next to the photo, with the focus on its field, and the form keeps everything', async (_case, error) => {
        // Arrange
        const user = renderScreen();
        sendZoneRequest.mockRejectedValue(error);
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);
        await user.upload(within(photoField()).getByLabelText('Elegir foto'), FILE);
        await within(photoField()).findByRole('img');

        // Act
        await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));

        // Assert
        expect(await within(photoField()).findByRole('alert')).toHaveTextContent('No pudimos enviar esa foto. Elige otra en JPG, PNG o WebP, o envía la solicitud sin foto.');
        expect(within(photoField()).getByLabelText('Cambiar foto')).toHaveFocus();
        expect(photoField()).toHaveAccessibleDescription(/No pudimos enviar esa foto/);
        expect(screen.getByLabelText(/^Nombre del parqueadero/)).toHaveValue('Parqueadero La 30');
        expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeInTheDocument();
    });

    test('while a new photo is prepared, "Quitar foto" does nothing, so the photo never goes and comes back', async () => {
        // Arrange: a photo is chosen, and the next one is ready only when the test says so
        const user = renderScreen();
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await user.upload(within(photoField()).getByLabelText('Elegir foto'), FILE);
        await within(photoField()).findByRole('img', { name: 'Foto elegida del parqueadero' });
        let ready;
        preparePhoto.mockReturnValue(new Promise((resolve) => {
            ready = resolve;
        }));
        await user.upload(within(photoField()).getByLabelText('Cambiar foto'), FILE);

        // Act
        const remove = within(photoField()).getByRole('button', { name: 'Quitar foto' });
        await user.click(remove);

        // Assert: the photo chosen is still there, and then the new one takes its place
        expect(remove).toHaveAttribute('aria-disabled', 'true');
        expect(within(photoField()).getByRole('img', { name: 'Foto elegida del parqueadero' })).toBeInTheDocument();
        ready({ ...PREPARED, preview: 'data:image/webp;base64,OTRA' });
        await waitFor(() => expect(within(photoField()).getByRole('img', { name: 'Foto elegida del parqueadero' })).toHaveAttribute('src', 'data:image/webp;base64,OTRA'));
        expect(within(photoField()).getByRole('button', { name: 'Quitar foto' })).not.toHaveAttribute('aria-disabled');
    });

    test('an error of a field of the request still goes to its field, also with a photo', async () => {
        // Arrange
        const user = renderScreen();
        sendZoneRequest.mockRejectedValue(apiError(400, { code: 'VALIDATION_ERROR', errors: [{ path: 'description', msg: 'description has a word that is not allowed' }] }));
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);
        await user.upload(within(photoField()).getByLabelText('Elegir foto'), FILE);
        await within(photoField()).findByRole('img');

        // Act
        await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));

        // Assert
        await waitFor(() => expect(screen.getByLabelText(/^Descripción/)).toHaveAttribute('aria-invalid', 'true'));
        expect(within(photoField()).queryByRole('alert')).not.toBeInTheDocument();
    });

    test('choosing another photo clears the error of the photo', async () => {
        // Arrange
        const user = renderScreen();
        sendZoneRequest.mockRejectedValue(apiError(413, { code: 'PAYLOAD_TOO_LARGE' }));
        await screen.findByRole('heading', { name: 'Datos del parqueadero' });
        await fillRequest(user);
        await user.upload(within(photoField()).getByLabelText('Elegir foto'), FILE);
        await within(photoField()).findByRole('img');
        await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
        await within(photoField()).findByRole('alert');

        // Act
        fireEvent.change(within(photoField()).getByLabelText('Cambiar foto'), { target: { files: [FILE] } });

        // Assert
        await waitFor(() => expect(within(photoField()).queryByRole('alert')).not.toBeInTheDocument());
    });
});

describe('The photo of a Pending request in "Mi solicitud" (HU-35)', () => {
    test('is read with the token, shows its small version, and opens the photo when it is clicked', async () => {
        // Arrange
        getMyRequestPhoto.mockImplementation(async (_id, size) => (size === 'photo' ? 'data:image/webp;base64,PHOTO' : 'data:image/webp;base64,SMALL'));
        const user = renderScreen({ requests: [request({ hasPhoto: true })] });

        // Act
        const thumbnail = await screen.findByRole('img', { name: 'Foto de Parqueadero La 30' });

        // Assert
        expect(thumbnail).toHaveAttribute('src', 'data:image/webp;base64,SMALL');
        expect(getMyRequestPhoto).toHaveBeenCalledWith('r-1', 'thumbnail');
        expect(getMyRequestPhoto).not.toHaveBeenCalledWith('r-1', 'photo');

        await user.click(screen.getByRole('button', { name: 'Foto de Parqueadero La 30' }));
        const dialog = screen.getByRole('dialog', { name: 'Foto de Parqueadero La 30' });
        await waitFor(() => expect(dialog.querySelector('img')).toHaveAttribute('src', 'data:image/webp;base64,PHOTO'));
        expect(getMyRequestPhoto).toHaveBeenCalledWith('r-1', 'photo');
    });

    test.each([
        ['a Pending request without a photo', request({ hasPhoto: false })],
        ['an approved request (its photo moved to the zone)', APPROVED],
        ['a rejected request (its photo was removed)', { ...REJECTED, hasPhoto: false }],
        ['one that is not Pending, even if it says it has one', { ...APPROVED, hasPhoto: true }],
    ])('%s shows no photo and asks for none', async (_case, mine) => {
        // Act
        renderScreen({ requests: [mine] });
        await screen.findByRole('heading', { name: 'Mi solicitud' });

        // Assert
        expect(screen.queryByRole('img')).not.toBeInTheDocument();
        expect(getMyRequestPhoto).not.toHaveBeenCalled();
    });

    test('if its photo cannot be read, the card shows without it', async () => {
        // Arrange
        getMyRequestPhoto.mockRejectedValue(apiError(404, { code: 'PHOTO_NOT_FOUND' }));

        // Act
        renderScreen({ requests: [request({ hasPhoto: true })] });
        await screen.findByRole('heading', { name: 'Mi solicitud' });

        // Assert
        await waitFor(() => expect(getMyRequestPhoto).toHaveBeenCalled());
        expect(screen.queryByRole('img')).not.toBeInTheDocument();
        expect(screen.getByText('Parqueadero La 30')).toBeInTheDocument();
    });
});
