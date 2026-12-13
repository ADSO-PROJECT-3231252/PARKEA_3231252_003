'use strict';

// HU-36: one review per finished reservation. Hidden reviews remain
// available for moderation but do not count towards the zone rating.
const TABLE = 'zone_reviews';

async function tableExists(queryInterface) {
    const [[{ total }]] = await queryInterface.sequelize.query(`
        SELECT COUNT(*) AS total FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'
    `);
    return Number(total) > 0;
}

async function existingConstraints(queryInterface) {
    const [rows] = await queryInterface.sequelize.query(`
        SELECT CONSTRAINT_NAME AS name
        FROM information_schema.TABLE_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'
        UNION
        SELECT DISTINCT INDEX_NAME AS name
        FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'
    `);

    return new Set(rows.map((row) => row.name));
}

const RULES = [
    [
        'zone_reviews_reservation_unique',
        'ADD UNIQUE INDEX zone_reviews_reservation_unique (reservation_id)',
    ],
    [
        'zone_reviews_zone_visible_created',
        'ADD INDEX zone_reviews_zone_visible_created (zone_id, is_hidden, created_at)',
    ],
    [
        'zone_reviews_rating_range',
        'ADD CONSTRAINT zone_reviews_rating_range CHECK (rating BETWEEN 1 AND 5)',
    ],
    [
        'zone_reviews_reply_fields',
        `ADD CONSTRAINT zone_reviews_reply_fields CHECK (
            (owner_reply IS NULL AND replied_at IS NULL)
            OR (owner_reply IS NOT NULL AND replied_at IS NOT NULL)
        )`,
    ],
    [
        'zone_reviews_hidden_fields',
        `ADD CONSTRAINT zone_reviews_hidden_fields CHECK (
            (is_hidden = 0 AND hidden_at IS NULL)
            OR (is_hidden = 1 AND hidden_at IS NOT NULL)
        )`,
    ],
];

module.exports = {
    async up(queryInterface, Sequelize) {
        const utcNow = {
            type: Sequelize.DATE,
            allowNull: false,
            defaultValue: Sequelize.literal('(UTC_TIMESTAMP())'),
        };

        if (!(await tableExists(queryInterface))) {
            await queryInterface.createTable(TABLE, {
                id: {
                    type: Sequelize.UUID,
                    defaultValue: Sequelize.UUIDV4,
                    primaryKey: true,
                },
                reservation_id: {
                    type: Sequelize.UUID,
                    allowNull: false,
                    references: { model: 'reservations', key: 'id' },
                    onDelete: 'RESTRICT',
                },
                user_id: {
                    type: Sequelize.UUID,
                    allowNull: false,
                    references: { model: 'users', key: 'id' },
                    onDelete: 'RESTRICT',
                },
                zone_id: {
                    type: Sequelize.UUID,
                    allowNull: false,
                    references: { model: 'zones', key: 'id' },
                    onDelete: 'RESTRICT',
                },
                rating: {
                    type: Sequelize.TINYINT,
                    allowNull: false,
                },
                comment: {
                    type: Sequelize.STRING(500),
                    allowNull: true,
                },
                owner_reply: {
                    type: Sequelize.STRING(500),
                    allowNull: true,
                },
                replied_at: {
                    type: Sequelize.DATE,
                    allowNull: true,
                },
                is_hidden: {
                    type: Sequelize.BOOLEAN,
                    allowNull: false,
                    defaultValue: false,
                },
                hidden_by: {
                    type: Sequelize.UUID,
                    allowNull: true,
                    references: { model: 'users', key: 'id' },
                    onDelete: 'SET NULL',
                },
                hidden_at: {
                    type: Sequelize.DATE,
                    allowNull: true,
                },
                created_at: utcNow,
                updated_at: utcNow,
            });
        }

        // MySQL can keep changes from a partially completed migration.
        // Add only the constraints and indexes that are still missing.
        const existing = await existingConstraints(queryInterface);

        for (const [name, sql] of RULES) {
            if (!existing.has(name)) {
                await queryInterface.sequelize.query(
                    `ALTER TABLE ${TABLE} ${sql}`,
                );
            }
        }
    },

    async down(queryInterface) {
        if (!(await tableExists(queryInterface))) return;

        const [[{ total }]] = await queryInterface.sequelize.query(
            `SELECT COUNT(*) AS total FROM ${TABLE}`,
        );

        if (Number(total) > 0) {
            throw new Error(
                `Cannot undo this migration while zone_reviews contains ${total} row(s)`,
            );
        }

        await queryInterface.dropTable(TABLE);
    },
};
