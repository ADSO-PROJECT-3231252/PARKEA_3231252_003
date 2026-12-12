'use strict';

// HU-33: the requests to register a parking lot, with their vehicle types and
// their opening hours like a zone (HU-31, HU-29). Approving one creates the
// zone (zone_id).
const PHONE_FORMAT = "contact_phone IS NULL OR contact_phone REGEXP '^3[0-9]{9}$'";

// MySQL does not undo the statements of a migration that fails halfway, so
// up and down only do what is still missing, and can run again.
async function existingTables(queryInterface) {
    const [rows] = await queryInterface.sequelize.query(`
        SELECT TABLE_NAME AS name FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE 'zone_request%'
    `);
    return new Set(rows.map((row) => row.name));
}

async function existingConstraints(queryInterface, table) {
    const [rows] = await queryInterface.sequelize.query(`
        SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ?
        UNION
        SELECT DISTINCT INDEX_NAME FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
    `, { replacements: [table, table] });
    return new Set(rows.map((row) => row.name));
}

// The rules of each table, added only when missing: [name, SQL]
const RULES = {
    zone_requests: [
        // HU-33 AC-03: at most one Pending request for each account, also
        // with two requests sent at the same moment
        ['zone_requests_one_pending_per_user', 'ADD UNIQUE INDEX zone_requests_one_pending_per_user (pending_user_id)'],
        ['zone_requests_user_created', 'ADD INDEX zone_requests_user_created (user_id, created_at)'],
        ['zone_requests_status_created', 'ADD INDEX zone_requests_status_created (status, created_at)'],
        ['zone_requests_contact_phone_format', `ADD CONSTRAINT zone_requests_contact_phone_format CHECK (${PHONE_FORMAT})`],
        // What each status keeps: a Pending request has no answer yet, an
        // Approved one has its zone, and a Rejected one has its reason
        ['zone_requests_status_fields', `ADD CONSTRAINT zone_requests_status_fields CHECK (
            (status = 'Pending' AND reviewed_at IS NULL AND rejection_reason IS NULL AND zone_id IS NULL)
            OR (status = 'Approved' AND reviewed_at IS NOT NULL AND rejection_reason IS NULL AND zone_id IS NOT NULL)
            OR (status = 'Rejected' AND reviewed_at IS NOT NULL AND rejection_reason IS NOT NULL AND zone_id IS NULL))`],
        ['zone_requests_rejection_reason_length', 'ADD CONSTRAINT zone_requests_rejection_reason_length CHECK (rejection_reason IS NULL OR CHAR_LENGTH(rejection_reason) BETWEEN 20 AND 500)'],
    ],
    zone_request_vehicle_types: [
        ['zone_request_vehicle_types_request_type_unique', 'ADD UNIQUE INDEX zone_request_vehicle_types_request_type_unique (request_id, vehicle_type)'],
        ['zone_request_vehicle_types_total_slots_range', 'ADD CONSTRAINT zone_request_vehicle_types_total_slots_range CHECK (total_slots BETWEEN 1 AND 500)'],
        ['zone_request_vehicle_types_hourly_rate_positive', 'ADD CONSTRAINT zone_request_vehicle_types_hourly_rate_positive CHECK (hourly_rate > 0)'],
    ],
    zone_request_schedules: [
        ['zone_request_schedules_request_day_unique', 'ADD UNIQUE INDEX zone_request_schedules_request_day_unique (request_id, day_of_week)'],
        ['zone_request_schedules_day_of_week_range', 'ADD CONSTRAINT zone_request_schedules_day_of_week_range CHECK (day_of_week BETWEEN 1 AND 7)'],
        ['zone_request_schedules_open_30_minutes', 'ADD CONSTRAINT zone_request_schedules_open_30_minutes CHECK (TIME_TO_SEC(closes_at) - TIME_TO_SEC(opens_at) >= 30 * 60)'],
        ['zone_request_schedules_times_in_day', "ADD CONSTRAINT zone_request_schedules_times_in_day CHECK (opens_at >= '00:00:00' AND closes_at <= '23:59:00')"],
        ['zone_request_schedules_whole_minutes', 'ADD CONSTRAINT zone_request_schedules_whole_minutes CHECK (SECOND(opens_at) = 0 AND SECOND(closes_at) = 0)'],
    ],
};

