import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Reservations from '../src/pages/Reservations';
import { getReservations } from '../src/services/reservationService';
import { createReview } from '../src/services/reviewService';

// #491 (HU-36 AC-01): "Calificar" in "Mis reservas", with its dialog and the
// errors of the API. The screen does not call the real API.
jest.mock('../src/services/reservationService', () => ({ getReservations: jest.fn(), cancelReservation: jest.fn() }));
jest.mock('../src/services/reviewService', () => ({ createReview: jest.fn() }));

const row = (id, zoneName, values) => ({
    id,
    spotNumber: 12,
    spotVehicleType: 'car',
    startTime: '2026-12-13T19:00:00.000Z',
    endTime: '2026-12-13T21:00:00.000Z',
    openEnded: false,
    openStay: null,
    zone: { id: 'zone-1', name: zoneName, address: 'Carrera 8 # 21-30' },
    vehicle: { id: 'vehicle-1', plate: 'ABC123', brand: 'Mazda', model: '3', color: 'Gris', vehicleType: 'car' },
    amount: 6000,
    amountType: 'paid',
    extensions: 0,
    appliedHourlyRate: 3000,
    paymentStatus: 'Paid',
    holdExpiresAt: null,
    status: 'Finished',
    hasReview: false,
    ...values,
});
const TO_RATE = row('a3f9c21b-1111-4111-8111-111111111111', 'Parque Olaya');
const RATED = row('7b21e04c-2222-4222-8222-222222222222', 'La Popa', { hasReview: true });
const CANCELLED = row('c90d1452-3333-4333-8333-333333333333', 'Centro', { status: 'Cancelled', hasReview: false, paymentStatus: 'Refunded' });

const RATE = 'Calificar la reserva A3F9C21B en Parque Olaya';

const answer = (reservations) => {
    getReservations.mockResolvedValue({
        data: { reservations, pagination: { page: 1, limit: 10, total: reservations.length, totalPages: 1 } },
    });
};
const apiError = (data, status = 409) => Object.assign(new Error('fail'), { response: { status, data } });

async function openForm(reservations = [TO_RATE]) {
    answer(reservations);
    const user = userEvent.setup();
    render(
        <MemoryRouter>
            <Reservations />
        </MemoryRouter>,
    );
    // The list shows each reservation twice (the table and the cards): the
    // tests use the card, which is the last one
    const buttons = await screen.findAllByRole('button', { name: RATE });
    await user.click(buttons[buttons.length - 1]);
    const forms = screen.getAllByRole('form', { name: RATE });
    return { user, form: within(forms[forms.length - 1]) };
}

const dialog = () => screen.getByRole('alertdialog', { name: '¿Publicar tu reseña?' });

beforeEach(() => {
    jest.clearAllMocks();
});

