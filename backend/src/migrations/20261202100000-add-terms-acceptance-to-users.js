'use strict';

// #376: the version of the terms and the personal data policy that the
// account accepted, and when (Ley 1581 de 2012, article 9: an authorization
// that can be checked later). Both are NULL until the person accepts: the
// accounts that already exist never gave that authorization, so they must
// accept at their next sign-in. The check keeps the two together, so there
// is never a version without its date or a date without its version.
// guardian_consent_at is when a person with TI (a minor, from 16 years old,
// the age of a driving licence) declared that the legal representative
// authorized the processing of the data (Ley 1581, article 7, and Decreto 1377
// de 2013, article 12); NULL for every other account.
const CHECK = 'users_terms_version_with_date';

// MySQL does not undo the statements of a migration that fails halfway, so
// up and down only do what is still missing, and can run again.
async function hasCheck(queryInterface) {
    const [[{ total }]] = await queryInterface.sequelize.query(`
        SELECT COUNT(*) AS total FROM information_schema.TABLE_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
        AND CONSTRAINT_TYPE = 'CHECK' AND CONSTRAINT_NAME = '${CHECK}'
    `);
    return Number(total) > 0;
}

module.exports = {
    async up(queryInterface, Sequelize) {
        const columns = await queryInterface.describeTable('users');
        if (!columns.terms_version) {
            await queryInterface.addColumn('users', 'terms_version', {
                type: Sequelize.STRING(20),
                allowNull: true,
            });
        }
        if (!columns.terms_accepted_at) {
            await queryInterface.addColumn('users', 'terms_accepted_at', {
                type: Sequelize.DATE,
                allowNull: true,
            });
        }
        if (!columns.guardian_consent_at) {
            await queryInterface.addColumn('users', 'guardian_consent_at', {
                type: Sequelize.DATE,
                allowNull: true,
            });
        }
        if (!(await hasCheck(queryInterface))) {
            await queryInterface.sequelize.query(
                `ALTER TABLE users ADD CONSTRAINT ${CHECK} CHECK ((terms_version IS NULL) = (terms_accepted_at IS NULL))`
            );
        }
    },

    async down(queryInterface) {
        if (await hasCheck(queryInterface)) {
            await queryInterface.sequelize.query(`ALTER TABLE users DROP CHECK ${CHECK}`);
        }
        const columns = await queryInterface.describeTable('users');
        if (columns.guardian_consent_at) {
            await queryInterface.removeColumn('users', 'guardian_consent_at');
        }
        if (columns.terms_accepted_at) {
            await queryInterface.removeColumn('users', 'terms_accepted_at');
        }
        if (columns.terms_version) {
            await queryInterface.removeColumn('users', 'terms_version');
        }
    },
};
