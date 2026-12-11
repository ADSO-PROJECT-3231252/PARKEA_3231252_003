'use strict';

// HU-33 AC-09: the phone of the parking lot, which users see in "Reservar
// cupo". Optional, with the rules of the phone of an account (personRules.js).
// Never the personal phone of the owner.
const CHECK = 'zones_contact_phone_format';

// MySQL does not undo the statements of a migration that fails halfway, so
// up and down only do what is still missing, and can run again.
async function state(queryInterface) {
    const [[{ column }]] = await queryInterface.sequelize.query(`
        SELECT COUNT(*) AS \`column\` FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zones' AND COLUMN_NAME = 'contact_phone'
    `);
    const [[{ check }]] = await queryInterface.sequelize.query(`
        SELECT COUNT(*) AS \`check\` FROM information_schema.TABLE_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'zones' AND CONSTRAINT_NAME = '${CHECK}'
    `);
    return { hasColumn: Number(column) > 0, hasCheck: Number(check) > 0 };
}

module.exports = {
    async up(queryInterface) {
        const now = await state(queryInterface);
        if (!now.hasColumn) {
            await queryInterface.sequelize.query('ALTER TABLE zones ADD COLUMN contact_phone VARCHAR(20) NULL AFTER longitude');
        }
        if (!now.hasCheck) {
            await queryInterface.sequelize.query(`ALTER TABLE zones ADD CONSTRAINT ${CHECK} CHECK (contact_phone IS NULL OR contact_phone REGEXP '^3[0-9]{9}$')`);
        }
    },

    async down(queryInterface) {
        const now = await state(queryInterface);
        if (now.hasCheck) {
            await queryInterface.sequelize.query(`ALTER TABLE zones DROP CHECK ${CHECK}`);
        }
        if (now.hasColumn) {
            await queryInterface.sequelize.query('ALTER TABLE zones DROP COLUMN contact_phone');
        }
    },
};
