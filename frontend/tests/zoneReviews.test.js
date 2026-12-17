import { useRef } from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ZoneReviews from '../src/components/ZoneReviews';
import useZoneReviews from '../src/hooks/useZoneReviews';
import { inUtc } from './helpers/pqrsTime';
import { getZoneReviews } from '../src/services/reviewService';

// #491 (HU-36): the section "Reseñas", with the real hook and the service
// mocked, so no test calls the real API
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn() }));

const review = (n, extra = {}) => ({
    id: `rev-${n}`,
    rating: 4,
    comment: `Comentario ${n}`,
    author: `Persona ${n}.`,
    ownerReply: null,
    repliedAt: null,
    createdAt: '2026-12-10T15:00:00.000Z',
    ...extra,
});
const many = (count) => Array.from({ length: count }, (_, i) => review(i + 1));
const answer = (reviews) => Promise.resolve({ data: { reviews } });
const failWith = (data) => Promise.reject(Object.assign(new Error('fail'), { response: data ? { status: 500, data } : undefined }));

function Section({ renderActions, renderAfter }) {
    const reviews = useZoneReviews('zone-1');
    const headingRef = useRef(null);
    return <ZoneReviews reviews={reviews} headingRef={headingRef} renderActions={renderActions} renderAfter={renderAfter} />;
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('The section "Reseñas" (#491)', () => {
    test('says "Cargando reseñas…" while it reads the reviews of the zone', async () => {
        // Arrange
        let resolve;
        getZoneReviews.mockReturnValue(new Promise((r) => { resolve = r; }));

        // Act
        render(<Section />);

        // Assert
        expect(screen.getByRole('status')).toHaveTextContent('Cargando reseñas…');
        expect(getZoneReviews).toHaveBeenCalledWith('zone-1');
        await act(async () => resolve({ data: { reviews: [] } }));
        expect(screen.queryByText('Cargando reseñas…')).not.toBeInTheDocument();
    });

    test('without reviews says "Esta zona todavía no tiene reseñas."', async () => {
        // Arrange
        getZoneReviews.mockReturnValue(answer([]));

        // Act
        render(<Section />);

        // Assert
        expect(await screen.findByText('Esta zona todavía no tiene reseñas.')).toBeInTheDocument();
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
    });

    test('a review shows its stars, its author, its date in Colombia and its comment', async () => {
        // Arrange: 8 p. m. of the 13th in Colombia is the 14th in UTC
        getZoneReviews.mockReturnValue(answer([review(1, { rating: 5, author: 'Laura M.', createdAt: '2026-12-14T01:00:00.000Z' })]));

        // Act
        render(<Section />);

        // Assert
        const item = within(await screen.findByRole('listitem'));
        expect(item.getByRole('img', { name: 'Calificación: 5 de 5 estrellas' })).toBeInTheDocument();
        expect(item.getByText('Laura M.')).toBeInTheDocument();
        expect(item.getByText('13 de dic de 2026')).toBeInTheDocument();
        expect(item.getByText('Comentario 1')).toHaveClass('whitespace-pre-line', 'break-words');
    });

    test('the dates are in the time of Colombia, also on a computer in UTC', async () => {
        await inUtc(async () => {
            // Arrange: 10 p. m. of the 13th and of the 14th in Colombia are the
            // 14th and the 15th in UTC
            getZoneReviews.mockReturnValue(answer([review(1, {
                createdAt: '2026-12-14T03:00:00.000Z',
                ownerReply: 'Gracias.',
                repliedAt: '2026-12-15T03:00:00.000Z',
            })]));

            // Act
            render(<Section />);

            // Assert
            const item = within(await screen.findByRole('listitem'));
            expect(item.getByText('13 de dic de 2026')).toBeInTheDocument();
            expect(item.getByText('· 14 de dic de 2026')).toBeInTheDocument();
        });
    });

    test('a review without a comment shows only its stars, author and date', async () => {
        // Arrange
        getZoneReviews.mockReturnValue(answer([review(1, { comment: null })]));

        // Act
        render(<Section />);

        // Assert
        const item = await screen.findByRole('listitem');
        expect(item.querySelectorAll('p')).toHaveLength(0);
    });

    test('the reply of the administrator goes under the review with its date', async () => {
        // Arrange
        getZoneReviews.mockReturnValue(answer([review(1, { ownerReply: 'Gracias por venir.', repliedAt: '2026-12-12T15:00:00.000Z' })]));

        // Act
        render(<Section />);

        // Assert
        const item = within(await screen.findByRole('listitem'));
        expect(item.getByText('Respuesta del administrador')).toBeInTheDocument();
        expect(item.getByText('· 12 de dic de 2026')).toBeInTheDocument();
        expect(item.getByText('Gracias por venir.')).toHaveClass('whitespace-pre-line');
        // Indented only from 640 px, so it keeps its width at 320 px
        const box = item.getByText('Gracias por venir.').parentElement;
        expect(box).toHaveClass('sm:ml-6');
        expect(box).not.toHaveClass('ml-6');
    });

    test('shows 5 reviews and "Ver más reseñas" shows 5 more, with the focus on the first new one', async () => {
        // Arrange
        const user = userEvent.setup();
        getZoneReviews.mockReturnValue(answer(many(12)));
        render(<Section />);
        expect(await screen.findAllByRole('listitem')).toHaveLength(5);

        // Act
        await user.click(screen.getByRole('button', { name: 'Ver más reseñas' }));

        // Assert
        const items = screen.getAllByRole('listitem');
        expect(items).toHaveLength(10);
        expect(items[5]).toHaveFocus();
        expect(items[5]).toHaveTextContent('Comentario 6');
    });

    test('"Ver más reseñas" disappears when all the reviews are shown', async () => {
        // Arrange
        const user = userEvent.setup();
        getZoneReviews.mockReturnValue(answer(many(7)));
        render(<Section />);
        await screen.findAllByRole('listitem');

        // Act
        await user.click(screen.getByRole('button', { name: 'Ver más reseñas' }));

        // Assert
        expect(screen.getAllByRole('listitem')).toHaveLength(7);
        expect(screen.queryByRole('button', { name: 'Ver más reseñas' })).not.toBeInTheDocument();
    });

    test('with exactly 5 reviews there is no "Ver más reseñas"', async () => {
        // Arrange
        getZoneReviews.mockReturnValue(answer(many(5)));

        // Act
        render(<Section />);

        // Assert
        expect(await screen.findAllByRole('listitem')).toHaveLength(5);
        expect(screen.queryByRole('button', { name: 'Ver más reseñas' })).not.toBeInTheDocument();
    });

    test('a failed load says why, with "Reintentar"', async () => {
        // Arrange
        getZoneReviews.mockReturnValue(failWith({ code: 'INTERNAL_ERROR' }));

        // Act
        render(<Section />);

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar las reseñas. Intenta de nuevo.');
        expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
    });

    test('when the server does not answer, the message says so', async () => {
        // Arrange
        getZoneReviews.mockReturnValue(failWith(null));

        // Act
        render(<Section />);

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar las reseñas. El servidor no respondió. Intenta de nuevo en unos segundos.');
    });

    test('"Reintentar" reads the reviews again and leaves the focus on the title', async () => {
        // Arrange
        const user = userEvent.setup();
        getZoneReviews.mockReturnValueOnce(failWith({ code: 'INTERNAL_ERROR' })).mockReturnValueOnce(answer(many(2)));
        render(<Section />);
        await screen.findByRole('alert');

        // Act
        await user.click(screen.getByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(screen.getByRole('heading', { name: 'Reseñas' })).toHaveFocus();
        expect(await screen.findAllByRole('listitem')).toHaveLength(2);
        expect(getZoneReviews).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    test('each screen adds its buttons to each review', async () => {
        // Arrange
        getZoneReviews.mockReturnValue(answer([review(1, { author: 'Camila' })]));

        // Act
        render(
            <Section
                renderActions={(r) => <button type="button">{`Ocultar la reseña de ${r.author}`}</button>}
                renderAfter={(r) => <button type="button">{`Responder la reseña de ${r.author}`}</button>}
            />,
        );

        // Assert
        const item = within(await screen.findByRole('listitem'));
        expect(item.getByRole('button', { name: 'Ocultar la reseña de Camila' })).toBeInTheDocument();
        expect(item.getByRole('button', { name: 'Responder la reseña de Camila' })).toBeInTheDocument();
    });
});
