import { useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { loadErrorText } from '../utils/errorMessages';
import ReviewItem from './ReviewItem';

// HU-36 (#491): five reviews at a time. The API sends all the visible ones
// (AC-05), so "Ver más reseñas" only shows more of them.
export const REVIEWS_PAGE = 5;

// HU-36 (#491): the section "Reseñas" of "Reservar cupo", "Mi parqueadero" and
// "Editar zona". `reviews` is what useZoneReviews returns. `headingRef` is the
// title, where the focus goes after "Reintentar" and when the button that
// opened a dialog is gone. `summary` goes beside the title (the average),
// `notice` under it (a message of success), and `renderActions` and
// `renderAfter` add the buttons of each screen to each review.
export default function ZoneReviews({ reviews, headingRef, summary = null, notice = null, renderActions, renderAfter }) {
    const { loading, failure, retry } = reviews;
    const list = reviews.reviews;
    const [shown, setShown] = useState(REVIEWS_PAGE);
    const itemsRef = useRef([]);
    const focusIndexRef = useRef(null);

    // "Ver más reseñas": the focus goes to the first new review, so the
    // keyboard does not lose its place when the button moves or disappears
    useEffect(() => {
        if (focusIndexRef.current === null) return;
        const target = itemsRef.current[focusIndexRef.current];
        focusIndexRef.current = null;
        target?.focus();
    });

    const showMore = () => {
        focusIndexRef.current = shown;
        setShown(shown + REVIEWS_PAGE);
    };

    // The button disappears while the reviews load, so the focus goes to the title
    const handleRetry = () => {
        retry();
        headingRef?.current?.focus();
    };

    const visible = list.slice(0, shown);

    return (
        <section aria-labelledby="zone-reviews-title" className="rounded-lg border border-neutral-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h2
                    id="zone-reviews-title"
                    ref={headingRef}
                    tabIndex={-1}
                    className="text-title font-display uppercase text-neutral-900 focus:outline-none"
                >
                    Reseñas
                </h2>
                {summary}
            </div>
            {notice}
            {loading && (
                <p role="status" aria-live="polite" className="mt-3 text-body text-neutral-600">
                    Cargando reseñas…
                </p>
            )}
            {!loading && failure && (
                <div role="alert" className="motion-safe:animate-fade-in mt-3 flex flex-col items-start gap-3 rounded-lg bg-danger-soft p-4">
                    <p className="flex items-center gap-2 text-body text-danger">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {loadErrorText('No pudimos cargar las reseñas.', failure)}
                    </p>
                    <button
                        type="button"
                        onClick={handleRetry}
                        className="flex items-center gap-1.5 rounded-md border border-danger bg-white px-3 py-1.5 text-label text-danger transition-colors hover:bg-danger-soft"
                    >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Reintentar
                    </button>
                </div>
            )}
            {!loading && !failure && list.length === 0 && (
                <p className="mt-3 text-body text-neutral-600">Esta zona todavía no tiene reseñas.</p>
            )}
            {!loading && !failure && list.length > 0 && (
                <>
                    <ul className="mt-2">
                        {visible.map((review, index) => (
                            <ReviewItem
                                key={review.id}
                                review={review}
                                itemRef={(node) => {
                                    itemsRef.current[index] = node;
                                }}
                                actions={renderActions?.(review)}
                            >
                                {renderAfter?.(review)}
                            </ReviewItem>
                        ))}
                    </ul>
                    {list.length > shown && (
                        <button
                            type="button"
                            onClick={showMore}
                            className="mt-2 rounded-md border border-parkea-600 px-4 py-2 text-label font-medium text-parkea-600 transition-colors hover:bg-parkea-50"
                        >
                            Ver más reseñas
                        </button>
                    )}
                </>
            )}
        </section>
    );
}
