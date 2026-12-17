import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AdminZoneReviews from '../src/components/AdminZoneReviews';
import EditZone from '../src/pages/EditZone';
import { getAllZones, getZone } from '../src/services/zoneService';
import { getZoneReviews, hideReview } from '../src/services/reviewService';

// #491 (HU-36 AC-08): "Ocultar reseña" in "Editar zona", only for the super
// admin. The screen does not call the real API.
jest.mock('../src/services/zoneService', () => ({
    getZone: jest.fn(),
    getAllZones: jest.fn(),
    updateZone: jest.fn(),
    toggleZone: jest.fn(),
}));
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn(), hideReview: jest.fn() }));

const review = (id, rating, author, comment = `Comentario de ${author}`) => ({
    id,
    rating,
    comment,
    author,
    ownerReply: null,
    repliedAt: null,
    createdAt: '2026-12-13T15:00:00.000Z',
});
const SERGIO = review('rev-sergio', 1, 'Sergio T.', 'Comentario que se va a ocultar');
const LAURA = review('rev-laura', 5, 'Laura M.');
// 5 + 3 + 4 + 5 + 4 + 1 + 5 = 27 stars in 7 reviews: 3,9. Without Sergio, 26 in 6: 4,3
const SEVEN = [LAURA, review('r2', 3, 'Andrés R.'), review('r3', 4, 'Camila'), review('r4', 5, 'Jorge P.'), review('r5', 4, 'Natalia G.'), SERGIO, review('r7', 5, 'Ana L.')];
const WITHOUT_SERGIO = SEVEN.filter((r) => r.id !== SERGIO.id);

const answer = (reviews) => Promise.resolve({ data: { reviews } });
const apiError = (data, status = 409) => Object.assign(new Error('fail'), { response: { status, data } });
const HIDE_SERGIO = 'Ocultar reseña de Sergio T.';
const dialog = () => screen.getByRole('alertdialog', { name: '¿Ocultar esta reseña?' });

// Sergio is the sixth review: "Ver más reseñas" shows it
async function renderSection() {
    getZoneReviews.mockReturnValue(answer(SEVEN));
    const user = userEvent.setup();
    render(<AdminZoneReviews zoneId="zone-1" />);
    await screen.findAllByRole('listitem');
    await user.click(screen.getByRole('button', { name: 'Ver más reseñas' }));
    return user;
}

async function openDialog(user) {
    await user.click(screen.getByRole('button', { name: HIDE_SERGIO }));
    return within(dialog());
}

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
    contactPhone: null,
};

