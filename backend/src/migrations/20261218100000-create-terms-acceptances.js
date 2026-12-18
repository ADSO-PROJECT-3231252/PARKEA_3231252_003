'use strict';

const { randomUUID } = require('node:crypto');

// #488: every version of the terms and the personal data policy that an
// account accepted, with its date and, for a person with TI, the date of the
// declaration of the legal representative. Ley 1581 de 2012 (article 17 b)
// and Decreto 1377 de 2013 (article 8) ask to keep the proof of the
// authorization; users only keeps the last one, which the gate of the terms
// reads (#376), so accepting a new version would lose the date of the old one.
//
// The acceptances that already exist are copied, one row per account with a
// version. The date of the declaration goes with an acceptance only when it is
// the same moment, as #376 saves them: an account that accepted again after
// turning 18 keeps the date of the declaration in users, but that acceptance
// was its own.
const TABLE = 'terms_acceptances';
const CHECK = 'terms_acceptances_guardian_with_acceptance';

module.exports = {
    async up(queryInterface, Sequelize) {
        if (await queryInterface.tableExists(TABLE)) {
            throw new Error(`The ${TABLE} table already exists. Check its schema before migrating.`);
        }
        // A run that stopped halfway (the process died) can leave its staging
        // table. It was never published, and it holds the name of the check,
        // which must be unique in the database, so it goes first.
        const [leftovers] = await queryInterface.sequelize.query(`
            SELECT TABLE_NAME AS name FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE 'terms\\_acceptances\\_stage\\_%'
        `);
        for (const { name } of leftovers) {
            await queryInterface.dropTable(name);
        }

        // MySQL commits each DDL statement. Publish only the finished table,
        // with the acceptances already in it.
        const staging = `${TABLE}_stage_${randomUUID().replaceAll('-', '')}`;
        const quoted = queryInterface.quoteIdentifier(staging);
        await queryInterface.createTable(staging, {
            id: { type: Sequelize.UUID, primaryKey: true, allowNull: false },
            user_id: {
                type: Sequelize.UUID, allowNull: false,
                references: { model: 'users', key: 'id' }, onDelete: 'CASCADE',
            },
            terms_version: { type: Sequelize.STRING(20), allowNull: false },
            accepted_at: { type: Sequelize.DATE, allowNull: false },
            guardian_consent_at: { type: Sequelize.DATE, allowNull: true },
        }, { engine: 'InnoDB' });
        try {
            await queryInterface.addIndex(staging, ['user_id', 'accepted_at'], { name: 'terms_acceptances_user_accepted' });
            await queryInterface.sequelize.query(`
                ALTER TABLE ${quoted} ADD CONSTRAINT ${CHECK}
                CHECK (guardian_consent_at IS NULL OR guardian_consent_at = accepted_at)
            `);
            // The dates are copied by MySQL, so no time zone of the connection
            // can move them
            const [accounts] = await queryInterface.sequelize.query('SELECT id FROM users WHERE terms_version IS NOT NULL');
            for (const { id } of accounts) {
                await queryInterface.sequelize.query(`
                    INSERT INTO ${quoted} (id, user_id, terms_version, accepted_at, guardian_consent_at)
                    SELECT ?, id, terms_version, terms_accepted_at,
                        CASE WHEN guardian_consent_at = terms_accepted_at THEN guardian_consent_at END
                    FROM users WHERE id = ? AND terms_version IS NOT NULL
                `, { replacements: [randomUUID(), id] });
            }
            await queryInterface.renameTable(staging, TABLE);
        } catch (error) {
            await queryInterface.dropTable(staging);
            throw error;
        }
    },

    async down(queryInterface) {
        // users still has the last acceptance of each account
        await queryInterface.dropTable(TABLE);
    },
};
