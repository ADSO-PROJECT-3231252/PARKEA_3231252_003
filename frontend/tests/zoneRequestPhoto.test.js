import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminParkingRequests from '../src/pages/AdminParkingRequests';
import { approveZoneRequest, getZoneRequestPhoto, getZoneRequests, rejectZoneRequest } from '../src/services/adminService';
import { answer, request } from './helpers/zoneRequests';

// The screen does not call the real API
jest.mock('../src/services/adminService', () => ({
    getZoneRequests: jest.fn(),
    approveZoneRequest: jest.fn(),
    rejectZoneRequest: jest.fn(),
    getZoneRequestPhoto: jest.fn(),
}));

// HU-35 AC-01 and AC-02 (#489): in "Solicitudes" the super admin sees the
// photo of a Pending request in its detail, to check it before answering. It
// is read only when the detail opens, and the large one only when it is
// opened.

const SMALL = 'data:image/webp;base64,U01BTEw=';
const LARGE = 'data:image/webp;base64,TEFSR0U=';

// In "Todas" an answered request stays in the list, with its new status
async function openDetail(requests, { all = false } = {}) {
    getZoneRequests.mockResolvedValue(answer({ requests }));
    const user = userEvent.setup();
    render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
    if (all) {
        await screen.findByRole('button', { name: `Ver detalle de ${requests[0].name}` });
        await user.click(screen.getByRole('button', { name: /^Todas/ }));
        await waitFor(() => expect(getZoneRequests).toHaveBeenLastCalledWith(expect.objectContaining({ status: undefined })));
    }
    const toggle = await screen.findByRole('button', { name: `Ver detalle de ${requests[0].name}` });
    expect(getZoneRequestPhoto).not.toHaveBeenCalled();
    await user.click(toggle);
    return { user, detail: document.getElementById(`request-detail-${requests[0].id}`) };
}

const photoSection = (detail) => within(detail).queryByRole('heading', { level: 3, name: 'Foto' })?.closest('section') ?? null;

beforeEach(() => {
    jest.clearAllMocks();
    getZoneRequestPhoto.mockImplementation(async (_id, size) => (size === 'photo' ? LARGE : SMALL));
});

describe('The photo of a request in "Solicitudes" (HU-35)', () => {
    test('a Pending request with a photo shows its small version first in the detail, with what to check', async () => {
        // Act
        const { detail } = await openDetail([request({ hasPhoto: true })]);

        // Assert
        const section = photoSection(detail);
        expect(await within(section).findByRole('img', { name: 'Foto de Parqueadero La Pradera' })).toHaveAttribute('src', SMALL);
        expect(getZoneRequestPhoto).toHaveBeenCalledWith(1, 'thumbnail');
        expect(getZoneRequestPhoto).not.toHaveBeenCalledWith(1, 'photo');
        expect(section).toHaveTextContent('Que no se vean personas ni placas. Si apruebas la solicitud, será la foto de la zona, y puedes quitarla después en "Editar zona".');
        const place = within(detail).getByRole('heading', { level: 3, name: 'Ubicación' }).closest('section');
        expect(section.compareDocumentPosition(place) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    test('the photo opens large, read when it is opened', async () => {
        // Arrange
        const { user, detail } = await openDetail([request({ hasPhoto: true })]);

        // Act
        await user.click(await within(detail).findByRole('button', { name: 'Foto de Parqueadero La Pradera' }));

        // Assert
        const dialog = screen.getByRole('dialog', { name: 'Foto de Parqueadero La Pradera' });
        await waitFor(() => expect(dialog.querySelector('img')).toHaveAttribute('src', LARGE));
        expect(getZoneRequestPhoto).toHaveBeenCalledWith(1, 'photo');
    });

    test('while it is read the detail says so', async () => {
        // Arrange
        getZoneRequestPhoto.mockReturnValue(new Promise(() => {}));

        // Act
        const { detail } = await openDetail([request({ hasPhoto: true })]);

        // Assert
        expect(within(photoSection(detail)).getByRole('status')).toHaveTextContent('Cargando la foto…');
    });

    test('a photo that cannot be read says so, and the request can still be answered', async () => {
        // Arrange
        getZoneRequestPhoto.mockRejectedValue(Object.assign(new Error('Not found'), { response: { data: { code: 'PHOTO_NOT_FOUND' } } }));

        // Act
        const { detail } = await openDetail([request({ hasPhoto: true })]);

        // Assert
        const section = photoSection(detail);
        expect(await within(section).findByText(/^No pudimos cargar la foto\./)).toBeInTheDocument();
        expect(within(section).queryByRole('img')).not.toBeInTheDocument();
        expect(within(detail).getByRole('button', { name: 'Aprobar' })).toBeInTheDocument();
    });

    test.each([
        ['a Pending request without a photo', request({ hasPhoto: false })],
        ['an approved one (its photo moved to the zone)', request({ status: 'Approved', hasPhoto: false, reviewedAt: '2026-12-13T15:00:00.000Z' })],
        ['a rejected one (its photo was removed)', request({ status: 'Rejected', hasPhoto: false, rejectionReason: 'La foto deja ver placas de carros.', reviewedAt: '2026-12-13T15:00:00.000Z' })],
        ['one that is not Pending, even if it says it has one', request({ status: 'Approved', hasPhoto: true, reviewedAt: '2026-12-13T15:00:00.000Z' })],
    ])('%s shows no photo and asks for none', async (_case, one) => {
        // Act
        const { detail } = await openDetail([one], { all: true });

        // Assert
        expect(photoSection(detail)).toBeNull();
        expect(getZoneRequestPhoto).not.toHaveBeenCalled();
    });

    test.each([
        ['approved', () => approveZoneRequest.mockResolvedValue({ data: {} }), 'Aprobar', null],
        ['rejected', () => rejectZoneRequest.mockResolvedValue({ data: {} }), 'Rechazar', 'La foto deja ver placas de carros.'],
    ])('once it is %s, the detail no longer shows the photo', async (_case, arrange, action, reason) => {
        // Arrange
        arrange();
        const { user, detail } = await openDetail([request({ hasPhoto: true })], { all: true });
        await within(photoSection(detail)).findByRole('img');
        // The list read again after the answer does not arrive: what shows is
        // the request with its new status, which still says it has a photo
        getZoneRequests.mockReturnValue(new Promise(() => {}));

        // Act
        await user.click(within(detail).getByRole('button', { name: action }));
        const dialog = screen.getByRole('alertdialog');
        if (reason) await user.type(within(dialog).getByRole('textbox'), reason);
        await user.click(within(dialog).getAllByRole('button').find((button) => button.textContent.startsWith(action)));

        // Assert
        const after = await screen.findByRole('button', { name: /de Parqueadero La Pradera$/ });
        if (after.getAttribute('aria-expanded') === 'false') await user.click(after);
        await waitFor(() => expect(document.getElementById('request-detail-1')).not.toBeNull());
        expect(photoSection(document.getElementById('request-detail-1'))).toBeNull();
        expect(getZoneRequestPhoto).toHaveBeenCalledTimes(1);
    });
});
