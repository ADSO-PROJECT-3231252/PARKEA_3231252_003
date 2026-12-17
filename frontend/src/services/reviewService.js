import api from './api';

// HU-36 (#491): the requests of the reviews of a zone (API of #490)

// AC-05: the visible reviews of a zone, newest first. Public, and without
// pages: the screens show them five at a time.
export const getZoneReviews = (zoneId) => api.get(`/zones/${zoneId}/reviews`);

// AC-01: one review of a Finished reservation of the user, with a session of
// user. `comment` is null when the user wrote nothing.
export const createReview = (reservationId, { rating, comment }) =>
    api.post(`/reservations/${reservationId}/review`, { rating, comment });

// AC-06: the only reply of an administrator of the zone
export const replyToReview = (reviewId, reply) => api.post(`/my-parking/reviews/${reviewId}/reply`, { reply });

// AC-08: the super admin hides a review; there is no way back
export const hideReview = (reviewId) => api.patch(`/admin/reviews/${reviewId}/hide`);
