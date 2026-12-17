import { COLOMBIA_TIME_ZONE, formatDate } from '../utils/format';
import StarRating from './StarRating';

// HU-36 (#491): one review: its stars, the short name of its author (AC-04,
// "Laura M."), its date in the time of Colombia and its comment, and the
// reply of the administrator under it. A comment keeps its line breaks and a
// long word wraps, also at 320 px. `actions` goes on the line of the stars
// ("Ocultar reseña"); `children` goes at the end ("Responder" and its form).
export default function ReviewItem({ review, itemRef, actions = null, children = null }) {
    return (
        <li
            ref={itemRef}
            tabIndex={-1}
            className="flex flex-col gap-2 border-t border-neutral-100 py-4 first:border-t-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600"
        >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <StarRating rating={review.rating} />
                {review.author && <span className="text-body font-medium text-neutral-900">{review.author}</span>}
                <span className="text-caption text-neutral-600">{formatDate(review.createdAt, COLOMBIA_TIME_ZONE)}</span>
                {actions && <div className="ml-auto">{actions}</div>}
            </div>
            {review.comment && (
                <p className="whitespace-pre-line break-words text-body text-neutral-900">{review.comment}</p>
            )}
            {review.ownerReply && (
                // Indented only from 640 px, like the form of the reply
                <div className="rounded-md bg-neutral-50 px-4 py-3 sm:ml-6">
                    <p className="text-caption font-medium text-parkea-700">
                        Respuesta del administrador{' '}
                        <span className="font-normal text-neutral-600">· {formatDate(review.repliedAt, COLOMBIA_TIME_ZONE)}</span>
                    </p>
                    <p className="mt-1 whitespace-pre-line break-words text-body text-neutral-900">{review.ownerReply}</p>
                </div>
            )}
            {children}
        </li>
    );
}
