import { Star } from 'lucide-react';
import { ratingLabel } from '../utils/rating';

const STARS = [1, 2, 3, 4, 5];

// HU-36 (#491): the stars of one review, read as one picture ("Calificación:
// 4 de 5 estrellas"). A full star is gold with a border of the warning color,
// so it has 3:1 on white; an empty one is only its gray border.
export default function StarRating({ rating, className = 'h-4 w-4' }) {
    return (
        <span role="img" aria-label={ratingLabel(rating)} className="inline-flex shrink-0 items-center gap-0.5">
            {STARS.map((star) => (
                <Star
                    key={star}
                    data-filled={star <= rating}
                    className={`${className} ${star <= rating ? 'fill-gold-500 text-warning' : 'fill-none text-neutral-500'}`}
                    aria-hidden="true"
                />
            ))}
        </span>
    );
}
