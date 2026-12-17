'use strict';

const { randomUUID } = require('node:crypto');

module.exports = {
    async up(queryInterface, Sequelize) {
        if (await queryInterface.tableExists('pqrs')) {
            throw new Error('The pqrs table already exists. Check its schema before migrating.');
        }

        // MySQL commits each DDL statement. Publish only the finished table.
        const staging = `pqrs_stage_${randomUUID().replaceAll('-', '')}`;
        await queryInterface.createTable(staging, {
            id: { type: Sequelize.UUID, primaryKey: true, allowNull: false },
            user_id: {
                type: Sequelize.UUID, allowNull: false,
                references: { model: 'users', key: 'id' }, onDelete: 'RESTRICT',
            },
            type: { type: Sequelize.ENUM('Petition', 'Complaint', 'Claim', 'Suggestion'), allowNull: false },
            subject: { type: Sequelize.STRING(100), allowNull: false },
            message: { type: Sequelize.STRING(2000), allowNull: false },
            zone_id: {
                type: Sequelize.UUID, allowNull: true,
                references: { model: 'zones', key: 'id' }, onDelete: 'SET NULL',
            },
            status: { type: Sequelize.ENUM('New', 'InReview', 'Answered'), allowNull: false, defaultValue: 'New' },
            answer: { type: Sequelize.STRING(2000), allowNull: true },
            answered_by: {
                type: Sequelize.UUID, allowNull: true,
                references: { model: 'users', key: 'id' }, onDelete: 'SET NULL',
            },
            answered_at: { type: Sequelize.DATE, allowNull: true },
            created_at: { type: Sequelize.DATE(3), allowNull: false, defaultValue: Sequelize.literal('(UTC_TIMESTAMP(3))') },
            updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('(UTC_TIMESTAMP())') },
        }, { engine: 'InnoDB' });
        try {
            await queryInterface.addIndex(staging, ['user_id', 'created_at'], { name: 'pqrs_user_created' });
            await queryInterface.addIndex(staging, ['status', 'created_at'], { name: 'pqrs_status_created' });
            await queryInterface.sequelize.query(`
                ALTER TABLE ${queryInterface.quoteIdentifier(staging)} ADD CONSTRAINT pqrs_status_fields CHECK (
                    (status IN ('New','InReview') AND answer IS NULL AND answered_at IS NULL)
                    OR (status = 'Answered' AND answer IS NOT NULL AND answered_at IS NOT NULL)
                )
            `);
            await queryInterface.renameTable(staging, 'pqrs');
        } catch (error) {
            await queryInterface.dropTable(staging);
            throw error;
        }
    },
    async down(queryInterface) {
        await queryInterface.dropTable('pqrs');
    },
};
