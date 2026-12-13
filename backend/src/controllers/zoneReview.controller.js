'use strict';

const { ZoneReview, Reserva, Usuario, Zona, AdminActionLog, sequelize } = require('../models');
const ErrorCodes = require('../constants/errorCodes');
const { managesZone } = require('../services/zoneAdmins');
const { validateReview, validateReply } = require('../utils/zoneReviewValidation');

const DUPLICATE_REVIEW = {
    code: ErrorCodes.REVIEW_ALREADY_EXISTS,
    message: 'This reservation already has a review',
};

// HU-36: users can review their own finished reservations only once.
// An administrator cannot review a zone they manage.
async function createReview(req, res, next) {
    const errors = validateReview(req.body);

    if (errors.length > 0) {
        return res.status(400).json({
            code: ErrorCodes.VALIDATION_ERROR,
            errors,
        });
    }

    const userId = req.usuario.id;
    const { reservationId } = req.params;
    const { rating, comment } = req.body;

    try {
        const result = await sequelize.transaction(async (t) => {
            // Lock the account first to check its current status and role.
            const account = await Usuario.findByPk(userId, {
                attributes: ['id', 'isActive', 'roleId'],
                transaction: t,
                lock: t.LOCK.UPDATE,
            });

            if (!account || !account.isActive) {
                return {
                    status: 403,
                    body: {
                        code: ErrorCodes.ACCOUNT_DEACTIVATED,
                        message: 'This account has been deactivated',
                    },
                };
            }

            if (account.roleId !== req.usuario.roleId) {
                return {
                    status: 403,
                    body: {
                        code: ErrorCodes.FORBIDDEN_ROLE,
                        message: 'You do not have permission for this action',
                    },
                };
            }

            // Lock the reservation so concurrent requests cannot both
            // create a review for the same stay.
            const reservation = await Reserva.findOne({
                where: {
                    id: reservationId,
                    userId,
                },
                attributes: ['id', 'zoneId', 'status'],
                transaction: t,
                lock: t.LOCK.UPDATE,
            });

            if (!reservation) {
                return {
                    status: 404,
                    body: {
                        code: ErrorCodes.RESERVATION_NOT_FOUND,
                        message: 'Reservation not found',
                    },
                };
            }

            if (reservation.status !== 'Finished') {
                return {
                    status: 409,
                    body: {
                        code: ErrorCodes.RESERVATION_NOT_FINISHED,
                        message: 'Only finished reservations can be reviewed',
                    },
                };
            }

            if (await managesZone(userId, reservation.zoneId, { transaction: t })) {
                return {
                    status: 403,
                    body: {
                        code: ErrorCodes.REVIEW_OWN_ZONE,
                        message: 'You cannot review a zone you manage',
                    },
                };
            }

            const existingReview = await ZoneReview.findOne({
                where: { reservationId: reservation.id },
                attributes: ['id'],
                transaction: t,
            });

            if (existingReview) {
                return {
                    status: 409,
                    body: DUPLICATE_REVIEW,
                };
            }

            const review = await ZoneReview.create({
                reservationId: reservation.id,
                userId,
                zoneId: reservation.zoneId,
                rating,
                comment: comment?.trim() || null,
            }, {
                transaction: t,
            });

            return {
                status: 201,
                body: {
                    review: {
                        id: review.id,
                        reservationId: review.reservationId,
                        zoneId: review.zoneId,
                        rating: review.rating,
                        comment: review.comment,
                    },
                },
            };
        });

        return res.status(result.status).json(result.body);
    } catch (error) {
        // The database also enforces one review per reservation.
        if (
            error.name === 'SequelizeUniqueConstraintError'
            && Object.keys(error.fields ?? {}).some(
                (field) => field.includes('reservation'),
            )
        ) {
            return res.status(409).json(DUPLICATE_REVIEW);
        }

        return next(error);
    }
}

// HU-36 AC-04: show only the first name and the initial of
// the last name to protect the author's personal information.
function shortenedName(fullName) {
    const parts = fullName?.trim().split(/\s+/) || [];

    if (!parts[0]) return 'Usuario';
    if (parts.length === 1) return parts[0];

    const initial = Array.from(parts[parts.length - 1])[0].toUpperCase();

    return `${parts[0]} ${initial}.`;
}

// HU-36 AC-05: public reviews of a zone, newest first.
// Hidden reviews and private account information are never returned.
async function getZoneReviews(req, res, next) {
    try {
        const { id } = req.params;

        const zone = await Zona.findByPk(id, {
            attributes: ['id'],
        });

        if (!zone) {
            return res.status(404).json({
                code: ErrorCodes.ZONE_NOT_FOUND,
                message: 'Zone not found',
            });
        }

        const reviews = await ZoneReview.findAll({
            where: {
                zoneId: zone.id,
                isHidden: false,
            },
            attributes: [
                'id',
                'rating',
                'comment',
                'ownerReply',
                'repliedAt',
                'created_at',
            ],
            include: [
                {
                    model: Usuario,
                    as: 'author',
                    attributes: ['fullName'],
                },
            ],
            order: [
                ['created_at', 'DESC'],
                ['id', 'DESC'],
            ],
        });

        const publicReviews = reviews.map((review) => ({
            id: review.id,
            rating: review.rating,
            comment: review.comment,
            author: shortenedName(review.author?.fullName),
            ownerReply: review.ownerReply,
            repliedAt: review.repliedAt,
            createdAt: review.created_at,
        }));

        return res.status(200).json({
            reviews: publicReviews,
        });
    } catch (error) {
        return next(error);
    }
}

