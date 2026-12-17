import { useEffect, useRef, useState } from 'react';
import { createReview } from '../services/reviewService';
import { buildReviewPayload, mapReviewApiError, validateReviewForm } from '../utils/reviews';

const EMPTY_DRAFT = { rating: null, comment: '', errors: {} };
const CLOSED_DIALOG = { open: false, publishing: false, error: '', final: false };

// #491: the table and the cards of "Mis reservas" are both in the page, so
// each form has its own ids
export const rateFormId = (id, inline) => `rate-${inline ? 'card' : 'row'}-${id}`;

// The errors without the one of `field`, once it changes
const without = (errors, field) => {
    const rest = { ...errors };
    delete rest[field];
    return rest;
};

// Of the two copies of an element (the row and the card), the one that is
// shown. Only one of them is visible at each width; jsdom shows neither, and
// there the card, the last one, is used.
function visibleOf(ids) {
    const found = ids.map((id) => document.getElementById(id)).filter(Boolean);
    return found.find((element) => element.getClientRects().length > 0) ?? found[found.length - 1];
}

// HU-36 AC-01 (#491): the review being written in "Mis reservas". The draft
// and the dialog live in the screen, not in each form: the row of the table
// and the card show the same draft, so nothing is lost when the width changes
// (a smaller window, the zoom, turning a tablet), and the only dialog stays
// open. `onPublished` and `onStale` let the screen read the list again.
export default function useRateReservation({ onPublished, onStale }) {
    const [ratingId, setRatingId] = useState(null);
    const [draft, setDraft] = useState(EMPTY_DRAFT);
    const [dialog, setDialog] = useState(CLOSED_DIALOG);
    // The part of the open form that takes the focus after the next render
    const focusRef = useRef(null);

    useEffect(() => {
        if (!focusRef.current) return;
        const { id, part } = focusRef.current;
        focusRef.current = null;
        visibleOf([`${rateFormId(id, false)}-${part}`, `${rateFormId(id, true)}-${part}`])?.focus();
    });

    const focusFirstError = (errors, rating) => {
        focusRef.current = { id: ratingId, part: errors.rating ? `star-${rating ?? 1}` : 'comment' };
    };

    // "Calificar": opens an empty form with the focus on the stars, or closes it
    const toggle = (id) => {
        if (ratingId === id) {
            setRatingId(null);
            return;
        }
        setRatingId(id);
        setDraft(EMPTY_DRAFT);
        setDialog(CLOSED_DIALOG);
        focusRef.current = { id, part: 'star-1' };
    };

    const setRating = (rating) => setDraft((current) => ({ ...current, rating, errors: without(current.errors, 'rating') }));
    const setComment = (comment) => setDraft((current) => ({ ...current, comment, errors: without(current.errors, 'comment') }));

    // "Cancelar": the form closes and the focus goes back to "Calificar"
    const cancel = () => {
        focusRef.current = { id: ratingId, part: 'button' };
        setRatingId(null);
    };

    // "Revisar reseña": the errors before the dialog, or the dialog
    const submit = () => {
        const errors = validateReviewForm(draft);
        setDraft((current) => ({ ...current, errors }));
        if (Object.keys(errors).length > 0) {
            focusFirstError(errors, draft.rating);
            return;
        }
        setDialog({ ...CLOSED_DIALOG, open: true });
    };

    const closeDialog = () => {
        if (dialog.publishing) return;
        // Trying again cannot fix it: the list was read again, so the form
        // closes; its buttons are gone and the focus goes to the title
        if (dialog.final) {
            setDialog(CLOSED_DIALOG);
            setRatingId(null);
            return;
        }
        setDialog(CLOSED_DIALOG);
        // "Revisar reseña" of the form that is shown
        focusRef.current = { id: ratingId, part: 'submit' };
    };

    const publish = () => {
        if (dialog.publishing || dialog.final) return;
        setDialog((current) => ({ ...current, publishing: true, error: '' }));
        createReview(ratingId, buildReviewPayload(draft))
            .then(() => {
                setDialog(CLOSED_DIALOG);
                setRatingId(null);
                onPublished();
            })
            .catch((err) => {
                const result = mapReviewApiError(err, 'comment');
                if (result.fields) {
                    // A field to fix: the dialog closes, the text stays and
                    // the focus goes to the field with the error
                    setDialog(CLOSED_DIALOG);
                    setDraft((current) => ({ ...current, errors: result.fields }));
                    focusFirstError(result.fields, draft.rating);
                    return;
                }
                setDialog({ open: true, publishing: false, error: result.general, final: result.final });
                if (result.final) onStale();
            });
    };

    return { ratingId, draft, dialog, toggle, setRating, setComment, cancel, submit, closeDialog, publish };
}
