'use strict';

// HU-35 (#489): the photo of each zone and the photo a request can carry
// (HU-33), in the database: files saved on the disk of the App Service can be
// lost on a deploy. Each one is kept with its small version for the lists and
// the type found in its first bytes.
const PHOTO_MAX_BYTES = 400 * 1024;
const THUMBNAIL_MAX_BYTES = 40 * 1024;
const CONTENT_TYPES = ['image/jpeg', 'image/webp'];

// MySQL does not undo the statements of a migration that fails halfway, so
// up and down only do what is still missing, and can run again.
async function existingTables(queryInterface) {
    const [rows] = await queryInterface.sequelize.query(`
        SELECT TABLE_NAME AS name FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('zone_photos', 'zone_request_photos')
    `);
    return new Set(rows.map((row) => row.name));
}

async function existingConstraints(queryInterface, table) {
    const [rows] = await queryInterface.sequelize.query(`
        SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ?
    `, { replacements: [table] });
    return new Set(rows.map((row) => row.name));
}

// The rules of each table, added only when missing: [name, SQL]
const RULES = {
    zone_photos: [
        // A removed photo keeps its row with the three columns empty, so its
        // version keeps counting: an address of an old photo never comes back
        ['zone_photos_all_or_nothing', `ADD CONSTRAINT zone_photos_all_or_nothing CHECK (
            (photo IS NULL AND thumbnail IS NULL AND content_type IS NULL)
            OR (photo IS NOT NULL AND thumbnail IS NOT NULL AND content_type IS NOT NULL))`],
        ['zone_photos_photo_size', `ADD CONSTRAINT zone_photos_photo_size CHECK (photo IS NULL OR OCTET_LENGTH(photo) BETWEEN 1 AND ${PHOTO_MAX_BYTES})`],
        ['zone_photos_thumbnail_size', `ADD CONSTRAINT zone_photos_thumbnail_size CHECK (thumbnail IS NULL OR OCTET_LENGTH(thumbnail) BETWEEN 1 AND ${THUMBNAIL_MAX_BYTES})`],
        ['zone_photos_version_positive', 'ADD CONSTRAINT zone_photos_version_positive CHECK (version >= 1)'],
    ],
    zone_request_photos: [
        ['zone_request_photos_photo_size', `ADD CONSTRAINT zone_request_photos_photo_size CHECK (OCTET_LENGTH(photo) BETWEEN 1 AND ${PHOTO_MAX_BYTES})`],
        ['zone_request_photos_thumbnail_size', `ADD CONSTRAINT zone_request_photos_thumbnail_size CHECK (OCTET_LENGTH(thumbnail) BETWEEN 1 AND ${THUMBNAIL_MAX_BYTES})`],
    ],
};

module.exports = {
    async up(queryInterface, Sequelize) {
        const tables = await existingTables(queryInterface);
        const utcNow = { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('(UTC_TIMESTAMP())') };

        if (!tables.has('zone_photos')) {
            await queryInterface.createTable('zone_photos', {
                // One row for each zone, which goes with its zone
                zone_id: { type: Sequelize.UUID, primaryKey: true, references: { model: 'zones', key: 'id' }, onDelete: 'CASCADE' },
                photo: { type: Sequelize.BLOB('medium'), allowNull: true },
                thumbnail: { type: Sequelize.BLOB, allowNull: true },
                content_type: { type: Sequelize.ENUM(...CONTENT_TYPES), allowNull: true },
                // One more on every upload and every removal: the address of
                // the photo carries it (?v=), so a changed photo never shows old
                version: { type: Sequelize.INTEGER, allowNull: false },
                // The account that uploaded or removed it last. NULL when that
                // account is deleted.
                updated_by: { type: Sequelize.UUID, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
                created_at: utcNow,
                updated_at: utcNow,
            });
        }
        if (!tables.has('zone_request_photos')) {
            await queryInterface.createTable('zone_request_photos', {
                // Only while the request is Pending: approving moves it to the
                // zone, and rejecting removes it
                request_id: { type: Sequelize.UUID, primaryKey: true, references: { model: 'zone_requests', key: 'id' }, onDelete: 'CASCADE' },
                photo: { type: Sequelize.BLOB('medium'), allowNull: false },
                thumbnail: { type: Sequelize.BLOB, allowNull: false },
                content_type: { type: Sequelize.ENUM(...CONTENT_TYPES), allowNull: false },
                created_at: utcNow,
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
        // Undoing it would lose the photos, and the versions of the removed
        // ones: an address of an old photo could come back. Change nothing
        // while there are rows.
        const counts = [];
        for (const table of ['zone_photos', 'zone_request_photos']) {
            if (tables.has(table)) {
                const [[{ total }]] = await queryInterface.sequelize.query(`SELECT COUNT(*) AS total FROM ${table}`);
                if (Number(total) > 0) counts.push(`${total} row(s) in ${table}`);
            }
        }
        if (counts.length > 0) {
            throw new Error(`Remove the photos before undoing this migration, nothing was changed: ${counts.join(', ')}`);
        }
        for (const table of ['zone_request_photos', 'zone_photos']) {
            if (tables.has(table)) {
                await queryInterface.dropTable(table);
            }
        }
    },
};
