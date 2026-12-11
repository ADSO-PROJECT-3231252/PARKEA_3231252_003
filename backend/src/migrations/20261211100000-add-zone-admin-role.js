'use strict';

// HU-32: the zone administrator role. The role is inserted here and not only
// in the seeder, because the seeders already ran on the published database.
// Its id follows the ids of the roles seeder.
const ZONE_ADMIN_ROLE_ID = 'a1b2c3d4-0000-0000-0000-000000000003';
const WITH_ZONE_ADMIN = "enum('admin','user','zone_admin')";

// MySQL does not undo the statements of a migration that fails halfway, so
// up and down only do what is still missing, and can run again.
async function roleColumnType(queryInterface) {
    const [[{ type }]] = await queryInterface.sequelize.query(`
        SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'roles' AND COLUMN_NAME = 'name'
    `);
    return type;
}

async function roleExists(queryInterface) {
    const [[{ total }]] = await queryInterface.sequelize.query("SELECT COUNT(*) AS total FROM roles WHERE name = 'zone_admin'");
    return Number(total) > 0;
}

module.exports = {
    async up(queryInterface) {
        // Adding a value at the end of the list cannot break a row
        if ((await roleColumnType(queryInterface)) !== WITH_ZONE_ADMIN) {
            await queryInterface.sequelize.query(
                "ALTER TABLE roles MODIFY name ENUM('admin', 'user', 'zone_admin') NOT NULL"
            );
        }
        if (!(await roleExists(queryInterface))) {
            await queryInterface.sequelize.query(
                "INSERT INTO roles (id, name) VALUES (?, 'zone_admin')",
                { replacements: [ZONE_ADMIN_ROLE_ID] }
            );
        }
    },

    async down(queryInterface) {
        // An account with the role would be left without one: change nothing
        // until it has another role
        const [[{ total }]] = await queryInterface.sequelize.query(`
            SELECT COUNT(*) AS total FROM users AS u
            JOIN roles AS r ON r.id = u.role_id
            WHERE r.name = 'zone_admin'
        `);
        if (Number(total) > 0) {
            throw new Error(`Change the role of these accounts before undoing this migration, nothing was changed: ${total} account(s) with the zone_admin role`);
        }

        if (await roleExists(queryInterface)) {
            await queryInterface.sequelize.query("DELETE FROM roles WHERE name = 'zone_admin'");
        }
        if ((await roleColumnType(queryInterface)) === WITH_ZONE_ADMIN) {
            await queryInterface.sequelize.query("ALTER TABLE roles MODIFY name ENUM('admin', 'user') NOT NULL");
        }
    },
};
