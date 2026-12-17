// HU-36 (#491): how the stars of the reviews are written out

const AVERAGE_FORMAT = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// The average with one decimal and a comma: "4,3", "5,0". The API sends up to
// four decimals.
export const formatAverage = (average) => AVERAGE_FORMAT.format(average);

// "(1 reseña)", "(7 reseñas)"
export const reviewCountText = (count) => `(${count} ${count === 1 ? 'reseña' : 'reseñas'})`;

// The only text a screen reader hears for the average
export const averageLabel = (average, count) =>
    `Calificación promedio: ${formatAverage(average)} de 5, ${count} ${count === 1 ? 'reseña' : 'reseñas'}`;

// The text a screen reader hears for the stars of one review
export const ratingLabel = (rating) => `Calificación: ${rating} de 5 estrellas`;

// A zone without visible reviews has averageRating null and reviewCount 0
export const hasReviews = (zone) => zone?.averageRating != null && zone.reviewCount > 0;

// The average and the count of a list of visible reviews. The screens of the
// administrators read GET /zones/:id/reviews, which brings all of them, so the
// average is calculated again after a reply or after hiding one.
export function averageOf(list) {
    if (list.length === 0) return { averageRating: null, reviewCount: 0 };
    const total = list.reduce((sum, review) => sum + review.rating, 0);
    return { averageRating: total / list.length, reviewCount: list.length };
}
