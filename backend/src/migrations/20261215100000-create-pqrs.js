'use strict';

module.exports = {
    async up(queryInterface, S) {
        const date = { type: S.DATE, allowNull: false, defaultValue: S.literal('(UTC_TIMESTAMP())') };
        await queryInterface.createTable('pqrs', {
            id: { type: S.UUID, primaryKey: true, defaultValue: S.UUIDV4 },
            user_id: { type: S.UUID, allowNull: false, references: { model: 'users', key: 'id' } },
            type: { type: S.ENUM('Petition', 'Complaint', 'Claim', 'Suggestion'), allowNull: false },
            subject: { type: S.STRING(100), allowNull: false },
            message: { type: S.STRING(2000), allowNull: false },
            zone_id: { type: S.UUID, references: { model: 'zones', key: 'id' }, onDelete: 'SET NULL' },
            status: { type: S.ENUM('New', 'InReview', 'Answered'), allowNull: false, defaultValue: 'New' },
            answer: { type: S.TEXT('medium') },
            answered_by: { type: S.UUID, references: { model: 'users', key: 'id' } },
            answered_at: { type: S.DATE },
            created_at: date,
            updated_at: date,
        });
    },
    async down(queryInterface) {
        await queryInterface.dropTable('pqrs');
    },
};
