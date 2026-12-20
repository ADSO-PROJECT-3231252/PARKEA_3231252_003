import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MyParkingZone from '../src/pages/MyParkingZone';
import { getAllZones, removeZonePhoto, uploadZonePhoto } from '../src/services/zoneService';
import { getParkingSummary, getTodaysReservations } from '../src/services/myParkingService';
import { preparePhoto, PhotoError } from '../src/utils/photoResize';

// The screen does not call the real API, and jsdom cannot draw: the photo
// the browser makes is a fake
jest.mock('../src/services/zoneService', () => ({
    getAllZones: jest.fn(),
    toggleZone: jest.fn(),
    uploadZonePhoto: jest.fn(),
    removeZonePhoto: jest.fn(),
}));
// HU-38 (#494): the section "Administradores" has its own tests
jest.mock('../src/services/zoneInvitationService', () => ({ getZoneAdminsForPanel: jest.fn(() => new Promise(() => {})), inviteFromPanel: jest.fn() }));
jest.mock('../src/services/myParkingService', () => ({
    getParkingSummary: jest.fn(),
    getTodaysReservations: jest.fn(),
}));
jest.mock('../src/utils/photoResize', () => ({
    ...jest.requireActual('../src/utils/photoResize'),
    preparePhoto: jest.fn(),
}));

// HU-35 AC-01 (#489): the zone administrator adds, changes and removes the
// photo of the zone in "Mi parqueadero".

const API = 'http://localhost:3000/api';
const ZONE = {
    id: 'zone-1',
    name: 'Parqueadero La Pradera',
    address: 'Carrera 16 # 25-40, Dosquebradas',
    contactPhone: null,
    isActive: true,
    open24h: true,
    schedule: [],
    totalSlots: 30,
    availableSlots: 22,
    activeReservations: 0,
    vehicleTypes: [],
    photoVersion: null,
};
const SUMMARY = {
    zone: { id: 'zone-1', name: 'Parqueadero La Pradera', isActive: true },
    date: '2026-12-14',
    spots: { totalSlots: 30, availableSlots: 22, occupiedSlots: 8, vehicleTypes: [] },
    reservationsToday: { inProgress: 0, upcoming: 0, finished: 0, total: 0 },
    incomeToday: 0,
};
// What the browser makes of the chosen file (utils/photoResize.js)
const PREPARED = {
    photo: 'UklGRg==',
    thumbnail: 'UklGRh==',
    contentType: 'image/webp',
    preview: 'data:image/webp;base64,UklGRh==',
    large: 'data:image/webp;base64,UklGRg==',
};
const FILE = new File(['foto'], 'entrada.jpg', { type: 'image/jpeg' });

function renderZone(zone = ZONE) {
    getAllZones.mockResolvedValue({ data: { zones: [zone, { ...zone, id: 'zone-2', name: 'Otra' }] } });
    render(
        <MemoryRouter initialEntries={['/my-parking/zones/zone-1']}>
            <Routes>
                <Route path="/my-parking/zones/:id" element={<MyParkingZone />} />
            </Routes>
        </MemoryRouter>,
    );
    return screen.findByRole('region', { name: 'Foto del parqueadero' });
}

const apiError = (code) => Object.assign(new Error(code), { response: { data: { code } } });

beforeEach(() => {
    jest.clearAllMocks();
    getParkingSummary.mockResolvedValue({ data: SUMMARY });
    getTodaysReservations.mockResolvedValue({ data: { zone: { id: 'zone-1' }, date: '2026-12-14', search: null, reservations: [] } });
    preparePhoto.mockResolvedValue(PREPARED);
});

