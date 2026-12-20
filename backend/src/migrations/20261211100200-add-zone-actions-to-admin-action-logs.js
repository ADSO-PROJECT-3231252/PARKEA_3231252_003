'use strict';

// HU-32 and HU-33: the change log also saves the requests, the administrators
// of each zone, the photos and the reviews. Some of these actions point to a
// zone and not to an account: target_user_id can be NULL, and target_zone_id
// points to the zone. Every row keeps at least one of the two.
const TABLE = 'admin_action_logs';
const OLD_ACTIONS = ['role_changed', 'status_changed'];
const NEW_ACTIONS = [
    'request_approved', 'request_rejected', 'zone_admin_added',
    'zone_admin_removed', 'zone_photo_removed', 'review_hidden',
];
const CHECK = 'admin_action_logs_has_target';
const FOREIGN_KEY = 'admin_action_logs_target_zone_id_fk';
const ZONE_INDEX = 'admin_action_logs_target_zone_id';

const enumOf = (actions) => `ENUM(${actions.map((action) => `'${action}'`).join(', ')})`;
const quoted = (actions) => actions.map((action) => `'${action}'`).join(', ');
// The list as information_schema writes it: in lower case and without spaces
const columnTypeOf = (actions) => `enum(${actions.map((action) => `'${action}'`).join(',')})`;

// MySQL does not undo the statements of a migration that fails halfway, so
// up and down only do what is still missing, and can run again.
async function state(queryInterface) {
    const query = (sql) => queryInterface.sequelize.query(sql).then(([rows]) => rows);
    const [columns, constraints, indexes] = await Promise.all([
        query(`SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable FROM information_schema.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'`),
        query(`SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS
               WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'`),
        query(`SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'`),
    ]);
    const column = (name) => columns.find((row) => row.name === name);
    return {
        actionType: column('action').type,
        targetUserNullable: column('target_user_id').nullable === 'YES',
        hasZoneColumn: Boolean(column('target_zone_id')),
        constraints: new Set(constraints.map((row) => row.name)),
        indexes: new Set(indexes.map((row) => row.name)),
    };
}

module.exports = {
    async up(queryInterface) {
        const query = (sql) => queryInterface.sequelize.query(sql);
        const now = await state(queryInterface);

        if (now.actionType !== columnTypeOf([...OLD_ACTIONS, ...NEW_ACTIONS])) {
            await query(`ALTER TABLE ${TABLE} MODIFY action ${enumOf([...OLD_ACTIONS, ...NEW_ACTIONS])} NOT NULL`);
        }
        if (!now.targetUserNullable) {
            await query(`ALTER TABLE ${TABLE} MODIFY target_user_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL`);
        }
        if (!now.hasZoneColumn) {
            await query(`ALTER TABLE ${TABLE} ADD COLUMN target_zone_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL AFTER target_user_id`);
        }
        if (!now.indexes.has(ZONE_INDEX)) {
            await query(`ALTER TABLE ${TABLE} ADD INDEX ${ZONE_INDEX} (target_zone_id)`);
        }
        // Like target_user_id, a zone with lines in the log cannot be deleted
        if (!now.constraints.has(FOREIGN_KEY)) {
            await query(`ALTER TABLE ${TABLE} ADD CONSTRAINT ${FOREIGN_KEY} FOREIGN KEY (target_zone_id) REFERENCES zones (id) ON DELETE RESTRICT`);
        }
        // Every row that exists has its target_user_id, so none can break it
        if (!now.constraints.has(CHECK)) {
            await query(`ALTER TABLE ${TABLE} ADD CONSTRAINT ${CHECK} CHECK (target_user_id IS NOT NULL OR target_zone_id IS NOT NULL)`);
        }
    },

    async down(queryInterface) {
        const query = (sql) => queryInterface.sequelize.query(sql);

        // A row of a new action or without an account would break the old
        // rules: change nothing until they are removed
        const [[{ total }]] = await query(`
            SELECT COUNT(*) AS total FROM ${TABLE}
            WHERE action IN (${quoted(NEW_ACTIONS)}) OR target_user_id IS NULL
        `);
        if (Number(total) > 0) {
            throw new Error(`Remove these rows of ${TABLE} before undoing this migration, nothing was changed: ${total} row(s) with a new action or without target_user_id`);
        }

        const now = await state(queryInterface);
        if (now.constraints.has(CHECK)) {
            await query(`ALTER TABLE ${TABLE} DROP CHECK ${CHECK}`);
        }
        if (now.constraints.has(FOREIGN_KEY)) {
            await query(`ALTER TABLE ${TABLE} DROP FOREIGN KEY ${FOREIGN_KEY}`);
        }
        if (now.indexes.has(ZONE_INDEX)) {
            await query(`ALTER TABLE ${TABLE} DROP INDEX ${ZONE_INDEX}`);
        }
        if (now.hasZoneColumn) {
            await query(`ALTER TABLE ${TABLE} DROP COLUMN target_zone_id`);
        }
        if (now.targetUserNullable) {
            await query(`ALTER TABLE ${TABLE} MODIFY target_user_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL`);
        }
        if (now.actionType !== columnTypeOf(OLD_ACTIONS)) {
            await query(`ALTER TABLE ${TABLE} MODIFY action ${enumOf(OLD_ACTIONS)} NOT NULL`);
        }
    },
};
