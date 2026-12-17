import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import EditZone from '../src/pages/EditZone';
import { getAllZones, getZone, removeZonePhoto, updateZone } from '../src/services/zoneService';

// The screen does not call the real API
jest.mock('../src/services/zoneService', () => ({
    getZone: jest.fn(),
    getAllZones: jest.fn(),
    updateZone: jest.fn(),
    toggleZone: jest.fn(),
    removeZonePhoto: jest.fn(),
}));

// HU-35 AC-01 (#489): in "Editar zona" the super admin sees the photo of the
// zone and can remove it (it goes to the change log). Only the administrator
// of the zone uploads one, so without a photo nothing new shows (AC-06).

const API = 'http://localhost:3000/api';
const ZONE = {
    id: 'zone-1',
    name: 'Centro',
    address: 'Calle 1 # 2-3',
    totalSlots: 2,
    availableSlots: 1,
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 2, availableSlots: 1, hourlyRate: 3000 }],
    latitude: '4.8100000',
    longitude: '-75.6900000',
    isActive: true,
    open24h: true,
    schedule: [],
    photoVersion: 2,
};

async function renderForm(zone = ZONE, { forZoneAdmin = false } = {}) {
    getZone.mockResolvedValue({ data: { zone } });
    getAllZones.mockResolvedValue({ data: { zones: [zone] } });
    const base = forZoneAdmin ? '/my-parking/zones' : '/admin/zones';
    render(
        <MemoryRouter initialEntries={[`${base}/zone-1/edit`]}>
            <Routes>
                <Route path={`${base}/:id/edit`} element={<EditZone forZoneAdmin={forZoneAdmin} />} />
                <Route path={base} element={<p>Lista de zonas</p>} />
            </Routes>
        </MemoryRouter>,
    );
    // The zone administrator sees the name without changing it
    if (forZoneAdmin) await screen.findByText(zone.address);
    else await screen.findByLabelText(/Nombre de la zona/);
}

const section = () => screen.getByRole('region', { name: 'Foto de la zona' });
const apiError = (code) => Object.assign(new Error(code), { response: { data: { code } } });

beforeEach(() => {
    jest.clearAllMocks();
});

describe('The photo of the zone in "Editar zona" (HU-35 AC-01)', () => {
    test('shows the photo after the form, says who uploads it, and has "Quitar foto"', async () => {
        // Act
        await renderForm();

        // Assert
        expect(within(section()).getByRole('img', { name: 'Foto de Centro' })).toHaveAttribute('src', `${API}/zones/zone-1/photo/thumbnail?v=2`);
        expect(section()).toHaveTextContent('La sube el administrador de la zona desde "Mi parqueadero".');
        expect(within(section()).getByRole('button', { name: 'Quitar foto' })).toBeInTheDocument();
        expect(within(section()).queryByLabelText(/foto/i, { selector: 'input' })).not.toBeInTheDocument();
        const form = screen.getByLabelText(/Nombre de la zona/).closest('form');
        expect(form.compareDocumentPosition(section()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    test('a zone without a photo shows nothing new', async () => {
        // Act
        await renderForm({ ...ZONE, photoVersion: null });

        // Assert
        expect(screen.queryByRole('region', { name: 'Foto de la zona' })).not.toBeInTheDocument();
        expect(screen.queryByRole('img')).not.toBeInTheDocument();
    });

    test('the "Editar zona" of the zone administrator does not show it: they change the photo in "Mi parqueadero"', async () => {
        // Act
        await renderForm(ZONE, { forZoneAdmin: true });

        // Assert
        expect(screen.queryByRole('region', { name: 'Foto de la zona' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Quitar foto' })).not.toBeInTheDocument();
    });

    test('"Quitar foto" asks first; then the photo is gone, the message takes the focus, and the form keeps what was typed', async () => {
        // Arrange
        const user = userEvent.setup();
        removeZonePhoto.mockResolvedValue({ data: { photoVersion: null } });
        await renderForm();
        await user.clear(screen.getByLabelText(/Nombre de la zona/));
        await user.type(screen.getByLabelText(/Nombre de la zona/), 'Centro Norte');

        // Act
        await user.click(within(section()).getByRole('button', { name: 'Quitar foto' }));
        const dialog = screen.getByRole('alertdialog', { name: '¿Quitar la foto?' });
        expect(dialog).toHaveTextContent('Los usuarios ya no verán la foto de Centro.');
        expect(removeZonePhoto).not.toHaveBeenCalled();
        await user.click(within(dialog).getByRole('button', { name: 'Quitar foto' }));

        // Assert
        expect(removeZonePhoto).toHaveBeenCalledWith('zone-1');
        const message = await within(section()).findByText('Quitamos la foto de la zona. Quedó en el registro de cambios.');
        await waitFor(() => expect(message).toHaveFocus());
        expect(within(section()).queryByRole('img')).not.toBeInTheDocument();
        expect(within(section()).queryByRole('button', { name: 'Quitar foto' })).not.toBeInTheDocument();
        expect(screen.getByLabelText(/Nombre de la zona/)).toHaveValue('Centro Norte');
        expect(updateZone).not.toHaveBeenCalled();
    });

    test('a photo that was removed meanwhile says so, and the zone shows without it', async () => {
        // Arrange
        const user = userEvent.setup();
        removeZonePhoto.mockRejectedValue(apiError('PHOTO_NOT_FOUND'));
        await renderForm();

        // Act
        await user.click(within(section()).getByRole('button', { name: 'Quitar foto' }));
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Quitar foto' }));

        // Assert
        expect(await within(section()).findByText('La zona ya no tenía foto.')).toBeInTheDocument();
        expect(within(section()).queryByRole('img')).not.toBeInTheDocument();
    });

    test('a removal that fails says why in the dialog, and the photo stays', async () => {
        // Arrange
        const user = userEvent.setup();
        removeZonePhoto.mockRejectedValue(apiError('ZONE_NOT_FOUND'));
        await renderForm();

        // Act
        await user.click(within(section()).getByRole('button', { name: 'Quitar foto' }));
        await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Quitar foto' }));

        // Assert
        expect(await within(screen.getByRole('alertdialog')).findByRole('alert')).toHaveTextContent('Zona no encontrada');
        expect(within(section()).getByRole('img', { name: 'Foto de Centro' })).toBeInTheDocument();
    });
});