describe('A zone without a photo in "Mi parqueadero" (HU-35 AC-01)', () => {
    test('says it has none, and the field that chooses one says "Que no se vean personas ni placas" (AC-02)', async () => {
        // Act
        const section = await renderZone();

        // Assert
        expect(within(section).getByText('Tu parqueadero aún no tiene foto.')).toBeInTheDocument();
        const field = within(section).getByLabelText('Subir foto');
        expect(field).toHaveAttribute('type', 'file');
        expect(field).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');
        expect(field).toHaveAccessibleDescription(/^Que no se vean personas ni placas\./);
        expect(within(section).queryByRole('button', { name: 'Quitar foto' })).not.toBeInTheDocument();
    });

    test('the chosen photo is seen first, and saved with "Guardar foto": it shows at once with its version (AC-05)', async () => {
        // Arrange
        const user = userEvent.setup();
        uploadZonePhoto.mockResolvedValue({ data: { message: 'Photo saved successfully', zoneId: 'zone-1', photoVersion: 1 } });
        const section = await renderZone();

        // Act: choose
        await user.upload(within(section).getByLabelText('Subir foto'), FILE);

        // Assert: seen, not sent yet
        expect(preparePhoto).toHaveBeenCalledWith(FILE);
        expect(await within(section).findByRole('img', { name: 'Foto nueva de Parqueadero La Pradera' })).toHaveAttribute('src', PREPARED.preview);
        expect(within(section).getByText('Así se verá. Guárdala para que los usuarios la vean.')).toBeInTheDocument();
        expect(uploadZonePhoto).not.toHaveBeenCalled();

        // Act: save
        await user.click(within(section).getByRole('button', { name: 'Guardar foto' }));

        // Assert
        expect(uploadZonePhoto).toHaveBeenCalledWith('zone-1', PREPARED);
        expect(await within(section).findByText('Guardamos la foto del parqueadero.')).toBeInTheDocument();
        expect(within(section).getByRole('img', { name: 'Foto de Parqueadero La Pradera' })).toHaveAttribute('src', `${API}/zones/zone-1/photo/thumbnail?v=1`);
        await waitFor(() => expect(within(section).getByLabelText('Cambiar foto')).toHaveFocus());
        expect(within(section).getByRole('button', { name: 'Quitar foto' })).toBeInTheDocument();
    });

    test('"Cancelar" leaves the zone without a photo, sends nothing, and gives the focus to the field', async () => {
        // Arrange
        const user = userEvent.setup();
        const section = await renderZone();
        await user.upload(within(section).getByLabelText('Subir foto'), FILE);
        await within(section).findByRole('button', { name: 'Guardar foto' });

        // Act
        await user.click(within(section).getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(within(section).getByText('Tu parqueadero aún no tiene foto.')).toBeInTheDocument();
        expect(uploadZonePhoto).not.toHaveBeenCalled();
        await waitFor(() => expect(within(section).getByLabelText('Subir foto')).toHaveFocus());
    });

    test('choosing a photo takes the field away, so the focus goes to "Guardar foto", which says how it will look', async () => {
        // Arrange
        const user = userEvent.setup();
        const section = await renderZone();

        // Act
        await user.upload(within(section).getByLabelText('Subir foto'), FILE);

        // Assert
        const save = await within(section).findByRole('button', { name: 'Guardar foto' });
        await waitFor(() => expect(save).toHaveFocus());
        expect(save).toHaveAccessibleDescription('Así se verá. Guárdala para que los usuarios la vean.');
    });

    test('a click on "Guardar foto" while it saves sends the photo once', async () => {
        // Arrange
        const user = userEvent.setup();
        uploadZonePhoto.mockReturnValue(new Promise(() => {}));
        const section = await renderZone();
        await user.upload(within(section).getByLabelText('Subir foto'), FILE);
        const save = await within(section).findByRole('button', { name: 'Guardar foto' });

        // Act
        await user.click(save);
        await user.click(within(section).getByRole('button', { name: 'Guardando…' }));

        // Assert
        expect(uploadZonePhoto).toHaveBeenCalledTimes(1);
        expect(within(section).getByRole('button', { name: 'Guardando…' })).toHaveAttribute('aria-disabled', 'true');
        expect(within(section).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    });

    test.each([
        ['VALIDATION_ERROR', 'No pudimos guardar esa foto. Elige otra en JPG, PNG o WebP.'],
        ['TOO_MANY_REQUESTS', 'Hiciste demasiados intentos. Espera unos minutos e intenta de nuevo'],
        ['ZONE_NOT_FOUND', 'Zona no encontrada'],
    ])('a save that the API refuses with %s says why, and keeps the chosen photo', async (code, text) => {
        // Arrange
        const user = userEvent.setup();
        uploadZonePhoto.mockRejectedValue(apiError(code));
        const section = await renderZone();
        await user.upload(within(section).getByLabelText('Subir foto'), FILE);

        // Act
        await user.click(await within(section).findByRole('button', { name: 'Guardar foto' }));

        // Assert
        expect(await within(section).findByRole('alert')).toHaveTextContent(text);
        expect(within(section).getByRole('img', { name: 'Foto nueva de Parqueadero La Pradera' })).toBeInTheDocument();
        expect(within(section).getByRole('button', { name: 'Guardar foto' })).toBeInTheDocument();
    });

    test('a file the browser cannot make a photo of says why next to the field, and nothing is shown or sent', async () => {
        // Arrange
        const user = userEvent.setup();
        preparePhoto.mockRejectedValue(new PhotoError('unreadable'));
        const section = await renderZone();
        const field = within(section).getByLabelText('Subir foto');

        // Act
        await user.upload(field, FILE);

        // Assert
        const alert = await within(section).findByRole('alert');
        expect(alert).toHaveTextContent('No pudimos abrir esa foto. Prueba con otra en JPG, PNG o WebP.');
        expect(field).toHaveAttribute('aria-invalid', 'true');
        expect(field).toHaveAccessibleDescription(/No pudimos abrir esa foto/);
        expect(within(section).queryByRole('button', { name: 'Guardar foto' })).not.toBeInTheDocument();
        expect(uploadZonePhoto).not.toHaveBeenCalled();
    });

    test('while the browser prepares the photo the field says so', async () => {
        // Arrange
        const user = userEvent.setup();
        preparePhoto.mockReturnValue(new Promise(() => {}));
        const section = await renderZone();

        // Act
        await user.upload(within(section).getByLabelText('Subir foto'), FILE);

        // Assert
        expect(within(section).getByLabelText('Preparando la foto…')).toHaveAttribute('aria-busy', 'true');
        expect(within(section).getAllByRole('status').some((status) => status.textContent === 'Preparando la foto…')).toBe(true);
    });

    test('the same file can be chosen again: the field is emptied after each choice', async () => {
        // Arrange
        const user = userEvent.setup();
        const section = await renderZone();
        const field = within(section).getByLabelText('Subir foto');

        // Act
        await user.upload(field, FILE);

        // Assert
        await within(section).findByRole('button', { name: 'Guardar foto' });
        expect(field).toHaveValue('');
    });

    test('a second file chosen while the first one is prepared is ignored', async () => {
        // Arrange
        const user = userEvent.setup();
        preparePhoto.mockReturnValue(new Promise(() => {}));
        const section = await renderZone();
        const field = within(section).getByLabelText('Subir foto');
        await user.upload(field, FILE);

        // Act
        await user.upload(within(section).getByLabelText('Preparando la foto…'), FILE);

        // Assert
        expect(preparePhoto).toHaveBeenCalledTimes(1);
    });

    test('on a phone it goes after "Reservas de hoy"; on a wide screen, under "Cupos por tipo"', async () => {
        // Act
        const section = await renderZone();

        // Assert
        const today = screen.getByRole('region', { name: 'Reservas de hoy' });
        expect(today.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(section).toHaveClass('lg:col-start-1', 'lg:row-start-2');
        expect(today).toHaveClass('lg:col-start-2', 'lg:row-span-2', 'lg:row-start-1');
        expect(section.parentElement).toHaveClass('lg:grid-rows-[auto_1fr]');
    });

    test('without the list of zones the version of the photo is unknown, so the section does not show', async () => {
        // Arrange
        getAllZones.mockRejectedValue(new Error('Network Error'));
        render(
            <MemoryRouter initialEntries={['/my-parking/zones/zone-1']}>
                <Routes>
                    <Route path="/my-parking/zones/:id" element={<MyParkingZone />} />
                </Routes>
            </MemoryRouter>,
        );

        // Act
        await screen.findByRole('heading', { level: 1, name: 'Parqueadero La Pradera' });

        // Assert
        expect(screen.queryByRole('region', { name: 'Foto del parqueadero' })).not.toBeInTheDocument();
    });
});

describe('A zone with a photo in "Mi parqueadero" (HU-35 AC-01)', () => {
    const WITH_PHOTO = { ...ZONE, photoVersion: 4 };

    test('shows the photo, which opens large, with "Cambiar foto" and "Quitar foto"', async () => {
        // Act
        const section = await renderZone(WITH_PHOTO);

        // Assert
        expect(within(section).getByRole('img', { name: 'Foto de Parqueadero La Pradera' })).toHaveAttribute('src', `${API}/zones/zone-1/photo/thumbnail?v=4`);
        expect(within(section).getByLabelText('Cambiar foto')).toHaveAttribute('type', 'file');
        expect(within(section).getByRole('button', { name: 'Quitar foto' })).toBeInTheDocument();
    });

    test('"Quitar foto" asks first; then the photo is gone and the focus goes to the field', async () => {
        // Arrange
        const user = userEvent.setup();
        removeZonePhoto.mockResolvedValue({ data: { photoVersion: null } });
        const section = await renderZone(WITH_PHOTO);

        // Act
        await user.click(within(section).getByRole('button', { name: 'Quitar foto' }));
        const dialog = screen.getByRole('alertdialog', { name: '¿Quitar la foto?' });
        expect(dialog).toHaveTextContent('Los usuarios ya no verán la foto de Parqueadero La Pradera en la lista, el mapa ni al reservar.');
        expect(removeZonePhoto).not.toHaveBeenCalled();
        await user.click(within(dialog).getByRole('button', { name: 'Quitar foto' }));

        // Assert
        expect(removeZonePhoto).toHaveBeenCalledWith('zone-1');
        expect(await within(section).findByText('Quitamos la foto del parqueadero.')).toBeInTheDocument();
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(within(section).queryByRole('img')).not.toBeInTheDocument();
        expect(within(section).getByText('Tu parqueadero aún no tiene foto.')).toBeInTheDocument();
        await waitFor(() => expect(within(section).getByLabelText('Subir foto')).toHaveFocus());
    });

    test('while it removes the photo the dialog waits, and a second click sends nothing', async () => {
        // Arrange
        const user = userEvent.setup();
        removeZonePhoto.mockReturnValue(new Promise(() => {}));
        const section = await renderZone(WITH_PHOTO);
        await user.click(within(section).getByRole('button', { name: 'Quitar foto' }));
        const dialog = screen.getByRole('alertdialog');

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Quitar foto' }));
        await user.click(within(dialog).getAllByRole('button').at(-1));

        // Assert
        expect(removeZonePhoto).toHaveBeenCalledTimes(1);
        within(dialog).getAllByRole('button').forEach((button) => expect(button).toBeDisabled());
    });

    test('a photo that someone removed meanwhile leaves the zone without a photo too', async () => {
        // Arrange: the super admin removed it (PHOTO_NOT_FOUND)
        const user = userEvent.setup();
        removeZonePhoto.mockRejectedValue(apiError('PHOTO_NOT_FOUND'));
        const section = await renderZone(WITH_PHOTO);

        // Act
        await user.click(within(section).getByRole('button', { name: 'Quitar foto' }));
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Quitar foto' }));

        // Assert
        expect(await within(section).findByText('La zona ya no tenía foto.')).toBeInTheDocument();
        expect(within(section).queryByRole('img')).not.toBeInTheDocument();
    });

    test('a removal that fails says why in the dialog, and the photo stays', async () => {
        // Arrange
        const user = userEvent.setup();
        removeZonePhoto.mockRejectedValue(apiError('ZONE_NOT_FOUND'));
        const section = await renderZone(WITH_PHOTO);

        // Act
        await user.click(within(section).getByRole('button', { name: 'Quitar foto' }));
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Quitar foto' }));

        // Assert
        expect(await within(screen.getByRole('alertdialog')).findByRole('alert')).toHaveTextContent('Zona no encontrada');
        expect(within(section).getByRole('img', { name: 'Foto de Parqueadero La Pradera' })).toBeInTheDocument();
    });

    test('while a new photo is prepared, "Quitar foto" does nothing, so the photo saved is never asked to be removed', async () => {
        // Arrange: the new photo is ready only when the test says so
        let ready;
        preparePhoto.mockReturnValue(new Promise((resolve) => {
            ready = resolve;
        }));
        const user = userEvent.setup();
        const section = await renderZone(WITH_PHOTO);
        await user.upload(within(section).getByLabelText('Cambiar foto'), FILE);

        // Act
        const remove = within(section).getByRole('button', { name: 'Quitar foto' });
        await user.click(remove);

        // Assert
        expect(remove).toHaveAttribute('aria-disabled', 'true');
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        ready(PREPARED);
        expect(await within(section).findByRole('img', { name: 'Foto nueva de Parqueadero La Pradera' })).toBeInTheDocument();
        expect(removeZonePhoto).not.toHaveBeenCalled();
    });

    test('a new photo replaces the one before with the next version', async () => {
        // Arrange
        const user = userEvent.setup();
        uploadZonePhoto.mockResolvedValue({ data: { photoVersion: 5 } });
        const section = await renderZone(WITH_PHOTO);

        // Act
        await user.upload(within(section).getByLabelText('Cambiar foto'), FILE);
        await user.click(await within(section).findByRole('button', { name: 'Guardar foto' }));

        // Assert
        await within(section).findByText('Guardamos la foto del parqueadero.');
        expect(within(section).getByRole('img', { name: 'Foto de Parqueadero La Pradera' })).toHaveAttribute('src', `${API}/zones/zone-1/photo/thumbnail?v=5`);
    });
});

describe('A list of zones that answers after the photo changed (HU-35 AC-05)', () => {
    const WITH_PHOTO = { ...ZONE, photoVersion: 4 };
    // The list of "Actualizar" or of "Desactivar zona" answers only when the test says so
    const holdList = () => {
        let answer;
        getAllZones.mockReturnValue(new Promise((resolve) => {
            answer = (zone) => resolve({ data: { zones: [zone] } });
        }));
        return (zone) => answer(zone);
    };

    test('a new photo saved while "Actualizar" waits stays: the old version never comes back', async () => {
        // Arrange
        const user = userEvent.setup();
        uploadZonePhoto.mockResolvedValue({ data: { photoVersion: 5 } });
        const section = await renderZone(WITH_PHOTO);
        const answerList = holdList();
        await user.click(screen.getByRole('button', { name: 'Actualizar' }));
        await user.upload(within(section).getByLabelText('Cambiar foto'), FILE);
        await user.click(await within(section).findByRole('button', { name: 'Guardar foto' }));
        await within(section).findByText('Guardamos la foto del parqueadero.');

        // Act: the list asked before the photo was saved still says version 4
        answerList({ ...WITH_PHOTO, availableSlots: 21 });

        // Assert
        await waitFor(() => expect(screen.getByRole('button', { name: 'Actualizar' })).not.toHaveAttribute('aria-disabled'));
        expect(within(section).getByRole('img', { name: 'Foto de Parqueadero La Pradera' })).toHaveAttribute('src', `${API}/zones/zone-1/photo/thumbnail?v=5`);
    });

    test('a photo removed while "Actualizar" waits stays removed', async () => {
        // Arrange
        const user = userEvent.setup();
        removeZonePhoto.mockResolvedValue({ data: { photoVersion: null } });
        const section = await renderZone(WITH_PHOTO);
        const answerList = holdList();
        await user.click(screen.getByRole('button', { name: 'Actualizar' }));
        await user.click(within(section).getByRole('button', { name: 'Quitar foto' }));
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Quitar foto' }));
        await within(section).findByText('Quitamos la foto del parqueadero.');

        // Act
        answerList(WITH_PHOTO);

        // Assert
        await waitFor(() => expect(screen.getByRole('button', { name: 'Actualizar' })).not.toHaveAttribute('aria-disabled'));
        expect(within(section).queryByRole('img')).not.toBeInTheDocument();
        expect(within(section).getByText('Tu parqueadero aún no tiene foto.')).toBeInTheDocument();
    });

    test('a new photo saved while "Desactivar zona" reads the reservations stays too', async () => {
        // Arrange
        const user = userEvent.setup();
        uploadZonePhoto.mockResolvedValue({ data: { photoVersion: 5 } });
        const section = await renderZone(WITH_PHOTO);
        const answerList = holdList();
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));
        await user.upload(within(section).getByLabelText('Cambiar foto'), FILE);
        await user.click(await within(section).findByRole('button', { name: 'Guardar foto' }));
        await within(section).findByText('Guardamos la foto del parqueadero.');

        // Act
        answerList(WITH_PHOTO);

        // Assert
        await screen.findByRole('alertdialog');
        expect(within(section).getByRole('img', { name: 'Foto de Parqueadero La Pradera' })).toHaveAttribute('src', `${API}/zones/zone-1/photo/thumbnail?v=5`);
    });

    test('a list asked after the photo changed is read as it comes', async () => {
        // Arrange: someone else changed the photo, and "Actualizar" brings it
        const user = userEvent.setup();
        const section = await renderZone(WITH_PHOTO);
        getAllZones.mockResolvedValue({ data: { zones: [{ ...WITH_PHOTO, photoVersion: 7 }] } });

        // Act
        await user.click(screen.getByRole('button', { name: 'Actualizar' }));

        // Assert
        await waitFor(() => expect(within(section).getByRole('img', { name: 'Foto de Parqueadero La Pradera' })).toHaveAttribute('src', `${API}/zones/zone-1/photo/thumbnail?v=7`));
    });
});
