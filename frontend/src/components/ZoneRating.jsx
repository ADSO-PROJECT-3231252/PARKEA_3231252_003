import { Star } from 'lucide-react';
import { averageLabel, formatAverage, hasReviews, reviewCountText } from '../utils/rating';

// HU-36 (#491): the line of the average of a zone, in its card of "Zonas", on
// top of "Reservar cupo" and in the sections "Reseñas". One star, "4,3" and
// "(7 reseñas)", with one text for a screen reader so it is not read twice.
// Never five stars: with decimals they would be cut.
export default function ZoneRating({ zone, className = '' }) {
    if (!hasReviews(zone)) {
        return <p className={`text-body text-neutral-600 ${className}`}>Sin reseñas todavía</p>;
    }
    return (
        <p className={`flex items-center gap-1.5 text-body text-neutral-900 ${className}`}>
            <Star className="h-4 w-4 shrink-0 fill-gold-500 text-warning" aria-hidden="true" />
            <span aria-hidden="true">
                <span className="font-medium">{formatAverage(zone.averageRating)}</span>{' '}
                <span className="text-neutral-600">{reviewCountText(zone.reviewCount)}</span>
            </span>
            <span className="sr-only">{averageLabel(zone.averageRating, zone.reviewCount)}</span>
        </p>
    );
}
