'use strict';

const { randomUUID } = require('node:crypto');

// HU-38 (#494): the invitations to administer a zone. A zone administrator
// (for their zones) or the super admin invites a registered account; the
// account accepts or rejects it in 7 days. The invitation of a zone
// administrator also waits for the super admin ("Unirse a {zona}" in
// "Solicitudes"), so it remembers whether it needs that approval.
//
// Only invitations to registered accounts are kept (invited_user_id): an
// email without an account leaves no row, and the answer to the inviter is
// the same either way (AC-01).
const TABLE = 'zone_admin_invitations';
const STAGE_PATTERN = 'zone\\_admin\\_invitations\\_stage\\_%';

// The rules of the table: [name, SQL]. A CHECK cannot use invited_by or
// reviewed_by, because their foreign keys set them to NULL (MySQL 3823).
const RULES = [
    // At most one open invitation (Pending or Accepted) for each zone and
    // account, also with two invitations sent at the same moment
    ['zone_admin_invitations_one_open', 'ADD UNIQUE INDEX zone_admin_invitations_one_open (zone_id, open_user_id)'],
    // The invitations of an account ("Mis invitaciones")
    ['zone_admin_invitations_user_status', 'ADD INDEX zone_admin_invitations_user_status (invited_user_id, status)'],
    // "Unirse a una zona" in "Solicitudes", newest first
    ['zone_admin_invitations_review', 'ADD INDEX zone_admin_invitations_review (requires_approval, status, responded_at)'],
    // What each status keeps. Accepted only waits for the super admin;
    // Approved and Rejected by the super admin have their review; Expired is
    // saved only when someone tries to answer it after its date.
    ['zone_admin_invitations_status_fields', `ADD CONSTRAINT zone_admin_invitations_status_fields CHECK (
        (status = 'Pending' AND responded_at IS NULL AND reviewed_at IS NULL)
        OR (status = 'Accepted' AND requires_approval = 1 AND responded_at IS NOT NULL AND reviewed_at IS NULL)
        OR (status = 'Approved' AND responded_at IS NOT NULL AND (reviewed_at IS NOT NULL) = (requires_approval = 1))
        OR (status = 'Rejected' AND responded_at IS NOT NULL AND (reviewed_at IS NULL OR requires_approval = 1))
        OR (status = 'Expired' AND responded_at IS NULL AND reviewed_at IS NULL))`],
    // AC-02: an invitation lasts 7 days
    ['zone_admin_invitations_expires_in_7_days', 'ADD CONSTRAINT zone_admin_invitations_expires_in_7_days CHECK (expires_at = created_at + INTERVAL 7 DAY)'],
];

module.exports = {
    async up(queryInterface, Sequelize) {
        if (await queryInterface.tableExists(TABLE)) {
            throw new Error(`The ${TABLE} table already exists. Check its schema before migrating.`);
        }
        // A run that stopped halfway (the process died) can leave its staging
        // table. It was never published, and it holds the names of the
        // checks, which must be unique in the database, so it goes first.
        const [leftovers] = await queryInterface.sequelize.query(`
            SELECT TABLE_NAME AS name FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE '${STAGE_PATTERN}'
        `);
        for (const { name } of leftovers) {
            await queryInterface.dropTable(name);
        }

        // MySQL commits each DDL statement. Publish only the finished table.
        // 16 hex characters keep the names MySQL gives its foreign keys
        // (`<table>_ibfk_1`) within 64 characters.
        const staging = `${TABLE}_stage_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
        const quoted = queryInterface.quoteIdentifier(staging);
        await queryInterface.createTable(staging, {
            id: { type: Sequelize.UUID, primaryKey: true, allowNull: false },
            // Zones are never deleted by the API; an account that is deleted
            // takes the invitations it received
            zone_id: {
                type: Sequelize.UUID, allowNull: false,
                references: { model: 'zones', key: 'id' }, onDelete: 'CASCADE',
            },
            invited_user_id: {
                type: Sequelize.UUID, allowNull: false,
                references: { model: 'users', key: 'id' }, onDelete: 'CASCADE',
            },
            // NULL when that account is deleted
            invited_by: {
                type: Sequelize.UUID, allowNull: true,
                references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
            },
            // 1 when a zone administrator invited: the super admin approves it
            requires_approval: { type: Sequelize.BOOLEAN, allowNull: false },
            status: {
                type: Sequelize.ENUM('Pending', 'Accepted', 'Rejected', 'Expired', 'Approved'),
                allowNull: false,
                defaultValue: 'Pending',
            },
            expires_at: { type: Sequelize.DATE, allowNull: false },
            // When the account accepted or rejected it
            responded_at: { type: Sequelize.DATE, allowNull: true },
            // The super admin who approved or rejected joining the zone. NULL
            // when that account is deleted; reviewed_at stays.
            reviewed_by: {
                type: Sequelize.UUID, allowNull: true,
                references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
            },
            reviewed_at: { type: Sequelize.DATE, allowNull: true },
            // #391: like the other dates, in UTC when the row does not send it
            created_at: {
                type: Sequelize.DATE, allowNull: false,
                defaultValue: Sequelize.literal('(UTC_TIMESTAMP())'),
            },
        }, { engine: 'InnoDB' });
        try {
            // The account only while the invitation is open, so the unique
            // index allows one open invitation and any number of closed ones
            await queryInterface.sequelize.query(`ALTER TABLE ${quoted}
                ADD COLUMN open_user_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
                GENERATED ALWAYS AS (IF(status IN ('Pending', 'Accepted'), invited_user_id, NULL)) VIRTUAL AFTER invited_user_id`);
            for (const [, sql] of RULES) {
                await queryInterface.sequelize.query(`ALTER TABLE ${quoted} ${sql}`);
            }
            await queryInterface.renameTable(staging, TABLE);
        } catch (error) {
            await queryInterface.dropTable(staging);
            throw error;
        }
    },

    async down(queryInterface) {
        await queryInterface.dropTable(TABLE);
    },
};
