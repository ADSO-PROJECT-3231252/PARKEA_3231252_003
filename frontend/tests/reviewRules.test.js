import { translateError } from '../src/utils/errorMessages';
import {
    REVIEW_MESSAGES,
    buildReviewPayload,
    hasVisibleText,
    mapReviewApiError,
    reviewCounter,
    validateReply,
    validateReviewForm,
} from '../src/utils/reviews';

// #491 (HU-36): the rules of the forms of a review and of a reply, and what
// each error of the API (#490) shows

const apiError = (data) => ({ response: { status: 400, data } });
const validation = (...errors) => apiError({ code: 'VALIDATION_ERROR', errors });

describe('The texts of the errors of the reviews (#491)', () => {
    test.each([
        ['RESERVATION_NOT_FINISHED', 'Solo puedes calificar una reserva finalizada.'],
        ['REVIEW_ALREADY_EXISTS', 'Esta reserva ya tiene una reseña.'],
        ['REVIEW_OWN_ZONE', 'No puedes calificar una zona que administras.'],
        ['REVIEW_ALREADY_ANSWERED', 'Esta reseña ya tiene una respuesta.'],
        ['REVIEW_ALREADY_HIDDEN', 'Esta reseña ya estaba oculta.'],
        ['REVIEW_NOT_FOUND', 'Esta reseña ya no está disponible.'],
    ])('translates %s', (code, text) => {
        expect(translateError(code)).toBe(text);
    });
});

describe('The counter of a comment or a reply (#491)', () => {
    test('counts an emoji as one character, like the API', () => {
        // Act
        const counter = reviewCounter('Rápido y seguro. 🛵');

        // Assert: 19 with text.length
        expect(counter).toBe('18 de 500 caracteres');
    });

    test('does not count the spaces of the ends', () => {
        expect(reviewCounter('  Hola  ')).toBe('4 de 500 caracteres');
    });
});

describe('The form "Calificar" (#491)', () => {
    test('without stars asks for them', () => {
        // Act
        const errors = validateReviewForm({ rating: null, comment: '' });

        // Assert
        expect(errors).toEqual({ rating: 'Elige de 1 a 5 estrellas.' });
    });

    test.each([1, 5])('%i stars and no comment have no errors', (rating) => {
        expect(validateReviewForm({ rating, comment: '' })).toEqual({});
    });

    test.each([0, 6, 2.5, '4'])('%p is not a valid number of stars', (rating) => {
        expect(validateReviewForm({ rating, comment: '' }).rating).toBe(REVIEW_MESSAGES.rating);
    });

    test('500 characters are allowed and 501 are not, with emojis counted as one', () => {
        // Arrange
        const at = `${'a'.repeat(499)}🛵`;
        const over = `${'a'.repeat(500)}🛵`;

        // Act
        const atErrors = validateReviewForm({ rating: 3, comment: at });
        const overErrors = validateReviewForm({ rating: 3, comment: over });

        // Assert
        expect(atErrors).toEqual({});
        expect(overErrors).toEqual({ comment: 'El comentario puede tener máximo 500 caracteres.' });
    });

    test('an empty comment goes as null, and a comment without the spaces of its ends', () => {
        // Act
        const empty = buildReviewPayload({ rating: 4, comment: '   ' });
        const text = buildReviewPayload({ rating: 4, comment: '  Muy bien \n' });

        // Assert
        expect(empty).toEqual({ rating: 4, comment: null });
        expect(text).toEqual({ rating: 4, comment: 'Muy bien' });
    });
});

describe('The form "Responder" (#491)', () => {
    test('an empty reply asks to write one', () => {
        expect(validateReply('  \n ')).toBe('Escribe una respuesta.');
    });

    test('500 characters are allowed and 501 are not', () => {
        // Act
        const at = validateReply('a'.repeat(500));
        const over = validateReply('a'.repeat(501));

        // Assert
        expect(at).toBeNull();
        expect(over).toBe('La respuesta puede tener máximo 500 caracteres.');
    });
});

