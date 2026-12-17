import { render, screen } from '@testing-library/react';
import StarRating from '../src/components/StarRating';
import ZoneRating from '../src/components/ZoneRating';
import { averageLabel, formatAverage, hasReviews, ratingLabel, reviewCountText } from '../src/utils/rating';

// #491 (HU-36): the stars of a review and the line of the average of a zone

describe('How the stars are written out (#491)', () => {
    test.each([
        [4.2857, '4,3'],
        [4, '4,0'],
        [5, '5,0'],
        [3.85, '3,9'],
    ])('the average %p is "%s"', (average, text) => {
        expect(formatAverage(average)).toBe(text);
    });

    test('one review is singular and more are plural', () => {
        expect(reviewCountText(1)).toBe('(1 reseña)');
        expect(reviewCountText(7)).toBe('(7 reseñas)');
    });

    test('the text of the average and of one review for a screen reader', () => {
        expect(averageLabel(3.857, 7)).toBe('Calificación promedio: 3,9 de 5, 7 reseñas');
        expect(averageLabel(5, 1)).toBe('Calificación promedio: 5,0 de 5, 1 reseña');
        expect(ratingLabel(4)).toBe('Calificación: 4 de 5 estrellas');
    });

    test('a zone has reviews only with an average and at least one review', () => {
        expect(hasReviews({ averageRating: 4.5, reviewCount: 2 })).toBe(true);
        expect(hasReviews({ averageRating: null, reviewCount: 0 })).toBe(false);
        expect(hasReviews({})).toBe(false);
    });
});

describe('StarRating (#491)', () => {
    test('is one picture with the number of stars', () => {
        // Act
        render(<StarRating rating={4} />);

        // Assert
        expect(screen.getByRole('img', { name: 'Calificación: 4 de 5 estrellas' })).toBeInTheDocument();
    });

    test.each([1, 4, 5])('draws %i full stars of 5', (rating) => {
        // Act
        const { container } = render(<StarRating rating={rating} />);

        // Assert
        const stars = container.querySelectorAll('svg');
        expect(stars).toHaveLength(5);
        expect(container.querySelectorAll('svg[data-filled="true"]')).toHaveLength(rating);
    });

    test('a full star is gold with the warning border, and an empty one only gray', () => {
        // Act
        const { container } = render(<StarRating rating={1} />);

        // Assert
        const [full, empty] = container.querySelectorAll('svg');
        expect(full).toHaveClass('fill-gold-500', 'text-warning');
        expect(empty).toHaveClass('fill-none', 'text-neutral-500');
        expect(empty).not.toHaveClass('fill-gold-500');
    });
});

describe('ZoneRating (#491)', () => {
    test('shows "3,9 (7 reseñas)" with one text for a screen reader', () => {
        // Act
        const { container } = render(<ZoneRating zone={{ averageRating: 3.857, reviewCount: 7 }} />);

        // Assert
        expect(screen.getByText('Calificación promedio: 3,9 de 5, 7 reseñas')).toBeInTheDocument();
        const visible = container.querySelector('p > span[aria-hidden="true"]');
        expect(visible).toHaveTextContent('3,9 (7 reseñas)');
    });

    test('with one review says "(1 reseña)"', () => {
        // Act
        render(<ZoneRating zone={{ averageRating: 5, reviewCount: 1 }} />);

        // Assert
        expect(screen.getByText('(1 reseña)')).toBeInTheDocument();
    });

    test('without reviews says "Sin reseñas todavía" and draws no star', () => {
        // Act
        const { container } = render(<ZoneRating zone={{ averageRating: null, reviewCount: 0 }} />);

        // Assert
        expect(screen.getByText('Sin reseñas todavía')).toBeInTheDocument();
        expect(container.querySelector('svg')).toBeNull();
    });
});
