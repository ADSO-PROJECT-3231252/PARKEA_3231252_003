'use strict';

// #391: when a reservation was created, cancelled or finished, when a payment
// was refunded, and when a zone was created and last changed.
//
// - reservations.created_at (NOT NULL). The reservations that already exist
//   get one: a reservation that was never paid still has hold_expires_at,
//   which is always its creation plus 15 minutes (HU-26). Paying clears it
//   (pago.controller.js), so a paid one takes the moment of its initial
//   payment, at most 15 minutes after it was created. A reservation with
//   neither, which the API never writes, takes its start time.
// - reservations.cancelled_at and finished_at (NULL until it happens). A
//   reservation that already finished gets its exit time: the API finishes an
//   open stay at its exit time, and the job finishes the others a minute
//   after it at most. The moment of an old cancellation is not known, so it
//   stays NULL.
// - payments.refunded_at (NULL until it happens). The old refunds stay NULL,
//   like the old cancellations.
// - zones.created_at and updated_at. The zones that already exist stay NULL,
//   because their dates are not known; a new row gets the moment it is
//   written.
//
// A row written without these dates gets UTC_TIMESTAMP() and not
// CURRENT_TIMESTAMP, which is the time of the MySQL session: Sequelize sets
// it in UTC, but a client with the time of Colombia (Workbench, a script)
// would save it 5 hours off. The SQL of the team is in UTC, and a default
// with an expression needs MySQL 8.0.13 or later (Azure has 8.4).
//
// MySQL does not undo the statements of a migration that fails halfway, so up
// and down only do what is still missing, and can run again.
const HOLD_MINUTES = 15;

async function columnsOf(queryInterface, table) {
    return queryInterface.describeTable(table);
}

module.exports = {
    async up(queryInterface) {
        const query = (sql) => queryInterface.sequelize.query(sql);

        let reservations = await columnsOf(queryInterface, 'reservations');
        if (!reservations.created_at) {
            await query('ALTER TABLE reservations ADD COLUMN created_at DATETIME NULL AFTER open_ended');
            reservations = await columnsOf(queryInterface, 'reservations');
        }
        if (reservations.created_at.allowNull) {
            // Only the rows still without a date, so a run that stopped
            // halfway does not write them again
            await query(`
                UPDATE reservations
                SET created_at = hold_expires_at - INTERVAL ${HOLD_MINUTES} MINUTE
                WHERE created_at IS NULL AND hold_expires_at IS NOT NULL
            `);
            await query(`
                UPDATE reservations r
                JOIN (
                    SELECT reservation_id, MIN(created_at) AS paid_at
                    FROM payments
                    WHERE type = 'initial'
                    GROUP BY reservation_id
                ) p ON p.reservation_id = r.id
                SET r.created_at = p.paid_at
                WHERE r.created_at IS NULL
            `);
            await query('UPDATE reservations SET created_at = start_time WHERE created_at IS NULL');
            await query('ALTER TABLE reservations MODIFY created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP())');
        }
        if (!reservations.cancelled_at) {
            await query('ALTER TABLE reservations ADD COLUMN cancelled_at DATETIME NULL AFTER created_at');
        }
        if (!reservations.finished_at) {
            await query('ALTER TABLE reservations ADD COLUMN finished_at DATETIME NULL AFTER cancelled_at');
        }
        // Also after a run that stopped right after adding the column. The
        // API fills finished_at from now on, so only the old ones are NULL.
        await query("UPDATE reservations SET finished_at = end_time WHERE status = 'Finished' AND finished_at IS NULL");

        const payments = await columnsOf(queryInterface, 'payments');
        if (!payments.refunded_at) {
            await query('ALTER TABLE payments ADD COLUMN refunded_at DATETIME NULL AFTER paid_at');
        }

        // Added without a default, so the zones that exist keep NULL, and
        // then given one for the rows written later (MODIFY does not change
        // the NULLs that are already there)
        let zones = await columnsOf(queryInterface, 'zones');
        if (!zones.created_at) {
            await query('ALTER TABLE zones ADD COLUMN created_at DATETIME NULL');
        }
        if (!zones.updated_at) {
            await query('ALTER TABLE zones ADD COLUMN updated_at DATETIME NULL AFTER created_at');
        }
        zones = await columnsOf(queryInterface, 'zones');
        if (zones.created_at.defaultValue === null) {
            await query('ALTER TABLE zones MODIFY created_at DATETIME NULL DEFAULT (UTC_TIMESTAMP())');
        }
        if (zones.updated_at.defaultValue === null) {
            await query('ALTER TABLE zones MODIFY updated_at DATETIME NULL DEFAULT (UTC_TIMESTAMP())');
        }
    },

    async down(queryInterface) {
        const query = (sql) => queryInterface.sequelize.query(sql);

        const zones = await columnsOf(queryInterface, 'zones');
        if (zones.updated_at) await query('ALTER TABLE zones DROP COLUMN updated_at');
        if (zones.created_at) await query('ALTER TABLE zones DROP COLUMN created_at');

        const payments = await columnsOf(queryInterface, 'payments');
        if (payments.refunded_at) await query('ALTER TABLE payments DROP COLUMN refunded_at');

        const reservations = await columnsOf(queryInterface, 'reservations');
        if (reservations.finished_at) await query('ALTER TABLE reservations DROP COLUMN finished_at');
        if (reservations.cancelled_at) await query('ALTER TABLE reservations DROP COLUMN cancelled_at');
        if (reservations.created_at) await query('ALTER TABLE reservations DROP COLUMN created_at');
    },
};
