const request = require('supertest');
const {
    Reserva,
    ParkingSpot,
    ZoneReview,
    ZoneAdmin,
    AdminActionLog,
    Rol,
} = require('../../src/models');
const { createSessionToken } = require('../../src/utils/sessionToken');
const {
    app,
    createUser,
    createZone,
    adminToken,
    inMinutes,
} = require('./helpers');

const bearer = (token) => ({
    Authorization: `Bearer ${token}`,
});

// HU-36: create a finished reservation in the real test database.
async function createStay(account, zone, status = 'Finished', offset = 0) {
    const spot = await ParkingSpot.findOne({
        where: {
            zoneId: zone.id,
            vehicleType: 'car',
            spotNumber: 1,
        },
    });

    return Reserva.create({
        userId: account.usuario.id,
        vehicleId: account.vehiculo.id,
        zoneId: zone.id,
        parkingSpotId: spot.id,
        spotNumber: 1,
        startTime: inMinutes(-120 - offset),
        endTime: inMinutes(-60 - offset),
        appliedHourlyRate: 2000,
        status,
        openEnded: false,
        finishedAt: status === 'Finished' ? inMinutes(-60 - offset) : null,
    });
}

// A zone administrator with an administrator session.
async function createZoneAdmin(zone) {
    const account = await createUser();
    const role = await Rol.findOne({ where: { name: 'zone_admin' } });

    await account.usuario.update({ roleId: role.id });

    await ZoneAdmin.create({
        zoneId: zone.id,
        userId: account.usuario.id,
    });

    return {
        ...account,
        token: createSessionToken(account.usuario, 'zone_admin', 'admin'),
        userToken: createSessionToken(account.usuario, 'zone_admin', 'user'),
    };
}

const publish = (token, reservationId, rating, comment) => request(app)
    .post(`/api/reservations/${reservationId}/review`)
    .set(bearer(token))
    .send({ rating, comment });

const reply = (token, reviewId, text) => request(app)
    .post(`/api/my-parking/reviews/${reviewId}/reply`)
    .set(bearer(token))
    .send({ reply: text });

const hide = (token, reviewId) => request(app)
    .patch(`/api/admin/reviews/${reviewId}/hide`)
    .set(bearer(token))
    .send({});

const reviewsOf = (zoneId) => request(app)
    .get(`/api/zones/${zoneId}/reviews`);

const zoneDetails = (zoneId) => request(app)
    .get(`/api/zones/${zoneId}`);

afterEach(() => {
    jest.restoreAllMocks();
});

