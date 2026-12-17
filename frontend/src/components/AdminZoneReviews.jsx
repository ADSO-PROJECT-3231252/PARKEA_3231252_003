import { useEffect, useRef, useState } from 'react';
import { EyeOff } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import ReviewNotice from './ReviewNotice';
import StarRating from './StarRating';
import ZoneRating from './ZoneRating';
import ZoneReviews from './ZoneReviews';
import useZoneReviews from '../hooks/useZoneReviews';
import { hideReview } from '../services/reviewService';
import { averageOf } from '../utils/rating';
import { mapReviewApiError } from '../utils/reviews';

// The name starts with the visible text "Ocultar reseña" (WCAG 2.5.3), so a
// person who says what they see with voice control reaches the button
const hideLabel = (review) => (review.author ? `Ocultar reseña de ${review.author}` : 'Ocultar reseña');

// HU-36 AC-08 (#491): the section "Reseñas" of "Editar zona", only for the
// super admin (like "Foto de la zona", #489). Hiding a review cannot be
// undone: it stops showing and counting in the average, and goes to the
// change log as review_hidden.
export default function AdminZoneReviews({ zoneId }) {
    const reviews = useZoneReviews(zoneId);
    const headingRef = useRef(null);
    const noticeRef = useRef(null);
    // The review in the dialog (null = closed)
    const [target, setTarget] = useState(null);
    const [hiding, setHiding] = useState(false);
    const [dialogError, setDialogError] = useState('');
    const [final, setFinal] = useState(false);
    // "Ocultamos la reseña…", counted so the focus goes to it every time
    const [notice, setNotice] = useState('');
    const [noticeCount, setNoticeCount] = useState(0);

    // The button of the review is gone, so the focus goes to the message
    useEffect(() => {
        if (notice) noticeRef.current?.focus();
    }, [notice, noticeCount]);

    // After an answer that cannot be fixed, the review leaves the list when it
    // is read again, maybe after the dialog closed: its button would vanish
    // with the focus on it, so the focus goes to the title (as in #485)
    useEffect(() => {
        if (!target && final) headingRef.current?.focus();
    }, [target, final]);

    const openDialog = (review) => {
        setNotice('');
        setDialogError('');
        setFinal(false);
        setTarget(review);
    };

    const closeDialog = () => {
        if (hiding) return;
        setTarget(null);
        setDialogError('');
    };

    const hide = () => {
        // One request, even with a double click
        if (hiding || final) return;
        setHiding(true);
        setDialogError('');
        hideReview(target.id)
            .then(() => {
                setTarget(null);
                setNotice('Ocultamos la reseña. Quedó en el registro de cambios.');
                setNoticeCount((count) => count + 1);
                // The list and the average are read again without it
                reviews.reload();
            })
            .catch((err) => {
                const result = mapReviewApiError(err, null);
                setDialogError(result.general ?? '');
                if (result.final) {
                    // Another super admin hid it, or it is gone: the list is
                    // read again behind the dialog, without it
                    setFinal(true);
                    reviews.reload();
                }
            })
            .finally(() => setHiding(false));
    };

    // The average beside the title only with reviews: without them the
    // section already says "Esta zona todavía no tiene reseñas."
    const summary = !reviews.loading && !reviews.failure && reviews.reviews.length > 0 ? <ZoneRating zone={averageOf(reviews.reviews)} /> : null;

    return (
        <>
            <ZoneReviews
                reviews={reviews}
                headingRef={headingRef}
                summary={summary}
                notice={notice ? <ReviewNotice ref={noticeRef}>{notice}</ReviewNotice> : null}
                renderActions={(review) => (
                    <button
                        type="button"
                        onClick={() => openDialog(review)}
                        aria-label={hideLabel(review)}
                        className="flex items-center gap-1.5 rounded-md border border-danger px-3 py-1.5 text-label text-danger transition-colors hover:bg-danger-soft"
                    >
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                        Ocultar reseña
                    </button>
                )}
            />
            <ConfirmDialog
                open={Boolean(target)}
                variant="danger"
                title="¿Ocultar esta reseña?"
                message="La reseña dejará de verse en la zona y no contará en el promedio. Quedará en el registro de cambios. No se puede deshacer."
                confirmLabel="Ocultar reseña"
                cancelLabel={final ? 'Cerrar' : 'Cancelar'}
                onConfirm={hide}
                onCancel={closeDialog}
                confirming={hiding}
                error={dialogError}
                confirmDisabled={final}
                fallbackFocusRef={headingRef}
            >
                {/* The review that will be hidden, so there is no doubt which one */}
                {target && (
                    <div className="flex flex-col gap-1.5 rounded-md border border-neutral-200 p-3">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <StarRating rating={target.rating} />
                            {target.author && <span className="text-body font-medium text-neutral-900">{target.author}</span>}
                        </div>
                        {target.comment && (
                            <p className="whitespace-pre-line break-words text-body text-neutral-900">{target.comment}</p>
                        )}
                    </div>
                )}
            </ConfirmDialog>
        </>
    );
}
