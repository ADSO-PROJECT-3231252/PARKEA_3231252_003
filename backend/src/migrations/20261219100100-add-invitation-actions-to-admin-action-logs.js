'use strict';

// HU-38 (#494) AC-06: the change log also saves the invitations to
// administer a zone: who invited, who accepted or rejected, and the super
// admin who approved joining the zone. admin_id is the account that acted,
// also when it is a user answering its invitation. zone_admin_added and
// zone_admin_removed already exist (20261211100200).
const TABLE = 'admin_action_logs';
const OLD_ACTIONS = [
    'role_changed', 'status_changed',
    'request_approved', 'request_rejected', 'zone_admin_added',
    'zone_admin_removed', 'zone_photo_removed', 'review_hidden',
];
const NEW_ACTIONS = [
    'zone_admin_invited', 'zone_admin_invitation_accepted',
    'zone_admin_invitation_rejected', 'zone_admin_invitation_approved',
];

const enumOf = (actions) => `ENUM(${actions.map((action) => `'${action}'`).join(', ')})`;
const quoted = (actions) => actions.map((action) => `'${action}'`).join(', ');
// The list as information_schema writes it: in lower case and without spaces
const columnTypeOf = (actions) => `enum(${actions.map((action) => `'${action}'`).join(',')})`;

async function actionType(queryInterface) {
    const [[{ type }]] = await queryInterface.sequelize.query(`
        SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}' AND COLUMN_NAME = 'action'
    `);
    return type;
}

module.exports = {
    // One statement, so a run that stops halfway leaves the old list or the
    // new one, and running it again does only what is missing
    async up(queryInterface) {
        const all = [...OLD_ACTIONS, ...NEW_ACTIONS];
        if (await actionType(queryInterface) !== columnTypeOf(all)) {
            await queryInterface.sequelize.query(`ALTER TABLE ${TABLE} MODIFY action ${enumOf(all)} NOT NULL`);
        }
    },

    async down(queryInterface) {
        // A row of a new action would lose its action: change nothing until
        // they are removed
        const [[{ total }]] = await queryInterface.sequelize.query(
            `SELECT COUNT(*) AS total FROM ${TABLE} WHERE action IN (${quoted(NEW_ACTIONS)})`
        );
        if (Number(total) > 0) {
            throw new Error(`Remove these rows of ${TABLE} before undoing this migration, nothing was changed: ${total} row(s) with an invitation action`);
        }
        if (await actionType(queryInterface) !== columnTypeOf(OLD_ACTIONS)) {
            await queryInterface.sequelize.query(`ALTER TABLE ${TABLE} MODIFY action ${enumOf(OLD_ACTIONS)} NOT NULL`);
        }
    },
};