// HU-36 AC-06: a zone administrator can reply only once
// to a visible review of a zone they manage.
async function replyToReview(req, res, next) {
    const errors = validateReply(req.body);

    if (errors.length > 0) {
        return res.status(400).json({
            code: ErrorCodes.VALIDATION_ERROR,
            errors,
        });
    }

    const { reviewId } = req.params;
    const userId = req.usuario.id;
    const reply = req.body.reply.trim();

    try {
        const result = await sequelize.transaction(async (t) => {
            // Check the current account before changing the review.
            const account = await Usuario.findByPk(userId, {
                attributes: ['id', 'isActive', 'roleId'],
                transaction: t,
                lock: t.LOCK.UPDATE,
            });

            if (!account || !account.isActive) {
                return {
                    status: 403,
                    body: {
                        code: ErrorCodes.ACCOUNT_DEACTIVATED,
                        message: 'This account has been deactivated',
                    },
                };
            }

            if (account.roleId !== req.usuario.roleId) {
                return {
                    status: 403,
                    body: {
                        code: ErrorCodes.FORBIDDEN_ROLE,
                        message: 'You do not have permission for this action',
                    },
                };
            }

            // Lock the review so two administrators cannot reply
            // to the same review at the same time.
            const review = await ZoneReview.findByPk(reviewId, {
                transaction: t,
                lock: t.LOCK.UPDATE,
            });

            if (
                !review
                || review.isHidden
                || !(await managesZone(userId, review.zoneId, { transaction: t }))
            ) {
                return {
                    status: 404,
                    body: {
                        code: ErrorCodes.REVIEW_NOT_FOUND,
                        message: 'Review not found',
                    },
                };
            }

            if (review.ownerReply !== null) {
                return {
                    status: 409,
                    body: {
                        code: ErrorCodes.REVIEW_ALREADY_ANSWERED,
                        message: 'This review already has a reply',
                    },
                };
            }

            const repliedAt = new Date();

            await review.update({
                ownerReply: reply,
                repliedAt,
            }, {
                transaction: t,
            });

            return {
                status: 200,
                body: {
                    review: {
                        id: review.id,
                        ownerReply: reply,
                        repliedAt,
                    },
                },
            };
        });

        return res.status(result.status).json(result.body);
    } catch (error) {
        return next(error);
    }
}

// HU-36 AC-08: only the super administrator can hide a review.
// The review and the audit log are updated in the same transaction.
async function hideReview(req, res, next) {
    const { reviewId } = req.params;
    const adminId = req.usuario.id;

    try {
        const result = await sequelize.transaction(async (t) => {
            // Check the current account after acquiring its lock.
            const account = await Usuario.findByPk(adminId, {
                attributes: ['id', 'isActive', 'roleId'],
                transaction: t,
                lock: t.LOCK.UPDATE,
            });

            if (!account || !account.isActive) {
                return {
                    status: 403,
                    body: {
                        code: ErrorCodes.ACCOUNT_DEACTIVATED,
                        message: 'This account has been deactivated',
                    },
                };
            }

            if (account.roleId !== req.usuario.roleId) {
                return {
                    status: 403,
                    body: {
                        code: ErrorCodes.FORBIDDEN_ROLE,
                        message: 'You do not have permission for this action',
                    },
                };
            }

            // Lock the review to prevent duplicate moderation actions.
            const review = await ZoneReview.findByPk(reviewId, {
                transaction: t,
                lock: t.LOCK.UPDATE,
            });

            if (!review) {
                return {
                    status: 404,
                    body: {
                        code: ErrorCodes.REVIEW_NOT_FOUND,
                        message: 'Review not found',
                    },
                };
            }

            if (review.isHidden) {
                return {
                    status: 409,
                    body: {
                        code: ErrorCodes.REVIEW_ALREADY_HIDDEN,
                        message: 'This review is already hidden',
                    },
                };
            }

            const hiddenAt = new Date();

            await review.update({
                isHidden: true,
                hiddenBy: adminId,
                hiddenAt,
            }, {
                transaction: t,
            });

            // Keep the review identifier in the change log without
            // copying the potentially offensive comment.
            await AdminActionLog.create({
                adminId,
                targetUserId: review.userId,
                targetZoneId: review.zoneId,
                action: 'review_hidden',
                details: `Review hidden: ${review.id}`,
            }, {
                transaction: t,
            });

            return {
                status: 200,
                body: {
                    review: {
                        id: review.id,
                        isHidden: true,
                        hiddenAt,
                    },
                },
            };
        });

        return res.status(result.status).json(result.body);
    } catch (error) {
        return next(error);
    }
}

module.exports = {
    createReview,
    getZoneReviews,
    replyToReview,
    hideReview,
};
