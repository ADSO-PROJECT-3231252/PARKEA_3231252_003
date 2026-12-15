'use strict';

module.exports = {
    async up(queryInterface) {
        // One MySQL DDL statement creates the table and all its constraints.
        // UUID columns match the case-sensitive IDs of users and zones.
        await queryInterface.sequelize.query(`
            CREATE TABLE IF NOT EXISTS pqrs (
                id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin PRIMARY KEY,
                user_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
                type ENUM('Petition','Complaint','Claim','Suggestion') NOT NULL,
                subject VARCHAR(100) NOT NULL,
                message VARCHAR(2000) NOT NULL,
                zone_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
                status ENUM('New','InReview','Answered') NOT NULL DEFAULT 'New',
                answer VARCHAR(2000),
                answered_by CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
                answered_at DATETIME,
                created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
                updated_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
                INDEX pqrs_user_created (user_id, created_at),
                INDEX pqrs_status_created (status, created_at),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
                FOREIGN KEY (zone_id) REFERENCES zones(id) ON DELETE SET NULL,
                FOREIGN KEY (answered_by) REFERENCES users(id) ON DELETE SET NULL,
                CONSTRAINT pqrs_status_fields CHECK (
                    (status IN ('New','InReview') AND answer IS NULL AND answered_at IS NULL)
                    OR (status = 'Answered' AND answer IS NOT NULL AND answered_at IS NOT NULL)
                )
            ) ENGINE=InnoDB
        `);
    },
    async down(queryInterface) {
        await queryInterface.dropTable('pqrs');
    },
};
