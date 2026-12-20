import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MyParkingReviews from '../src/components/MyParkingReviews';
import { getZoneReviews, replyToReview } from '../src/services/reviewService';

// #491 (HU-36 AC-06): the section "Reseñas" of "Mi parqueadero", where the
// administrator of the zone replies once to each review. The screen does not
// call the real API.
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn(), replyToReview: jest.fn() }));

const review = (id, rating, author, extra = {}) => ({
    id,
    rating,
    comment: `Comentario de ${author}`,
    author,
    ownerReply: null,
    repliedAt: null,
    createdAt: '2026-12-13T15:00:00.000Z',
    ...extra,
});
const LAURA = review('rev-laura', 5, 'Laura M.');
const ANDRES = review('rev-andres', 3, 'Andrés R.', { ownerReply: 'Gracias por contarnos.', repliedAt: '2026-12-12T15:00:00.000Z' });
const CAMILA = review('rev-camila', 4, 'Camila');
// 5 + 3 + 4 + 5 + 4 + 1 + 5 = 27 stars in 7 reviews: 3,9
const SEVEN = [LAURA, ANDRES, CAMILA, review('r4', 5, 'Jorge P.'), review('r5', 4, 'Natalia G.'), review('r6', 1, 'Sergio T.'), review('r7', 5, 'Ana L.')];

const REPLY_LAURA = 'Responder la reseña de Laura M.';
const answer = (reviews) => Promise.resolve({ data: { reviews } });
const apiError = (data, status = 409) => Object.assign(new Error('fail'), { response: { status, data } });

async function renderSection(reviews = [LAURA, ANDRES, CAMILA]) {
    getZoneReviews.mockReturnValue(answer(reviews));
    const user = userEvent.setup();
    render(<MyParkingReviews zoneId="zone-1" />);
    await screen.findAllByRole('listitem');
    return user;
}

async function openReply(user, text) {
    await user.click(screen.getByRole('button', { name: REPLY_LAURA }));
    const form = within(screen.getByRole('form', { name: REPLY_LAURA }));
    if (text) await user.type(form.getByRole('textbox', { name: 'Tu respuesta' }), text);
    return form;
}

const dialog = () => screen.getByRole('alertdialog', { name: '¿Publicar tu respuesta?' });

beforeEach(() => {
    jest.clearAllMocks();
});

