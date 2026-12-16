import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Star } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import StarRating from './StarRating';
import usePendingFocus from '../hooks/usePendingFocus';
import { createReview } from '../services/reviewService';
import { buildReviewPayload, mapReviewApiError, reviewCounter, validateReviewForm } from '../utils/reviews';

const STARS = [1, 2, 3, 4, 5];
const starText = (star) => (star === 1 ? '1 estrella' : `${star} estrellas`);

// The errors without the one of `field`, once it changes
const without = (errors, field) => {
    const rest = { ...errors };
    delete rest[field];
    return rest;
};

// HU-36 AC-01 (#491): "Calificar" opens this form inside the card (or the row)
// of a Finished reservation: five radios drawn as stars, so the arrows of the
// keyboard choose them and a screen reader reads them, and an optional comment.
// "Revisar reseña" opens the dialog that shows the review as it will look.
//
// `idPrefix` keeps the ids apart: the table and the cards of "Mis reservas"
// are both in the page. `onClose` closes the form ("Cancelar"); `onPublished`
// and `onStale` let the screen read the list again; `onGone` closes it after
// an answer that cannot be fixed, when the button "Calificar" may be gone.
export default function RateReservationForm({ reservation, idPrefix, label, fallbackFocusRef, onClose, onPublished, onStale, onGone }) {
    const [rating, setRating] = useState(null);
    const [comment, setComment] = useState('');
    const [errors, setErrors] = useState({});
    const [reviewing, setReviewing] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [dialogError, setDialogError] = useState('');
    const [final, setFinal] = useState(false);
    const firstStarRef = useRef(null);
    const pendingFocusRef = usePendingFocus(firstStarRef);

    const ids = {
        stars: `${idPrefix}-stars`,
        starsError: `${idPrefix}-stars-error`,
        comment: `${idPrefix}-comment`,
        commentError: `${idPrefix}-comment-error`,
        counter: `${idPrefix}-comment-counter`,
    };
    const firstStarId = `${idPrefix}-star-1`;

    // When it opens, the focus goes to the stars
    useEffect(() => {
        firstStarRef.current?.focus();
    }, []);

    const focusFirstError = (found) => {
        pendingFocusRef.current = found.rating ? (rating ? `${idPrefix}-star-${rating}` : firstStarId) : ids.comment;
    };

    const handleSubmit = (event) => {
        event.preventDefault();
        const found = validateReviewForm({ rating, comment });
        setErrors(found);
        if (Object.keys(found).length > 0) {
            focusFirstError(found);
            return;
        }
        setDialogError('');
        setFinal(false);
        setReviewing(true);
    };

    const closeDialog = () => {
        if (publishing) return;
        setReviewing(false);
        setDialogError('');
        // Trying again cannot fix it: the list was read again, so the
        // reservation may say "Ya calificaste esta reserva." now
        if (final) onGone();
    };

    const publish = () => {
        if (publishing || final) return;
        setPublishing(true);
        setDialogError('');
        createReview(reservation.id, buildReviewPayload({ rating, comment }))
            .then(() => {
                setReviewing(false);
                onPublished();
            })
            .catch((err) => {
                const result = mapReviewApiError(err, 'comment');
                if (result.fields) {
                    // A field to fix: the dialog closes, the text stays and the
                    // focus goes to the field with the error
                    setReviewing(false);
                    setErrors(result.fields);
                    focusFirstError(result.fields);
                    return;
                }
                setDialogError(result.general);
                if (result.final) {
                    setFinal(true);
                    onStale();
                }
            })
            .finally(() => setPublishing(false));
    };

    const describedBy = [errors.comment && ids.commentError, ids.counter].filter(Boolean).join(' ');

    return (
        <form id={idPrefix} aria-label={label} noValidate onSubmit={handleSubmit} className="flex flex-col gap-5 md:grid md:grid-cols-[auto_minmax(0,1fr)] md:gap-6">
            <fieldset aria-describedby={errors.rating ? ids.starsError : undefined} className="min-w-0">
                <legend className="text-label font-medium text-neutral-900">
                    Calificación <span className="text-danger" aria-hidden="true">*</span>
                </legend>
                <div className="mt-2 flex gap-0.5">
                    {STARS.map((star) => (
                        <label
                            key={star}
                            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-md has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-parkea-600"
                        >
                            <input
                                ref={star === 1 ? firstStarRef : undefined}
                                id={`${idPrefix}-star-${star}`}
                                type="radio"
                                name={`${idPrefix}-rating`}
                                value={star}
                                checked={rating === star}
                                onChange={() => {
                                    setRating(star);
                                    if (errors.rating) setErrors((current) => without(current, 'rating'));
                                }}
                                required
                                aria-invalid={errors.rating ? true : undefined}
                                className="sr-only"
                            />
                            <span className="sr-only">{starText(star)}</span>
                            <Star
                                className={`h-8 w-8 ${rating !== null && star <= rating ? 'fill-gold-500 text-warning' : 'fill-none text-neutral-500'}`}
                                aria-hidden="true"
                            />
                        </label>
                    ))}
                </div>
                {rating !== null && <p className="mt-1 text-caption text-neutral-600">{rating} de 5 estrellas</p>}
                {errors.rating && (
                    <p id={ids.starsError} className="mt-1 flex items-center gap-1.5 text-caption text-danger">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {errors.rating}
                    </p>
                )}
            </fieldset>

            <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor={ids.comment} className="text-label font-medium text-neutral-900">
                    Comentario <span className="font-normal text-neutral-600">(opcional)</span>
                </label>
                <textarea
                    id={ids.comment}
                    rows={4}
                    value={comment}
                    onChange={(event) => {
                        setComment(event.target.value);
                        if (errors.comment) setErrors((current) => without(current, 'comment'));
                    }}
                    aria-invalid={errors.comment ? true : undefined}
                    aria-describedby={describedBy}
                    className={`w-full rounded-md border px-3 py-2 text-body text-neutral-900 ${errors.comment ? 'border-danger' : 'border-neutral-300'}`}
                />
                {errors.comment && (
                    <p id={ids.commentError} className="flex items-center gap-1.5 text-caption text-danger">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {errors.comment}
                    </p>
                )}
                <p id={ids.counter} className="text-caption text-neutral-600">{reviewCounter(comment)}</p>
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end md:col-span-2">
                <button
                    type="button"
                    onClick={onClose}
                    className="rounded-md border border-neutral-200 px-4 py-2 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                >
                    Cancelar
                </button>
                <button
                    type="submit"
                    className="rounded-md bg-parkea-600 px-4 py-2 text-label font-medium text-white transition-colors hover:bg-parkea-700"
                >
                    Revisar reseña
                </button>
            </div>

            <ConfirmDialog
                open={reviewing}
                title="¿Publicar tu reseña?"
                message="Después de publicarla no podrás editarla ni borrarla."
                confirmLabel="Publicar reseña"
                cancelLabel="Seguir editando"
                onConfirm={publish}
                onCancel={closeDialog}
                confirming={publishing}
                error={dialogError}
                confirmDisabled={final}
                fallbackFocusRef={fallbackFocusRef}
            >
                {/* The review as it will look */}
                <div className="flex flex-col gap-1.5 rounded-md border border-neutral-200 p-3">
                    {rating !== null && <StarRating rating={rating} />}
                    {comment.trim() !== '' && (
                        <p className="whitespace-pre-line break-words text-body text-neutral-900">{comment.trim()}</p>
                    )}
                </div>
            </ConfirmDialog>
        </form>
    );
}