function renderEdit(path, element) {
    getZone.mockResolvedValue({ data: { zone: ZONE } });
    getAllZones.mockResolvedValue({ data: { zones: [{ ...ZONE, activeReservations: 0 }] } });
    getZoneReviews.mockReturnValue(answer([LAURA]));
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/admin/zones/:id/edit" element={element} />
                <Route path="/my-parking/zones/:id/edit" element={element} />
            </Routes>
        </MemoryRouter>,
    );
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('The reviews in "Editar zona" (#491)', () => {
    test('the super admin sees the section "Reseñas" after the form', async () => {
        // Act
        renderEdit('/admin/zones/zone-1/edit', <EditZone />);

        // Assert
        const section = await screen.findByRole('region', { name: 'Reseñas' });
        expect(await within(section).findByRole('button', { name: 'Ocultar reseña de Laura M.' })).toBeInTheDocument();
        const form = screen.getByRole('button', { name: /Guardar cambios/ }).closest('form');
        expect(form.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(getZoneReviews).toHaveBeenCalledWith('zone-1');
    });

    test('the administrator of a zone does not see it: he answers in "Mi parqueadero"', async () => {
        // Act
        renderEdit('/my-parking/zones/zone-1/edit', <EditZone forZoneAdmin />);

        // Assert
        await screen.findByRole('button', { name: /Guardar cambios/ });
        expect(screen.queryByRole('region', { name: 'Reseñas' })).not.toBeInTheDocument();
        expect(getZoneReviews).not.toHaveBeenCalled();
    });
});

describe('"Ocultar reseña" (#491)', () => {
    test('each review has "Ocultar reseña" with the name of its author, and the average is "3,9 (7 reseñas)"', async () => {
        // Act
        await renderSection();

        // Assert: the name starts with the visible text (WCAG 2.5.3)
        const buttons = screen.getAllByRole('button', { name: /^Ocultar reseña de/ });
        expect(buttons).toHaveLength(7);
        buttons.forEach((button) => expect(button.getAttribute('aria-label').startsWith(button.textContent.trim())).toBe(true));
        expect(screen.getByText('Calificación promedio: 3,9 de 5, 7 reseñas')).toBeInTheDocument();
    });

    test('without reviews it says it once: no average beside the title', async () => {
        // Arrange
        getZoneReviews.mockReturnValue(answer([]));

        // Act
        render(<AdminZoneReviews zoneId="zone-1" />);

        // Assert
        expect(await screen.findByText('Esta zona todavía no tiene reseñas.')).toBeInTheDocument();
        expect(screen.queryByText('Sin reseñas todavía')).not.toBeInTheDocument();
    });

    test('the dialog says what happens and shows the review that will be hidden', async () => {
        // Arrange
        const user = await renderSection();

        // Act
        const box = await openDialog(user);

        // Assert
        expect(box.getByText('La reseña dejará de verse en la zona y no contará en el promedio. Quedará en el registro de cambios. No se puede deshacer.')).toBeInTheDocument();
        expect(box.getByRole('img', { name: 'Calificación: 1 de 5 estrellas' })).toBeInTheDocument();
        expect(box.getByText('Sergio T.')).toBeInTheDocument();
        expect(box.getByText('Comentario que se va a ocultar')).toHaveClass('whitespace-pre-line', 'break-words');
        expect(box.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
        expect(hideReview).not.toHaveBeenCalled();
    });

    test('hiding it says so with the focus, and the list and the average are read again without it', async () => {
        // Arrange
        const user = await renderSection();
        const box = await openDialog(user);
        hideReview.mockResolvedValue({ data: {} });
        getZoneReviews.mockReturnValue(answer(WITHOUT_SERGIO));

        // Act
        await user.click(box.getByRole('button', { name: 'Ocultar reseña' }));

        // Assert
        expect(hideReview).toHaveBeenCalledWith('rev-sergio');
        const notice = await screen.findByText('Ocultamos la reseña. Quedó en el registro de cambios.');
        await waitFor(() => expect(notice).toHaveFocus());
        expect(notice).toHaveClass('bg-parkea-50', 'text-caption');
        expect(await screen.findByText('Calificación promedio: 4,3 de 5, 6 reseñas')).toBeInTheDocument();
        expect(screen.queryByText('Comentario que se va a ocultar')).not.toBeInTheDocument();
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    test('a double click sends only one request', async () => {
        // Arrange
        const user = await renderSection();
        const box = await openDialog(user);
        hideReview.mockReturnValue(new Promise(() => {}));

        // Act
        await user.dblClick(box.getByRole('button', { name: 'Ocultar reseña' }));

        // Assert
        expect(hideReview).toHaveBeenCalledTimes(1);
    });

    test('a review that another super admin hid stays in the dialog, with the button off, and leaves the list', async () => {
        // Arrange
        const user = await renderSection();
        const box = await openDialog(user);
        hideReview.mockRejectedValue(apiError({ code: 'REVIEW_ALREADY_HIDDEN' }));
        getZoneReviews.mockReturnValue(answer(WITHOUT_SERGIO));

        // Act
        await user.click(box.getByRole('button', { name: 'Ocultar reseña' }));

        // Assert
        expect(await box.findByRole('alert')).toHaveTextContent('Esta reseña ya estaba oculta.');
        expect(box.getByRole('button', { name: 'Ocultar reseña' })).toBeDisabled();
        await waitFor(() => expect(screen.queryByRole('button', { name: HIDE_SERGIO })).not.toBeInTheDocument());
    });

    test('closing that dialog leaves the focus on the title "Reseñas"', async () => {
        // Arrange
        const user = await renderSection();
        const box = await openDialog(user);
        hideReview.mockRejectedValue(apiError({ code: 'REVIEW_NOT_FOUND' }, 404));
        getZoneReviews.mockReturnValue(answer(WITHOUT_SERGIO));
        await user.click(box.getByRole('button', { name: 'Ocultar reseña' }));
        expect(await box.findByRole('alert')).toHaveTextContent('Esta reseña ya no está disponible.');
        await waitFor(() => expect(screen.queryByRole('button', { name: HIDE_SERGIO })).not.toBeInTheDocument());

        expect(box.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();

        // Act
        await user.click(box.getByRole('button', { name: 'Cerrar' }));

        // Assert
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Reseñas' })).toHaveFocus();
    });

    test('if the dialog closes before the list is read again, the focus is on the title and stays there', async () => {
        // Arrange
        const user = await renderSection();
        const box = await openDialog(user);
        hideReview.mockRejectedValue(apiError({ code: 'REVIEW_ALREADY_HIDDEN' }));
        let resolveList;
        getZoneReviews.mockReturnValue(new Promise((resolve) => { resolveList = resolve; }));
        await user.click(box.getByRole('button', { name: 'Ocultar reseña' }));
        expect(await box.findByRole('alert')).toHaveTextContent('Esta reseña ya estaba oculta.');

        // Act: closed while the list is still loading, then the list arrives
        await user.keyboard('{Escape}');
        const heading = screen.getByRole('heading', { name: 'Reseñas' });
        expect(heading).toHaveFocus();
        await act(async () => resolveList({ data: { reviews: WITHOUT_SERGIO } }));

        // Assert
        await waitFor(() => expect(screen.queryByText('Comentario que se va a ocultar')).not.toBeInTheDocument());
        expect(heading).toHaveFocus();
        expect(document.body).not.toHaveFocus();
    });

    test('too many tries can be tried again: the button stays on', async () => {
        // Arrange
        const user = await renderSection();
        const box = await openDialog(user);
        hideReview.mockRejectedValue(apiError({ code: 'TOO_MANY_REQUESTS' }, 429));

        // Act
        await user.click(box.getByRole('button', { name: 'Ocultar reseña' }));

        // Assert
        expect(await box.findByRole('alert')).toHaveTextContent('Hiciste demasiados intentos. Espera unos minutos e intenta de nuevo');
        expect(box.getByRole('button', { name: 'Ocultar reseña' })).toBeEnabled();
        expect(getZoneReviews).toHaveBeenCalledTimes(1);
    });

    test('"Cancelar" closes the dialog without hiding anything and the focus goes back to its button', async () => {
        // Arrange
        const user = await renderSection();
        const box = await openDialog(user);

        // Act
        await user.click(box.getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(hideReview).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: HIDE_SERGIO })).toHaveFocus();
    });
});
