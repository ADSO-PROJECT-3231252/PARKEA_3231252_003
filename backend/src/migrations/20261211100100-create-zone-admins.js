'use strict';

// HU-32: the administrators of each zone. A zone can have more than one, and
// a zone without rows here belongs to the platform (only the super admin
// manages it).
const TABLE = 'zone_admins';
const UNIQUE_INDEX = 'zone_admins_zone_user_unique';
const USER_INDEX = 'zone_admins_user_id';

// MySQL does not undo the statements of a migration that fails halfway, so
// up and down only do what is still missing, and can run again.
async function tableExists(queryInterface) {
    const [[{ total }]] = await queryInterface.sequelize.query(`
        SELECT COUNT(*) AS total FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'
    `);
    return Number(total) > 0;
}

async function existingIndexes(queryInterface) {
    const [rows] = await queryInterface.sequelize.query(`
        SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'
    `);
    return new Set(rows.map((row) => row.name));
}

module.exports = {
    async up(queryInterface, Sequelize) {
        if (!(await tableExists(queryInterface))) {
            await queryInterface.createTable(TABLE, {
                id: {
                    type: Sequelize.UUID,
                    defaultValue: Sequelize.UUIDV4,
                    primaryKey: true,
                },
                // The zone and the account go with their rows: zones are never
                // deleted by the API, and an account that is deleted leaves its
                // zones
                zone_id: {
                    type: Sequelize.UUID,
                    allowNull: false,
                    references: { model: 'zones', key: 'id' },
                    onDelete: 'CASCADE',
                },
                user_id: {
                    type: Sequelize.UUID,
                    allowNull: false,
                    references: { model: 'users', key: 'id' },
                    onDelete: 'CASCADE',
                },
                // The super admin who approved the request or added them. NULL
                // for the rows of the seeders, and when that account is deleted.
                added_by: {
                    type: Sequelize.UUID,
                    allowNull: true,
                    references: { model: 'users', key: 'id' },
                    onDelete: 'SET NULL',
                },
                // #391: like the other dates, in UTC when the row does not send it
                created_at: {
                    type: Sequelize.DATE,
                    allowNull: false,
                    defaultValue: Sequelize.literal('(UTC_TIMESTAMP())'),
                },
            });
        }

        const indexes = await existingIndexes(queryInterface);
        if (!indexes.has(UNIQUE_INDEX)) {
            await queryInterface.addIndex(TABLE, ['zone_id', 'user_id'], { unique: true, name: UNIQUE_INDEX });
        }
        // The zones of one account, read on every request of a zone administrator
        if (!indexes.has(USER_INDEX)) {
            await queryInterface.addIndex(TABLE, ['user_id'], { name: USER_INDEX });
        }
    },

    async down(queryInterface) {
        if (!(await tableExists(queryInterface))) {
            return;
        }
        // Dropping the table would leave each of these accounts as a zone
        // administrator without zones: change nothing until they go back to
        // user ("Cambiar rol" removes their rows)
        const [[{ total }]] = await queryInterface.sequelize.query(`SELECT COUNT(*) AS total FROM ${TABLE}`);
        if (Number(total) > 0) {
            throw new Error(`Change these zone administrators to user before undoing this migration, nothing was changed: ${total} row(s) in ${TABLE}`);
        }
        await queryInterface.dropTable(TABLE);
    },
};