describe('Invisible and control characters, like the API (#491)', () => {
    test('a reply of only invisible characters asks to write one, so the dialog does not open', () => {
        expect(validateReply('\u200B\u2800')).toBe('Escribe una respuesta.');
        expect(validateReply(' \u2800 \u200D ')).toBe('Escribe una respuesta.');
    });

    test('a comment of only invisible characters is sent as null', () => {
        expect(buildReviewPayload({ rating: 4, comment: '\u2800' })).toEqual({ rating: 4, comment: null });
        expect(buildReviewPayload({ rating: 4, comment: '\u200B \u0001' })).toEqual({ rating: 4, comment: null });
    });

    test('500 letters and a control character are allowed: the API takes the control character out', () => {
        // Arrange
        const text = `${'a'.repeat(500)}\u0001`;

        // Act
        const errors = validateReviewForm({ rating: 3, comment: text });

        // Assert
        expect(errors).toEqual({});
        expect(reviewCounter(text)).toBe('500 de 500 caracteres');
        expect(validateReply(text)).toBeNull();
    });

    test('what is sent has no control characters, and keeps the line breaks and the tabs', () => {
        expect(buildReviewPayload({ rating: 5, comment: ' Hola\u0001\nmundo\tbien ' })).toEqual({ rating: 5, comment: 'Hola\nmundo\tbien' });
    });

    test('501 invisible characters alone count as none, like the API, so the stars can be published without a comment', () => {
        // Arrange
        const text = '\u2800'.repeat(501);

        // Act
        const errors = validateReviewForm({ rating: 4, comment: text });

        // Assert
        expect(reviewCounter(text)).toBe('0 de 500 caracteres');
        expect(errors).toEqual({});
        expect(buildReviewPayload({ rating: 4, comment: text })).toEqual({ rating: 4, comment: null });
        expect(validateReply(text)).toBe('Escribe una respuesta.');
    });

    test('an emoji or a letter is visible text', () => {
        expect(hasVisibleText('🛵')).toBe(true);
        expect(hasVisibleText('\u200Ba')).toBe(true);
        expect(hasVisibleText('\u200B\u2800\n')).toBe(false);
    });
});

describe('The errors of the API while publishing (#491)', () => {
    test('a word that is not allowed goes under the comment', () => {
        // Act
        const result = mapReviewApiError(validation({ path: 'comment', msg: 'comment contains a word that is not allowed' }), 'comment');

        // Assert
        expect(result).toEqual({ fields: { comment: 'El comentario tiene palabras no permitidas.' } });
    });

    test('a word that is not allowed goes under the reply', () => {
        // Act
        const result = mapReviewApiError(validation({ path: 'reply', msg: 'reply contains a word that is not allowed' }), 'reply');

        // Assert
        expect(result).toEqual({ fields: { reply: 'La respuesta tiene palabras no permitidas.' } });
    });

    test('an invisible reply asks to write one', () => {
        // Act
        const result = mapReviewApiError(validation({ path: 'reply', msg: 'reply is required' }), 'reply');

        // Assert
        expect(result).toEqual({ fields: { reply: 'Escribe una respuesta.' } });
    });

    test.each([
        ['comment', 'comment must be at most 500 characters', 'El comentario puede tener máximo 500 caracteres.'],
        ['reply', 'reply must be at most 500 characters', 'La respuesta puede tener máximo 500 caracteres.'],
    ])('a long %s says its limit', (field, msg, text) => {
        expect(mapReviewApiError(validation({ path: field, msg }), field)).toEqual({ fields: { [field]: text } });
    });

    test('a wrong number of stars goes under the stars', () => {
        // Act
        const result = mapReviewApiError(validation({ path: 'rating', msg: 'rating must be an integer between 1 and 5' }), 'comment');

        // Assert
        expect(result).toEqual({ fields: { rating: 'Elige de 1 a 5 estrellas.' } });
    });

    test.each([
        'REVIEW_ALREADY_EXISTS',
        'RESERVATION_NOT_FINISHED',
        'REVIEW_OWN_ZONE',
        'REVIEW_ALREADY_ANSWERED',
        'REVIEW_ALREADY_HIDDEN',
        'REVIEW_NOT_FOUND',
    ])('%s cannot be fixed by trying again', (code) => {
        // Act
        const result = mapReviewApiError(apiError({ code }), 'comment');

        // Assert
        expect(result).toEqual({ general: translateError(code), final: true });
    });

    test('too many tries can be tried again', () => {
        // Act
        const result = mapReviewApiError(apiError({ code: 'TOO_MANY_REQUESTS' }), 'comment');

        // Assert
        expect(result).toEqual({ general: 'Hiciste demasiados intentos. Espera unos minutos e intenta de nuevo', final: false });
    });

    test('no answer of the server can be tried again', () => {
        // Act
        const result = mapReviewApiError(new Error('Network Error'), 'reply');

        // Assert
        expect(result).toEqual({ general: 'El servidor no respondió. Intenta de nuevo en unos segundos', final: false });
    });

    test('an error of another field is a message for the dialog', () => {
        // Act
        const result = mapReviewApiError(validation({ path: 'reply', msg: 'reply is required' }), 'comment');

        // Assert
        expect(result).toEqual({ general: 'Revisa los campos marcados', final: false });
    });
});