module.exports = {
    async up(queryInterface, Sequelize) {
        const tables = await existingTables(queryInterface);
        const uuid = { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true };
        const utcNow = { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('(UTC_TIMESTAMP())') };

        if (!tables.has('zone_requests')) {
            await queryInterface.createTable('zone_requests', {
                id: uuid,
                // RESTRICT like the reservations: an account with requests is
                // not deleted by accident (#498 decides what deleting one does)
                user_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'RESTRICT' },
                name: { type: Sequelize.STRING(100), allowNull: false },
                address: { type: Sequelize.STRING(255), allowNull: false },
                latitude: { type: Sequelize.DECIMAL(10, 7), allowNull: false },
                longitude: { type: Sequelize.DECIMAL(10, 7), allowNull: false },
                open_24h: { type: Sequelize.BOOLEAN, allowNull: false },
                contact_phone: { type: Sequelize.STRING(20), allowNull: true },
                nit: { type: Sequelize.STRING(20), allowNull: true },
                description: { type: Sequelize.STRING(500), allowNull: false },
                status: { type: Sequelize.ENUM('Pending', 'Approved', 'Rejected'), allowNull: false, defaultValue: 'Pending' },
                rejection_reason: { type: Sequelize.STRING(500), allowNull: true },
                reviewed_by: { type: Sequelize.UUID, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
                reviewed_at: { type: Sequelize.DATE, allowNull: true },
                zone_id: { type: Sequelize.UUID, allowNull: true, references: { model: 'zones', key: 'id' }, onDelete: 'RESTRICT' },
                created_at: utcNow,
                updated_at: utcNow,
            });
        }
        const [[{ total: hasPendingColumn }]] = await queryInterface.sequelize.query(`
            SELECT COUNT(*) AS total FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zone_requests' AND COLUMN_NAME = 'pending_user_id'
        `);
        if (Number(hasPendingColumn) === 0) {
            // The account only while the request is Pending, so the unique
            // index allows one Pending request and any number of answered ones
            await queryInterface.sequelize.query(`ALTER TABLE zone_requests
                ADD COLUMN pending_user_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
                GENERATED ALWAYS AS (IF(status = 'Pending', user_id, NULL)) VIRTUAL AFTER user_id`);
        }
        if (!tables.has('zone_request_vehicle_types')) {
            await queryInterface.createTable('zone_request_vehicle_types', {
                id: uuid,
                request_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'zone_requests', key: 'id' }, onDelete: 'CASCADE' },
                vehicle_type: { type: Sequelize.ENUM('car', 'motorcycle', 'bicycle', 'tricycle', 'truck'), allowNull: false },
                total_slots: { type: Sequelize.INTEGER, allowNull: false },
                hourly_rate: { type: Sequelize.DECIMAL(10, 2), allowNull: false },
            });
        }
        if (!tables.has('zone_request_schedules')) {
            await queryInterface.createTable('zone_request_schedules', {
                id: uuid,
                request_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'zone_requests', key: 'id' }, onDelete: 'CASCADE' },
                day_of_week: { type: Sequelize.TINYINT, allowNull: false },
                opens_at: { type: Sequelize.TIME, allowNull: false },
                closes_at: { type: Sequelize.TIME, allowNull: false },
            });
        }

        for (const [table, rules] of Object.entries(RULES)) {
            const existing = await existingConstraints(queryInterface, table);
            for (const [name, sql] of rules) {
                if (!existing.has(name)) {
                    await queryInterface.sequelize.query(`ALTER TABLE ${table} ${sql}`);
                }
            }
        }
    },

    async down(queryInterface) {
        const tables = await existingTables(queryInterface);
        // An approved request points to its zone: undoing the requests would
        // lose who asked for each zone. Change nothing while there are any.
        if (tables.has('zone_requests')) {
            const [[{ total }]] = await queryInterface.sequelize.query('SELECT COUNT(*) AS total FROM zone_requests');
            if (Number(total) > 0) {
                throw new Error(`Remove the requests before undoing this migration, nothing was changed: ${total} row(s) in zone_requests`);
            }
        }
        for (const table of ['zone_request_schedules', 'zone_request_vehicle_types', 'zone_requests']) {
            if (tables.has(table)) {
                await queryInterface.dropTable(table);
            }
        }
    },
};
