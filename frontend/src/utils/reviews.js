import { translateError } from './errorMessages';
import { cleanText, countText } from './pqrs';

// HU-36 (#491): the rules of the forms of a review and of its reply, the same
// as the API (#490, zoneReviewValidation.js) and the PQRS (#493): the control
// characters go out (not tabs and line breaks), then the spaces of the ends;
// up to 500 characters, an emoji counted as one; and invisible characters
// alone are no text

export const REVIEW_MAX = 500;

export const REVIEW_MESSAGES = {
    rating: 'Elige de 1 a 5 estrellas.',
    commentLong: `El comentario puede tener máximo ${REVIEW_MAX} caracteres.`,
    commentWords: 'El comentario tiene palabras no permitidas.',
    replyRequired: 'Escribe una respuesta.',
    replyLong: `La respuesta puede tener máximo ${REVIEW_MAX} caracteres.`,
    replyWords: 'La respuesta tiene palabras no permitidas.',
};

// Some text that can be seen: invisible characters (a zero-width space, the
// blank of braille), spaces and control characters alone are not
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}\u2800]/u;
export const hasVisibleText = (text) => VISIBLE.test(text);

// What is sent and shown in the dialogs: the clean text, or null when nothing
// visible is left
export function reviewText(text) {
    const clean = cleanText(text);
    return hasVisibleText(clean) ? clean : null;
}

// The characters the API counts: invisible characters alone are no text, so
// they count as none
const reviewLength = (text) => countText(reviewText(text) ?? '');

// "68 de 500 caracteres", counted like the API
export const reviewCounter = (text) => `${reviewLength(text)} de ${REVIEW_MAX} caracteres`;

const isRating = (rating) => Number.isInteger(rating) && rating >= 1 && rating <= 5;

// The errors of "Calificar" before the dialog: the stars are required and the
// comment is optional
export function validateReviewForm({ rating, comment }) {
    const errors = {};
    if (!isRating(rating)) errors.rating = REVIEW_MESSAGES.rating;
    if (reviewLength(comment) > REVIEW_MAX) errors.comment = REVIEW_MESSAGES.commentLong;
    return errors;
}

// The error of "Responder" before the dialog, or null
export function validateReply(reply) {
    if (!hasVisibleText(reply)) return REVIEW_MESSAGES.replyRequired;
    if (reviewLength(reply) > REVIEW_MAX) return REVIEW_MESSAGES.replyLong;
    return null;
}

// Body of POST /reservations/:id/review: a comment without visible text goes as null
export function buildReviewPayload({ rating, comment }) {
    return { rating, comment: reviewText(comment) };
}

// The answers that trying again cannot fix: the dialog keeps the message and
// its button to confirm stays off, and the screen reads the list again
export const FINAL_REVIEW_ERRORS = new Set([
    'REVIEW_ALREADY_EXISTS',
    'RESERVATION_NOT_FINISHED',
    'REVIEW_OWN_ZONE',
    'REVIEW_ALREADY_ANSWERED',
    'REVIEW_ALREADY_HIDDEN',
    'REVIEW_NOT_FOUND',
]);

// The message of a field in a VALIDATION_ERROR. The API sends the words that
// are not allowed with the path of the field and no code of its own.
function fieldMessage(field, msg) {
    const text = typeof msg === 'string' ? msg : '';
    if (text.includes('not allowed')) return field === 'reply' ? REVIEW_MESSAGES.replyWords : REVIEW_MESSAGES.commentWords;
    if (field === 'reply' && text.includes('required')) return REVIEW_MESSAGES.replyRequired;
    return field === 'reply' ? REVIEW_MESSAGES.replyLong : REVIEW_MESSAGES.commentLong;
}

// An error of the API while publishing, for the field `field` ('comment' or
// 'reply'):
// - { fields }: errors under their fields; the dialog closes
// - { general, final }: a message for the box of the dialog; `final` when
//   trying again cannot fix it (the button to confirm turns off)
export function mapReviewApiError(error, field) {
    const data = error?.response?.data ?? {};
    if (data.code === 'VALIDATION_ERROR' && Array.isArray(data.errors)) {
        const fields = {};
        for (const { path, msg } of data.errors) {
            if (path === 'rating') fields.rating = REVIEW_MESSAGES.rating;
            if (path === field) fields[field] = fieldMessage(field, msg);
        }
        if (Object.keys(fields).length > 0) return { fields };
    }
    return { general: translateError(data.code), final: FINAL_REVIEW_ERRORS.has(data.code) };
}