describe('"Calificar" in "Mis reservas" (#491)', () => {
    test('a Finished reservation without a review shows "Calificar", closed', async () => {
        // Arrange
        answer([TO_RATE, RATED, CANCELLED]);

        // Act
        render(<MemoryRouter><Reservations /></MemoryRouter>);

        // Assert
        const buttons = await screen.findAllByRole('button', { name: RATE });
        expect(buttons).toHaveLength(2);
        buttons.forEach((button) => expect(button).toHaveAttribute('aria-expanded', 'false'));
        expect(screen.queryByRole('form', { name: RATE })).not.toBeInTheDocument();
    });

    test('a reservation with a review says "Ya calificaste esta reserva." and has no "Calificar"', async () => {
        // Arrange
        answer([RATED, CANCELLED]);

        // Act
        render(<MemoryRouter><Reservations /></MemoryRouter>);

        // Assert
        expect(await screen.findAllByText('Ya calificaste esta reserva.')).toHaveLength(2);
        expect(screen.queryByRole('button', { name: /^Calificar/ })).not.toBeInTheDocument();
    });

    test('"Calificar" opens the form with aria-expanded and the focus on the stars', async () => {
        // Act
        const { form } = await openForm();

        // Assert
        const buttons = screen.getAllByRole('button', { name: RATE });
        expect(buttons[1]).toHaveAttribute('aria-expanded', 'true');
        expect(buttons[1]).toHaveAttribute('aria-controls', screen.getAllByRole('form', { name: RATE })[1].id);
        expect(form.getByRole('radio', { name: '1 estrella' })).toHaveFocus();
        expect(form.getByRole('group', { name: 'Calificación' })).toBeInTheDocument();
        form.getAllByRole('radio').forEach((radio) => expect(radio).toBeRequired());
        expect(form.getByText('(opcional)')).toHaveClass('text-neutral-600', 'font-normal');
        // The field looks like the others of the app: the green ring of the focus
        expect(form.getByLabelText('Comentario (opcional)')).toHaveClass('focus:ring-2', 'focus:ring-parkea-600', 'border-neutral-200');
    });

    test('before choosing nothing is said under the stars, and after "4 de 5 estrellas"', async () => {
        // Arrange
        const { user, form } = await openForm();
        expect(form.queryByText(/de 5 estrellas/)).not.toBeInTheDocument();

        // Act
        await user.click(form.getByRole('radio', { name: '4 estrellas' }));

        // Assert
        expect(form.getByText('4 de 5 estrellas')).toBeInTheDocument();
        expect(form.getByRole('radio', { name: '4 estrellas' })).toBeChecked();
    });

    test('the counter counts like the API: an emoji is one', async () => {
        // Arrange
        const { user, form } = await openForm();

        // Act
        await user.type(form.getByLabelText('Comentario (opcional)'), 'Rápido y seguro. 🛵');

        // Assert
        expect(form.getByText('18 de 500 caracteres')).toBeInTheDocument();
        expect(form.getByLabelText('Comentario (opcional)')).not.toHaveAttribute('maxLength');
    });

    test('"Revisar reseña" without stars says "Elige de 1 a 5 estrellas." with the focus on the stars', async () => {
        // Arrange
        const { user, form } = await openForm();
        await user.click(form.getByRole('textbox'));

        // Act
        await user.click(form.getByRole('button', { name: 'Revisar reseña' }));

        // Assert
        expect(form.getByText('Elige de 1 a 5 estrellas.')).toBeInTheDocument();
        expect(form.getByRole('radio', { name: '1 estrella' })).toHaveFocus();
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    test('a comment of 501 characters is not sent', async () => {
        // Arrange
        const { user, form } = await openForm();
        await user.click(form.getByRole('radio', { name: '3 estrellas' }));
        const field = form.getByLabelText('Comentario (opcional)');
        await user.click(field);
        await user.paste('a'.repeat(501));

        // Act
        await user.click(form.getByRole('button', { name: 'Revisar reseña' }));

        // Assert
        expect(form.getByText('El comentario puede tener máximo 500 caracteres.')).toBeInTheDocument();
        expect(field).toHaveFocus();
        expect(field).toHaveAttribute('aria-invalid', 'true');
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    test('the dialog shows the review as it will look, with the focus on "Seguir editando"', async () => {
        // Arrange
        const { user, form } = await openForm();
        await user.click(form.getByRole('radio', { name: '4 estrellas' }));
        await user.type(form.getByLabelText('Comentario (opcional)'), 'Muy fácil de encontrar.');

        // Act
        await user.click(form.getByRole('button', { name: 'Revisar reseña' }));

        // Assert
        const box = within(dialog());
        expect(box.getByText('Después de publicarla no podrás editarla ni borrarla.')).toBeInTheDocument();
        expect(box.getByRole('img', { name: 'Calificación: 4 de 5 estrellas' })).toBeInTheDocument();
        expect(box.getByText('Muy fácil de encontrar.')).toHaveClass('whitespace-pre-line', 'break-words');
        expect(box.getByRole('button', { name: 'Seguir editando' })).toHaveFocus();
        expect(createReview).not.toHaveBeenCalled();
    });

    test('Escape works as "Seguir editando" and keeps what was written', async () => {
        // Arrange
        const { user, form } = await openForm();
        await user.click(form.getByRole('radio', { name: '5 estrellas' }));
        await user.type(form.getByLabelText('Comentario (opcional)'), 'Bien');
        await user.click(form.getByRole('button', { name: 'Revisar reseña' }));

        // Act
        await user.keyboard('{Escape}');

        // Assert
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(form.getByLabelText('Comentario (opcional)')).toHaveValue('Bien');
        expect(form.getByRole('radio', { name: '5 estrellas' })).toBeChecked();
    });

    test('"Publicar reseña" sends it, closes the form and says so with the focus, and reads the list again', async () => {
        // Arrange
        const { user, form } = await openForm();
        await user.click(form.getByRole('radio', { name: '4 estrellas' }));
        await user.type(form.getByLabelText('Comentario (opcional)'), '  Muy bien  ');
        await user.click(form.getByRole('button', { name: 'Revisar reseña' }));
        createReview.mockResolvedValue({ data: {} });
        answer([{ ...TO_RATE, hasReview: true }]);

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar reseña' }));

        // Assert
        expect(createReview).toHaveBeenCalledWith(TO_RATE.id, { rating: 4, comment: 'Muy bien' });
        const message = await screen.findByText('Publicamos tu reseña. Gracias por contarnos cómo te fue.');
        expect(message).toHaveFocus();
        expect(message).toHaveClass('bg-parkea-50', 'text-caption');
        expect(screen.queryByRole('form', { name: RATE })).not.toBeInTheDocument();
        expect(await screen.findAllByText('Ya calificaste esta reserva.')).toHaveLength(2);
        expect(getReservations).toHaveBeenCalledTimes(2);
    });

    test('a word that is not allowed closes the dialog and goes under the comment, with the focus there', async () => {
        // Arrange
        const { user, form } = await openForm();
        await user.click(form.getByRole('radio', { name: '2 estrellas' }));
        await user.type(form.getByLabelText('Comentario (opcional)'), 'Texto');
        await user.click(form.getByRole('button', { name: 'Revisar reseña' }));
        createReview.mockRejectedValue(apiError({ code: 'VALIDATION_ERROR', errors: [{ path: 'comment', msg: 'comment contains a word that is not allowed' }] }, 400));

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar reseña' }));

        // Assert
        expect(await form.findByText('El comentario tiene palabras no permitidas.')).toBeInTheDocument();
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        const field = form.getByLabelText('Comentario (opcional)');
        expect(field).toHaveValue('Texto');
        await waitFor(() => expect(field).toHaveFocus());
    });

    test('an answer that cannot be fixed stays in the dialog, turns off "Publicar reseña" and reads the list again', async () => {
        // Arrange
        const { user, form } = await openForm();
        await user.click(form.getByRole('radio', { name: '4 estrellas' }));
        await user.click(form.getByRole('button', { name: 'Revisar reseña' }));
        createReview.mockRejectedValue(apiError({ code: 'REVIEW_ALREADY_EXISTS' }));
        answer([{ ...TO_RATE, hasReview: true }]);

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar reseña' }));

        // Assert
        expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Esta reserva ya tiene una reseña.');
        expect(within(dialog()).getByRole('button', { name: 'Publicar reseña' })).toBeDisabled();
        await waitFor(() => expect(getReservations).toHaveBeenCalledTimes(2));
    });

    test('closing that dialog closes the form and leaves the focus on the title "Mis reservas"', async () => {
        // Arrange
        const { user, form } = await openForm();
        await user.click(form.getByRole('radio', { name: '4 estrellas' }));
        await user.click(form.getByRole('button', { name: 'Revisar reseña' }));
        createReview.mockRejectedValue(apiError({ code: 'REVIEW_OWN_ZONE' }, 403));
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar reseña' }));
        expect(await within(dialog()).findByRole('alert')).toHaveTextContent('No puedes calificar una zona que administras.');

        expect(within(dialog()).queryByRole('button', { name: 'Seguir editando' })).not.toBeInTheDocument();

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Cerrar' }));

        // Assert
        expect(screen.queryByRole('form', { name: RATE })).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 1, name: 'Mis reservas' })).toHaveFocus();
    });

    test('too many tries can be tried again: "Publicar reseña" stays on', async () => {
        // Arrange
        const { user, form } = await openForm();
        await user.click(form.getByRole('radio', { name: '4 estrellas' }));
        await user.click(form.getByRole('button', { name: 'Revisar reseña' }));
        createReview.mockRejectedValueOnce(apiError({ code: 'TOO_MANY_REQUESTS' }, 429)).mockResolvedValueOnce({ data: {} });

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar reseña' }));

        // Assert
        expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Hiciste demasiados intentos. Espera unos minutos e intenta de nuevo');
        const publish = within(dialog()).getByRole('button', { name: 'Publicar reseña' });
        expect(publish).toBeEnabled();
        await user.click(publish);
        expect(await screen.findByText('Publicamos tu reseña. Gracias por contarnos cómo te fue.')).toBeInTheDocument();
        expect(createReview).toHaveBeenCalledTimes(2);
    });

    test('"Cancelar" closes the form and the focus goes back to "Calificar"', async () => {
        // Arrange
        const { user, form } = await openForm();

        // Act
        await user.click(form.getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(screen.queryByRole('form', { name: RATE })).not.toBeInTheDocument();
        const buttons = screen.getAllByRole('button', { name: RATE });
        expect(buttons[1]).toHaveFocus();
        expect(buttons[1]).toHaveAttribute('aria-expanded', 'false');
    });

    test('"Calificar" again starts an empty form, without the stars or the text of before', async () => {
        // Arrange
        const { user, form } = await openForm();
        await user.click(form.getByRole('radio', { name: '4 estrellas' }));
        await user.type(form.getByLabelText('Comentario (opcional)'), 'Borrador');
        await user.click(form.getByRole('button', { name: 'Cancelar' }));

        // Act
        const buttons = screen.getAllByRole('button', { name: RATE });
        await user.click(buttons[buttons.length - 1]);

        // Assert
        const forms = screen.getAllByRole('form', { name: RATE });
        const again = within(forms[forms.length - 1]);
        expect(again.getByRole('radio', { name: '4 estrellas' })).not.toBeChecked();
        expect(again.getByLabelText('Comentario (opcional)')).toHaveValue('');
        expect(again.getByText('0 de 500 caracteres')).toBeInTheDocument();
    });
});

describe('The table and the cards share one draft and one dialog (#491)', () => {
    async function openBoth() {
        answer([TO_RATE]);
        const user = userEvent.setup();
        render(<MemoryRouter><Reservations /></MemoryRouter>);
        const buttons = await screen.findAllByRole('button', { name: RATE });
        await user.click(buttons[0]);
        const [row, card] = screen.getAllByRole('form', { name: RATE });
        return { user, row: within(row), card: within(card) };
    }

    test('what is written in the table is in the card too, so a change of width loses nothing', async () => {
        // Arrange
        const { user, row, card } = await openBoth();

        // Act
        await user.click(row.getByRole('radio', { name: '3 estrellas' }));
        await user.type(row.getByLabelText('Comentario (opcional)'), 'Bien ubicado');

        // Assert
        expect(card.getByRole('radio', { name: '3 estrellas' })).toBeChecked();
        expect(card.getByLabelText('Comentario (opcional)')).toHaveValue('Bien ubicado');
        expect(card.getByText('12 de 500 caracteres')).toBeInTheDocument();
    });

    test('the errors are in both forms too', async () => {
        // Arrange
        const { user, row, card } = await openBoth();

        // Act
        await user.click(row.getByRole('button', { name: 'Revisar reseña' }));

        // Assert
        expect(row.getByText('Elige de 1 a 5 estrellas.')).toBeInTheDocument();
        expect(card.getByText('Elige de 1 a 5 estrellas.')).toBeInTheDocument();
    });

    test('there is only one dialog, outside the table and the cards', async () => {
        // Arrange
        const { user, row } = await openBoth();
        await user.click(row.getByRole('radio', { name: '4 estrellas' }));

        // Act
        await user.click(row.getByRole('button', { name: 'Revisar reseña' }));

        // Assert
        const dialogs = screen.getAllByRole('alertdialog', { name: '¿Publicar tu reseña?' });
        expect(dialogs).toHaveLength(1);
        expect(dialogs[0].closest('table')).toBeNull();
        expect(dialogs[0].closest('ul')).toBeNull();
        expect(dialogs[0].closest('form')).toBeNull();
    });

    test('closing the dialog puts the focus on "Revisar reseña" of the form that is shown', async () => {
        // Arrange: the dialog opens from the card, then the width changes and
        // the row of the table is the one shown
        const { user, row, card } = await openBoth();
        await user.click(card.getByRole('radio', { name: '4 estrellas' }));
        await user.click(card.getByRole('button', { name: 'Revisar reseña' }));
        const shown = row.getByRole('button', { name: 'Revisar reseña' });
        shown.getClientRects = () => [{ width: 120, height: 40 }];

        // Act
        await user.keyboard('{Escape}');

        // Assert
        expect(shown).toHaveFocus();
    });

    test('when the width changes on the stars, the focus goes to the same star of the form that is shown', async () => {
        // Arrange: a star of the row has the focus; then the width changes,
        // the row is hidden and the card is shown
        const { user, row, card } = await openBoth();
        const focused = row.getByRole('radio', { name: '3 estrellas' });
        await user.click(focused);
        card.getByRole('radio', { name: '3 estrellas' }).getClientRects = () => [{ width: 44, height: 44 }];

        // Act
        focused.blur();
        await user.keyboard('{ArrowRight}');

        // Assert: the arrows keep working in the card
        const next = card.getByRole('radio', { name: '4 estrellas' });
        expect(next).toHaveFocus();
        expect(next).toBeChecked();
    });

    test('when the width changes on the comment, the focus and the place of the cursor go to the comment that is shown', async () => {
        // Arrange
        const { user, row, card } = await openBoth();
        const focused = row.getByLabelText('Comentario (opcional)');
        await user.type(focused, 'Bien ubicado');
        focused.setSelectionRange(4, 4);
        const shown = card.getByLabelText('Comentario (opcional)');
        shown.getClientRects = () => [{ width: 300, height: 100 }];

        // Act
        focused.blur();

        // Assert
        expect(shown).toHaveFocus();
        expect(shown).toHaveValue('Bien ubicado');
        expect(shown.selectionStart).toBe(4);
        expect(shown.selectionEnd).toBe(4);
    });
});