describe('Zone reviews with MySQL (HU-36, #490)', () => {
    test('creates and reads a review of a finished reservation', async () => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const stay = await createStay(account, zone);

        await account.usuario.update({ fullName: 'Laura Martínez' });

        // Act
        const created = await publish(
            account.token,
            stay.id,
            5,
            'Excellent service',
        );

        // Assert
        expect(created.status).toBe(201);

        const saved = await ZoneReview.findOne({
            where: { reservationId: stay.id },
        });

        expect(saved).not.toBeNull();
        expect(saved.rating).toBe(5);
        expect(saved.userId).toBe(account.usuario.id);
        expect(saved.zoneId).toBe(zone.id);
        expect(saved.isHidden).toBe(false);

        const list = await reviewsOf(zone.id);

        expect(list.status).toBe(200);
        expect(list.body.reviews).toHaveLength(1);
        expect(list.body.reviews[0].author).toBe('Laura M.');
        expect(list.text).not.toContain('Laura Martínez');
        expect(list.text).not.toContain(account.usuario.email);
    });

    test('rejects a review of another user reservation', async () => {
        // Arrange
        const owner = await createUser();
        const other = await createUser();
        const zone = await createZone(2);
        const stay = await createStay(owner, zone);

        // Act
        const res = await publish(other.token, stay.id, 5);

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('RESERVATION_NOT_FOUND');

        expect(await ZoneReview.count({
            where: { reservationId: stay.id },
        })).toBe(0);
    });

    test('rejects a reservation that has not finished', async () => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const stay = await createStay(account, zone, 'Active');

        // Act
        const res = await publish(account.token, stay.id, 4);

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('RESERVATION_NOT_FINISHED');
    });

    test('allows only one review when two requests arrive together', async () => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const stay = await createStay(account, zone);

        // Act
        const results = await Promise.all([
            publish(account.token, stay.id, 5),
            publish(account.token, stay.id, 4),
        ]);

        // Assert
        expect(results.map((res) => res.status).sort()).toEqual([201, 409]);

        expect(await ZoneReview.count({
            where: { reservationId: stay.id },
        })).toBe(1);
    });

    test('rejects a review of a zone managed by its author', async () => {
        // Arrange
        const zone = await createZone(2);
        const owner = await createZoneAdmin(zone);
        const stay = await createStay(owner, zone);

        // Act
        const res = await publish(owner.userToken, stay.id, 5);

        // Assert
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('REVIEW_OWN_ZONE');
    });

    test('allows only one administrator reply', async () => {
        // Arrange
        const zone = await createZone(2);
        const owner = await createZoneAdmin(zone);
        const account = await createUser();
        const stay = await createStay(account, zone);
        const created = await publish(account.token, stay.id, 5);

        expect(created.status).toBe(201);

        const reviewId = created.body.review.id;

        // Act
        const first = await reply(owner.token, reviewId, 'Thank you');
        const second = await reply(owner.token, reviewId, 'Another reply');

        // Assert
        expect(first.status).toBe(200);
        expect(second.status).toBe(409);
        expect(second.body.code).toBe('REVIEW_ALREADY_ANSWERED');

        const saved = await ZoneReview.findByPk(reviewId);

        expect(saved.ownerReply).toBe('Thank you');
        expect(saved.repliedAt).toBeInstanceOf(Date);
    });

    test('rejects offensive comments and administrator replies', async () => {
        // Arrange
        const zone = await createZone(2);
        const owner = await createZoneAdmin(zone);
        const account = await createUser();
        const stay = await createStay(account, zone);

        // Act
        const invalid = await publish(account.token, stay.id, 1, 'Mierda');
        const created = await publish(account.token, stay.id, 4, 'Good service');

        // Assert
        expect(invalid.status).toBe(400);
        expect(created.status).toBe(201);

        const invalidReply = await reply(
            owner.token,
            created.body.review.id,
            'Pendejo',
        );

        expect(invalidReply.status).toBe(400);

        const saved = await ZoneReview.findByPk(created.body.review.id);

        expect(saved.ownerReply).toBeNull();
    });

    test('updates the average and records an audit entry when hiding a review', async () => {
        // Arrange
        const zone = await createZone(2);
        const first = await createUser();
        const second = await createUser();
        const admin = await adminToken();

        const firstStay = await createStay(first, zone);
        const secondStay = await createStay(second, zone, 'Finished', 180);

        const firstReview = await publish(first.token, firstStay.id, 5);
        const secondReview = await publish(second.token, secondStay.id, 1);

        expect(firstReview.status).toBe(201);
        expect(secondReview.status).toBe(201);

        const before = await zoneDetails(zone.id);

        expect(before.status).toBe(200);
        expect(before.body.zone.averageRating).toBe(3);
        expect(before.body.zone.reviewCount).toBe(2);

        // Act
        const reviewId = secondReview.body.review.id;
        const hidden = await hide(admin, reviewId);

        // Assert
        expect(hidden.status).toBe(200);

        const saved = await ZoneReview.findByPk(reviewId);

        expect(saved.isHidden).toBe(true);
        expect(saved.hiddenBy).not.toBeNull();
        expect(saved.hiddenAt).toBeInstanceOf(Date);

        const after = await zoneDetails(zone.id);

        expect(after.body.zone.averageRating).toBe(5);
        expect(after.body.zone.reviewCount).toBe(1);

        const list = await reviewsOf(zone.id);

        expect(list.body.reviews).toHaveLength(1);
        expect(list.body.reviews[0].id).toBe(firstReview.body.review.id);

        const log = await AdminActionLog.findOne({
            where: {
                action: 'review_hidden',
                targetZoneId: zone.id,
                targetUserId: second.usuario.id,
            },
        });

        expect(log).not.toBeNull();
        expect(log.adminId).toBe(saved.hiddenBy);
        expect(log.details).toContain(reviewId);
    });

    test('rolls back the hidden review when the audit log fails', async () => {
        // Arrange
        const zone = await createZone(2);
        const account = await createUser();
        const stay = await createStay(account, zone);
        const created = await publish(account.token, stay.id, 5);
        const admin = await adminToken();

        expect(created.status).toBe(201);

        const reviewId = created.body.review.id;

        jest.spyOn(AdminActionLog, 'create')
            .mockRejectedValueOnce(new Error('Audit log failure'));

        // Act
        const res = await hide(admin, reviewId);

        // Assert
        expect(res.status).toBe(500);

        const saved = await ZoneReview.findByPk(reviewId);

        expect(saved.isHidden).toBe(false);
        expect(saved.hiddenBy).toBeNull();
        expect(saved.hiddenAt).toBeNull();
    });

    test('stores an invisible comment as null in MySQL', async () => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const stay = await createStay(account, zone);

        // Act
        const res = await publish(
            account.token,
            stay.id,
            5,
            ' \u200B\u200D\u0000 ',
        );

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.review.comment).toBeNull();

        const saved = await ZoneReview.findByPk(res.body.review.id);

        expect(saved.comment).toBeNull();
    });

    test('an invisible reply does not consume the only administrator reply', async () => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const owner = await createZoneAdmin(zone);
        const stay = await createStay(account, zone);
        const created = await publish(account.token, stay.id, 5);

        expect(created.status).toBe(201);

        const reviewId = created.body.review.id;

        // Act
        const invisible = await reply(owner.token, reviewId, '\u200B');

        // Assert
        expect(invisible.status).toBe(400);
        expect(invisible.body.code).toBe('VALIDATION_ERROR');

        const before = await ZoneReview.findByPk(reviewId);

        expect(before.ownerReply).toBeNull();
        expect(before.repliedAt).toBeNull();

        // A valid reply is still allowed after the rejected attempt.
        const valid = await reply(owner.token, reviewId, 'Gracias');

        expect(valid.status).toBe(200);

        const after = await ZoneReview.findByPk(reviewId);

        expect(after.ownerReply).toBe('Gracias');
        expect(after.repliedAt).toBeInstanceOf(Date);
    });

    test('preserves compound emojis in comments and replies', async () => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const owner = await createZoneAdmin(zone);
        const stay = await createStay(account, zone);
        const comment = 'Excellent service 👨‍👩‍👧‍👦';
        const answer = 'Thank you 👩‍💻';

        // Act
        const created = await publish(account.token, stay.id, 5, comment);

        expect(created.status).toBe(201);

        const reviewId = created.body.review.id;
        const answered = await reply(owner.token, reviewId, answer);

        // Assert
        expect(answered.status).toBe(200);

        const saved = await ZoneReview.findByPk(reviewId);

        expect(saved.comment).toBe(comment);
        expect(saved.ownerReply).toBe(answer);
    });

    test('returns an average rating with four decimal places in both zone endpoints', async () => {
        // Arrange
        const zone = await createZone(2);
        const ratings = [5, 4, 4];

        for (const [index, rating] of ratings.entries()) {
            const account = await createUser();
            const stay = await createStay(account, zone, 'Finished', index * 180);
            const created = await publish(account.token, stay.id, rating);

            expect(created.status).toBe(201);
        }

        // Act
        const list = await request(app).get('/api/zones');
        const detail = await zoneDetails(zone.id);

        // Assert
        expect(list.status).toBe(200);
        expect(detail.status).toBe(200);

        const listedZone = list.body.zones.find((item) => item.id === zone.id);

        expect(listedZone).toBeDefined();
        expect(listedZone.averageRating).toBe(4.3333);
        expect(listedZone.reviewCount).toBe(3);

        expect(detail.body.zone.averageRating).toBe(4.3333);
        expect(detail.body.zone.reviewCount).toBe(3);
    });

    test('keeps hasReview true in history and detail after moderation', async () => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const stay = await createStay(account, zone);
        const admin = await adminToken();

        const checkReviewState = async (expected) => {
            const detail = await request(app)
                .get(`/api/reservations/${stay.id}`)
                .set(bearer(account.token));

            const history = await request(app)
                .get('/api/reservations')
                .set(bearer(account.token));

            expect(detail.status).toBe(200);
            expect(history.status).toBe(200);

            const listed = history.body.reservations.find(
                (item) => item.id === stay.id,
            );

            expect(listed).toBeDefined();
            expect(detail.body.reservation.hasReview).toBe(expected);
            expect(listed.hasReview).toBe(expected);
            expect(detail.body.reservation).not.toHaveProperty('review');
            expect(listed).not.toHaveProperty('review');
            expect(history.body.pagination.total).toBe(1);
        };

        // A finished reservation can still receive its first review.
        await checkReviewState(false);

        // Act: publish the review.
        const created = await publish(account.token, stay.id, 5);

        expect(created.status).toBe(201);

        // Assert: a visible review prevents another submission.
        await checkReviewState(true);

        // Act: hide the existing review.
        const hidden = await hide(admin, created.body.review.id);

        expect(hidden.status).toBe(200);

        // Assert: moderation does not allow another review.
        await checkReviewState(true);

        const duplicate = await publish(account.token, stay.id, 4);

        expect(duplicate.status).toBe(409);
        expect(duplicate.body.code).toBe('REVIEW_ALREADY_EXISTS');
    });

    test('rejects offensive words with invisible characters in comments and replies', async () => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const owner = await createZoneAdmin(zone);
        const stay = await createStay(account, zone);

        const characters = [
            '\u200B',
            '\u00AD',
            '\u2060',
            '\u200C',
            '\uFEFF',
            '\u200D',
            '\u0000',
            '\u2800',
        ];

        // Act and assert: invalid comments must not create a review.
        for (const char of characters) {
            for (const text of [`mie${char}rda`, `Hola${char}mierda`]) {
                const rejected = await publish(account.token, stay.id, 5, text);

                expect(rejected.status).toBe(400);
                expect(rejected.body.code).toBe('VALIDATION_ERROR');
            }
        }

        expect(await ZoneReview.count({
            where: { reservationId: stay.id },
        })).toBe(0);

        const created = await publish(account.token, stay.id, 5, 'Ho\u0000la');

        expect(created.status).toBe(201);

        const reviewId = created.body.review.id;

        // Invalid replies must leave the review unanswered.
        for (const char of characters) {
            for (const text of [`mie${char}rda`, `Hola${char}mierda`]) {
                const rejected = await reply(owner.token, reviewId, text);

                expect(rejected.status).toBe(400);
                expect(rejected.body.code).toBe('VALIDATION_ERROR');
            }
        }

        const before = await ZoneReview.findByPk(reviewId);

        expect(before.comment).toBe('Hola');
        expect(before.ownerReply).toBeNull();
        expect(before.repliedAt).toBeNull();

        const valid = await reply(owner.token, reviewId, 'Ho\u0000la');

        expect(valid.status).toBe(200);

        const saved = await ZoneReview.findByPk(reviewId);

        expect(saved.ownerReply).toBe('Hola');
        expect(saved.repliedAt).toBeInstanceOf(Date);
    });

    test('blank Braille does not consume the only administrator reply', async () => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const owner = await createZoneAdmin(zone);
        const stay = await createStay(account, zone);
        const created = await publish(account.token, stay.id, 5, '\u2800');

        expect(created.status).toBe(201);

        const reviewId = created.body.review.id;

        // Act
        const invisible = await reply(owner.token, reviewId, '\u2800');

        // Assert
        expect(invisible.status).toBe(400);
        expect(invisible.body.code).toBe('VALIDATION_ERROR');
        expect(invisible.body.errors).toContainEqual({
            path: 'reply',
            msg: 'reply is required',
        });

        const before = await ZoneReview.findByPk(reviewId);

        expect(before.comment).toBeNull();
        expect(before.ownerReply).toBeNull();
        expect(before.repliedAt).toBeNull();

        // A valid reply is still allowed after the rejected attempt.
        const valid = await reply(owner.token, reviewId, 'Gracias');

        expect(valid.status).toBe(200);

        const after = await ZoneReview.findByPk(reviewId);

        expect(after.ownerReply).toBe('Gracias');
        expect(after.repliedAt).toBeInstanceOf(Date);
    });

    test.each([
        ['multiple invisible characters', 'Hola\u200Bmie\u200Brda'],
        ['Hangul filler', 'Hola\u3164mierda'],
        ['combining grapheme joiner', 'Hola\u034Fmierda'],
        ['variation selector', 'Hola\uFE0Fmierda'],
    ])('rejects hidden offensive words with %s in MySQL', async (_name, text) => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const owner = await createZoneAdmin(zone);
        const stay = await createStay(account, zone);

        // Act
        const rejected = await publish(account.token, stay.id, 5, text);

        // Assert
        expect(rejected.status).toBe(400);
        expect(rejected.body.code).toBe('VALIDATION_ERROR');

        expect(await ZoneReview.count({
            where: { reservationId: stay.id },
        })).toBe(0);

        // A valid comment can still be published.
        const created = await publish(account.token, stay.id, 5, 'Excelente');

        expect(created.status).toBe(201);

        const reviewId = created.body.review.id;
        const invalidReply = await reply(owner.token, reviewId, text);

        expect(invalidReply.status).toBe(400);
        expect(invalidReply.body.code).toBe('VALIDATION_ERROR');

        const before = await ZoneReview.findByPk(reviewId);

        expect(before.ownerReply).toBeNull();
        expect(before.repliedAt).toBeNull();

        // A rejected reply does not consume the only administrator reply.
        const validReply = await reply(owner.token, reviewId, 'Gracias');

        expect(validReply.status).toBe(200);

        const after = await ZoneReview.findByPk(reviewId);

        expect(after.ownerReply).toBe('Gracias');
        expect(after.repliedAt).toBeInstanceOf(Date);
    });

    test('preserves compound emojis, flags and skin tones in MySQL', async () => {
        // Arrange
        const account = await createUser();
        const zone = await createZone(2);
        const owner = await createZoneAdmin(zone);
        const stay = await createStay(account, zone);
        const comment = 'Muy bien 👨‍👩‍👧‍👦 🇨🇴 👍🏽';
        const answer = 'Gracias 👩‍💻 🇨🇴 👍🏽';

        // Act
        const created = await publish(account.token, stay.id, 5, comment);

        expect(created.status).toBe(201);

        const reviewId = created.body.review.id;
        const answered = await reply(owner.token, reviewId, answer);

        // Assert
        expect(answered.status).toBe(200);

        const saved = await ZoneReview.findByPk(reviewId);

        expect(saved.comment).toBe(comment);
        expect(saved.ownerReply).toBe(answer);
    });
});
