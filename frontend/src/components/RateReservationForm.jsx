import { AlertCircle, Star } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import StarRating from './StarRating';
import { reviewCounter, reviewText } from '../utils/reviews';
// The fields of the forms of the app, with the green ring of the focus
import { zoneInputClass as inputClass } from '../utils/zoneForm';

const STARS = [1, 2, 3, 4, 5];
const starText = (star) => (star === 1 ? '1 estrella' : `${star} estrellas`);

// #491: the row of the table and the card are both in the page and only one
// is shown. When the width changes, the field with the focus is hidden and
// the browser leaves the focus on the page: it goes to the same field of the
// form that is shown, and the comment keeps the place of its cursor.
function keepFocusOnResize({ target, relatedTarget }) {
    if (relatedTarget || !target.id || target.getClientRects().length) return;
    const other = document.getElementById(
        target.id.replace(/^rate-(card|row)-/, (_, layout) => (layout === 'card' ? 'rate-row-' : 'rate-card-')),
    );
    if (!other?.getClientRects().length) return;
    other.focus();
    if (target.tagName === 'TEXTAREA') {
        other.setSelectionRange(target.selectionStart, target.selectionEnd, target.selectionDirection);
    }
}

// HU-36 AC-01 (#491): "Calificar" opens this form inside the card (or the row)
// of a Finished reservation: five radios drawn as stars, so the arrows of the
// keyboard choose them and a screen reader reads them, and an optional comment.
// "Revisar reseña" opens the dialog that shows the review as it will look.
//
// The draft lives in "Mis reservas" (useRateReservation): the table and the
// cards are both in the page and show the same draft. `idPrefix` keeps their
// ids apart.
export default function RateReservationForm({ idPrefix, label, draft, onRating, onComment, onSubmit, onCancel }) {
    const { rating, comment, errors } = draft;
    const ids = {
        starsError: `${idPrefix}-stars-error`,
        comment: `${idPrefix}-comment`,
        commentError: `${idPrefix}-comment-error`,
        counter: `${idPrefix}-comment-counter`,
    };
    const describedBy = [errors.comment && ids.commentError, ids.counter].filter(Boolean).join(' ');

    return (
        <form
            id={idPrefix}
            onBlur={keepFocusOnResize}
            aria-label={label}
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                onSubmit();
            }}
            className="flex flex-col gap-5 md:grid md:grid-cols-[auto_minmax(0,1fr)] md:gap-6"
        >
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
                                id={`${idPrefix}-star-${star}`}
                                type="radio"
                                name={`${idPrefix}-rating`}
                                value={star}
                                checked={rating === star}
                                onChange={() => onRating(star)}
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
                    onChange={(event) => onComment(event.target.value)}
                    aria-invalid={errors.comment ? true : undefined}
                    aria-describedby={describedBy}
                    className={`resize-y ${inputClass(errors.comment)}`}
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
                    id={`${idPrefix}-cancel`}
                    onClick={onCancel}
                    className="rounded-md border border-neutral-200 px-4 py-2 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                >
                    Cancelar
                </button>
                <button
                    type="submit"
                    id={`${idPrefix}-submit`}
                    className="press rounded-md bg-parkea-600 px-4 py-2 text-label font-medium text-white transition-colors hover:bg-parkea-700"
                >
                    Revisar reseña
                </button>
            </div>
        </form>
    );
}

// HU-36 AC-01 (#491): the only dialog "¿Publicar tu reseña?" of "Mis reservas",
// outside the table and the cards, so it stays open when the width changes
export function PublishReviewDialog({ draft, dialog, onConfirm, onCancel, fallbackFocusRef }) {
    const comment = reviewText(draft.comment);
    return (
        <ConfirmDialog
            open={dialog.open}
            title="¿Publicar tu reseña?"
            message="Después de publicarla no podrás editarla ni borrarla."
            confirmLabel="Publicar reseña"
            cancelLabel={dialog.final ? 'Cerrar' : 'Seguir editando'}
            onConfirm={onConfirm}
            onCancel={onCancel}
            confirming={dialog.publishing}
            error={dialog.error}
            confirmDisabled={dialog.final}
            fallbackFocusRef={fallbackFocusRef}
        >
            {/* The review as it will look */}
            <div className="flex flex-col gap-1.5 rounded-md border border-neutral-200 p-3">
                {draft.rating !== null && <StarRating rating={draft.rating} />}
                {comment && <p className="whitespace-pre-line break-words text-body text-neutral-900">{comment}</p>}
            </div>
        </ConfirmDialog>
    );
}
