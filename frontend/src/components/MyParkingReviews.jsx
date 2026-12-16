import { useEffect, useRef, useState } from 'react';
import { MessageSquareReply } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import ReplyForm from './ReplyForm';
import ReviewNotice from './ReviewNotice';
import ZoneRating from './ZoneRating';
import ZoneReviews from './ZoneReviews';
import useZoneReviews from '../hooks/useZoneReviews';
import usePendingFocus from '../hooks/usePendingFocus';
import { replyToReview } from '../services/reviewService';
import { mapReviewApiError, validateReply } from '../utils/reviews';

// The average of the zone from its visible reviews: "Mi parqueadero" reads the
// zone with GET /zones/all, which does not bring averageRating, and GET
// /zones/:id/reviews brings all the visible ones
function averageOf(list) {
    if (list.length === 0) return { averageRating: null, reviewCount: 0 };
    const total = list.reduce((sum, review) => sum + review.rating, 0);
    return { averageRating: total / list.length, reviewCount: list.length };
}

const replyId = (reviewId) => `reply-${reviewId}`;

// HU-36 AC-06 (#491): the section "Reseñas" of a zone in "Mi parqueadero",
// where its administrator replies once to each review
export default function MyParkingReviews({ zoneId }) {
    const reviews = useZoneReviews(zoneId);
    const headingRef = useRef(null);
    const noticeRef = useRef(null);
    const pendingFocusRef = usePendingFocus(noticeRef);
    // The review with its form open (null = none), and what is written
    const [replyingId, setReplyingId] = useState(null);
    const [text, setText] = useState('');
    const [fieldError, setFieldError] = useState('');
    // The dialog "¿Publicar tu respuesta?"
    const [reviewing, setReviewing] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [dialogError, setDialogError] = useState('');
    const [final, setFinal] = useState(false);
    // "Publicamos tu respuesta.", counted so the focus goes to it every time
    const [notice, setNotice] = useState('');
    const [noticeCount, setNoticeCount] = useState(0);

    useEffect(() => {
        if (notice) noticeRef.current?.focus();
    }, [notice, noticeCount]);

    const openReply = (review) => {
        setNotice('');
        if (replyingId === review.id) {
            setReplyingId(null);
            return;
        }
        setReplyingId(review.id);
        setText('');
        setFieldError('');
        pendingFocusRef.current = `${replyId(review.id)}-text`;
    };

    // "Cancelar": the form closes and the focus goes back to "Responder"
    const cancelReply = () => {
        pendingFocusRef.current = `${replyId(replyingId)}-button`;
        setReplyingId(null);
    };

    const reviewReply = () => {
        const error = validateReply(text);
        setFieldError(error ?? '');
        if (error) {
            pendingFocusRef.current = `${replyId(replyingId)}-text`;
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
        // Trying again cannot fix it: the form closes, and as its buttons are
        // gone the focus goes to the title "Reseñas" (fallbackFocusRef)
        if (final) setReplyingId(null);
    };

    const publish = () => {
        if (publishing || final) return;
        setPublishing(true);
        setDialogError('');
        replyToReview(replyingId, text.trim())
            .then(() => {
                setReviewing(false);
                setReplyingId(null);
                setText('');
                setNotice('Publicamos tu respuesta.');
                setNoticeCount((count) => count + 1);
                reviews.reload();
            })
            .catch((err) => {
                const result = mapReviewApiError(err, 'reply');
                if (result.fields?.reply) {
                    // A field to fix: the dialog closes, the text stays and the
                    // focus goes to it
                    setReviewing(false);
                    setFieldError(result.fields.reply);
                    pendingFocusRef.current = `${replyId(replyingId)}-text`;
                    return;
                }
                setDialogError(result.general ?? '');
                if (result.final) {
                    // Another administrator replied, or the review was hidden:
                    // the list is read again behind the dialog
                    setFinal(true);
                    reviews.reload();
                }
            })
            .finally(() => setPublishing(false));
    };

    const list = reviews.reviews;
    const summary = !reviews.loading && !reviews.failure ? <ZoneRating zone={averageOf(list)} /> : null;

    const renderAfter = (review) => {
        const open = replyingId === review.id;
        // A reply that another administrator published keeps the form open
        // until its dialog closes
        if (review.ownerReply && !open) return null;
        const id = replyId(review.id);
        return (
            <>
                {!review.ownerReply && (
                    <button
                        type="button"
                        id={`${id}-button`}
                        onClick={() => openReply(review)}
                        aria-expanded={open}
                        aria-controls={open ? id : undefined}
                        aria-label={review.author ? `Responder la reseña de ${review.author}` : 'Responder la reseña'}
                        className={`flex items-center gap-1.5 self-start rounded-md border border-parkea-600 px-3 py-1.5 text-label text-parkea-600 transition-colors hover:bg-parkea-50 ${open ? 'bg-parkea-50' : ''}`}
                    >
                        <MessageSquareReply className="h-4 w-4" aria-hidden="true" />
                        Responder
                    </button>
                )}
                {open && (
                    <ReplyForm
                        idPrefix={id}
                        label={review.author ? `Responder la reseña de ${review.author}` : 'Responder la reseña'}
                        value={text}
                        error={fieldError}
                        onChange={(value) => {
                            setText(value);
                            if (fieldError) setFieldError('');
                        }}
                        onSubmit={reviewReply}
                        onCancel={cancelReply}
                    />
                )}
            </>
        );
    };

    return (
        <>
            <ZoneReviews
                reviews={reviews}
                headingRef={headingRef}
                summary={summary}
                notice={notice ? <ReviewNotice ref={noticeRef}>{notice}</ReviewNotice> : null}
                renderAfter={renderAfter}
            />
            <ConfirmDialog
                open={reviewing}
                title="¿Publicar tu respuesta?"
                message="Después de publicarla no podrás editarla ni borrarla."
                confirmLabel="Publicar respuesta"
                cancelLabel="Seguir editando"
                onConfirm={publish}
                onCancel={closeDialog}
                confirming={publishing}
                error={dialogError}
                confirmDisabled={final}
                fallbackFocusRef={headingRef}
            >
                {/* The reply as it will look */}
                <div className="rounded-md bg-neutral-50 px-4 py-3">
                    <p className="text-caption font-medium text-parkea-700">Respuesta del administrador</p>
                    <p className="mt-1 whitespace-pre-line break-words text-body text-neutral-900">{text.trim()}</p>
                </div>
            </ConfirmDialog>
        </>
    );
}