describe('"Responder" in "Mi parqueadero" (#491)', () => {
    test('the average comes from the visible reviews: "3,9 (7 reseñas)"', async () => {
        // Act
        await renderSection(SEVEN);

        // Assert
        const section = within(screen.getByRole('region', { name: 'Reseñas' }));
        expect(section.getByText('Calificación promedio: 3,9 de 5, 7 reseñas')).toBeInTheDocument();
        expect(section.getByText('(7 reseñas)')).toBeInTheDocument();
    });

    test('without reviews it says it once: no average beside the title', async () => {
        // Arrange
        getZoneReviews.mockReturnValue(answer([]));

        // Act
        render(<MyParkingReviews zoneId="zone-1" />);

        // Assert
        expect(await screen.findByText('Esta zona todavía no tiene reseñas.')).toBeInTheDocument();
        expect(screen.queryByText('Sin reseñas todavía')).not.toBeInTheDocument();
        expect(screen.queryByText(/Calificación promedio/)).not.toBeInTheDocument();
    });

    test('only a review without a reply has "Responder", closed and with the name of its author', async () => {
        // Act
        await renderSection();

        // Assert
        expect(screen.getByRole('button', { name: REPLY_LAURA })).toHaveAttribute('aria-expanded', 'false');
        expect(screen.getByRole('button', { name: 'Responder la reseña de Camila' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Responder la reseña de Andrés R.' })).not.toBeInTheDocument();
    });

    test('"Responder" opens the form with the focus on the field, its hint and its counter', async () => {
        // Arrange
        const user = await renderSection();

        // Act
        const form = await openReply(user);

        // Assert
        const button = screen.getByRole('button', { name: REPLY_LAURA });
        expect(button).toHaveAttribute('aria-expanded', 'true');
        expect(button).toHaveAttribute('aria-controls', screen.getByRole('form', { name: REPLY_LAURA }).id);
        const field = form.getByRole('textbox', { name: 'Tu respuesta' });
        expect(field).toHaveFocus();
        expect(field).toBeRequired();
        expect(field).toHaveClass('focus:ring-2', 'focus:ring-parkea-600', 'border-neutral-200');
        // Indented only from 640 px, so the field keeps its width at 320 px
        const replyForm = screen.getByRole('form', { name: REPLY_LAURA });
        expect(replyForm).toHaveClass('sm:ml-6');
        expect(replyForm).not.toHaveClass('ml-6');
        expect(field).toHaveAccessibleDescription('Solo puedes responder una vez. Después no podrás editar la respuesta. 0 de 500 caracteres');
    });

    test('an empty reply says "Escribe una respuesta." and does not open the dialog', async () => {
        // Arrange
        const user = await renderSection();
        const form = await openReply(user, '   ');

        // Act
        await user.click(form.getByRole('button', { name: 'Revisar respuesta' }));

        // Assert
        expect(form.getByText('Escribe una respuesta.')).toBeInTheDocument();
        expect(form.getByRole('textbox', { name: 'Tu respuesta' })).toHaveFocus();
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    test('a reply of only invisible characters asks to write one, like the API', async () => {
        // Arrange
        const user = await renderSection();
        const form = await openReply(user);
        await user.click(form.getByRole('textbox', { name: 'Tu respuesta' }));
        await user.paste('\u200B\u2800');

        // Act
        await user.click(form.getByRole('button', { name: 'Revisar respuesta' }));

        // Assert
        expect(form.getByText('Escribe una respuesta.')).toBeInTheDocument();
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    test('the reply is sent and shown without control characters', async () => {
        // Arrange
        const user = await renderSection();
        const form = await openReply(user);
        await user.click(form.getByRole('textbox', { name: 'Tu respuesta' }));
        await user.paste(' Gracias\u0001 ');
        await user.click(form.getByRole('button', { name: 'Revisar respuesta' }));
        expect(within(dialog()).getByText('Gracias')).toBeInTheDocument();
        replyToReview.mockResolvedValue({ data: {} });

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar respuesta' }));

        // Assert
        expect(replyToReview).toHaveBeenCalledWith('rev-laura', 'Gracias');
    });

    test('"Cancelar" closes the form and the focus goes back to "Responder"', async () => {
        // Arrange
        const user = await renderSection();
        const form = await openReply(user, 'Hola');

        // Act
        await user.click(form.getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(screen.queryByRole('form', { name: REPLY_LAURA })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: REPLY_LAURA })).toHaveFocus();
    });

    test('the dialog shows the reply as it will look, and publishing it says "Publicamos tu respuesta." with the focus', async () => {
        // Arrange
        const user = await renderSection();
        const form = await openReply(user, '  ¡Gracias, Laura!  ');
        await user.click(form.getByRole('button', { name: 'Revisar respuesta' }));
        const box = within(dialog());
        expect(box.getByText('Después de publicarla no podrás editarla ni borrarla.')).toBeInTheDocument();
        expect(box.getByText('¡Gracias, Laura!')).toHaveClass('whitespace-pre-line', 'break-words');
        expect(box.getByRole('button', { name: 'Seguir editando' })).toHaveFocus();
        replyToReview.mockResolvedValue({ data: {} });
        getZoneReviews.mockReturnValue(answer([{ ...LAURA, ownerReply: '¡Gracias, Laura!', repliedAt: '2026-12-16T15:00:00.000Z' }, ANDRES, CAMILA]));

        // Act
        await user.click(box.getByRole('button', { name: 'Publicar respuesta' }));

        // Assert
        expect(replyToReview).toHaveBeenCalledWith('rev-laura', '¡Gracias, Laura!');
        const notice = await screen.findByText('Publicamos tu respuesta.');
        await waitFor(() => expect(notice).toHaveFocus());
        expect(notice).toHaveClass('bg-parkea-50', 'text-caption');
        expect(await screen.findByText('· 16 de dic de 2026')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: REPLY_LAURA })).not.toBeInTheDocument();
        expect(getZoneReviews).toHaveBeenCalledTimes(2);
    });

    test('a word that is not allowed closes the dialog and goes under the field, with the text kept', async () => {
        // Arrange
        const user = await renderSection();
        const form = await openReply(user, 'Texto');
        await user.click(form.getByRole('button', { name: 'Revisar respuesta' }));
        replyToReview.mockRejectedValue(apiError({ code: 'VALIDATION_ERROR', errors: [{ path: 'reply', msg: 'reply contains a word that is not allowed' }] }, 400));

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar respuesta' }));

        // Assert
        expect(await form.findByText('La respuesta tiene palabras no permitidas.')).toBeInTheDocument();
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        const field = form.getByRole('textbox', { name: 'Tu respuesta' });
        expect(field).toHaveValue('Texto');
        expect(field).toHaveAttribute('aria-invalid', 'true');
        await waitFor(() => expect(field).toHaveFocus());
    });

    test('a reply of another administrator stays in the dialog, turns off the button and shows his reply behind', async () => {
        // Arrange
        const user = await renderSection();
        const form = await openReply(user, 'Gracias');
        await user.click(form.getByRole('button', { name: 'Revisar respuesta' }));
        replyToReview.mockRejectedValue(apiError({ code: 'REVIEW_ALREADY_ANSWERED' }));
        getZoneReviews.mockReturnValue(answer([{ ...LAURA, ownerReply: 'Respuesta del otro dueño.', repliedAt: '2026-12-16T15:00:00.000Z' }, ANDRES, CAMILA]));

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar respuesta' }));

        // Assert
        expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Esta reseña ya tiene una respuesta.');
        expect(within(dialog()).getByRole('button', { name: 'Publicar respuesta' })).toBeDisabled();
        expect(await screen.findByText('Respuesta del otro dueño.')).toBeInTheDocument();
    });

    test('after a reply of another administrator, closing the dialog closes the form', async () => {
        // Arrange: the review stays in the list, now with the other reply
        const user = await renderSection();
        const form = await openReply(user, 'Gracias');
        await user.click(form.getByRole('button', { name: 'Revisar respuesta' }));
        replyToReview.mockRejectedValue(apiError({ code: 'REVIEW_ALREADY_ANSWERED' }));
        getZoneReviews.mockReturnValue(answer([{ ...LAURA, ownerReply: 'Respuesta del otro dueño.', repliedAt: '2026-12-16T15:00:00.000Z' }, ANDRES, CAMILA]));
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar respuesta' }));
        expect(await screen.findByText('Respuesta del otro dueño.')).toBeInTheDocument();

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Cerrar' }));

        // Assert
        expect(screen.queryByRole('form', { name: REPLY_LAURA })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: REPLY_LAURA })).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Reseñas' })).toHaveFocus();
    });

    test('closing that dialog closes the form and leaves the focus on the title "Reseñas"', async () => {
        // Arrange
        const user = await renderSection();
        const form = await openReply(user, 'Gracias');
        await user.click(form.getByRole('button', { name: 'Revisar respuesta' }));
        replyToReview.mockRejectedValue(apiError({ code: 'REVIEW_NOT_FOUND' }, 404));
        getZoneReviews.mockReturnValue(answer([ANDRES, CAMILA]));
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar respuesta' }));
        expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Esta reseña ya no está disponible.');
        await waitFor(() => expect(screen.queryByText('Comentario de Laura M.')).not.toBeInTheDocument());

        expect(within(dialog()).queryByRole('button', { name: 'Seguir editando' })).not.toBeInTheDocument();

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Cerrar' }));

        // Assert
        expect(screen.queryByRole('form', { name: REPLY_LAURA })).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Reseñas' })).toHaveFocus();
    });

    test('when the server does not answer, the button stays on to try again', async () => {
        // Arrange
        const user = await renderSection();
        const form = await openReply(user, 'Gracias');
        await user.click(form.getByRole('button', { name: 'Revisar respuesta' }));
        replyToReview.mockRejectedValue(new Error('Network Error'));

        // Act
        await user.click(within(dialog()).getByRole('button', { name: 'Publicar respuesta' }));

        // Assert
        expect(await within(dialog()).findByRole('alert')).toHaveTextContent('El servidor no respondió. Intenta de nuevo en unos segundos');
        expect(within(dialog()).getByRole('button', { name: 'Publicar respuesta' })).toBeEnabled();
        expect(getZoneReviews).toHaveBeenCalledTimes(1);
    });
});
