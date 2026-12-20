const { TermsAcceptance } = require('../models');
const { TERMS_VERSION } = require('../constants/terms');

// #488: the history of the acceptances of the terms (terms_acceptances), always
// in the transaction that changes the terms of the account in users, with that
// account already locked.

// The current version, accepted now. guardianConsentAt is the same moment
// for a person with TI, and null for everyone else.
function recordAcceptance(userId, { acceptedAt, guardianConsentAt }, transaction) {
    return TermsAcceptance.create(
        { userId, termsVersion: TERMS_VERSION, acceptedAt, guardianConsentAt },
        { transaction }
    );
}

// Before a new acceptance replaces the one in users, it is copied to the
// history if it is not there yet: one made by the API of v0.4 while the
// migration was running. The date of the declaration goes with it only when
// it is the same moment, as in the migration.
async function keepLastAcceptance(usuario, transaction) {
    if (!usuario.termsVersion) return;
    const where = { userId: usuario.id, termsVersion: usuario.termsVersion, acceptedAt: usuario.termsAcceptedAt };
    if (await TermsAcceptance.count({ where, transaction }) > 0) return;
    const sameMoment = usuario.guardianConsentAt?.getTime() === usuario.termsAcceptedAt.getTime();
    await TermsAcceptance.create({ ...where, guardianConsentAt: sameMoment ? usuario.guardianConsentAt : null }, { transaction });
}

// A sign-up that takes the place of an expired account by its email (HU-30)
// writes the data of another person on it, so the acceptances of the old one
// go away. As in expireLinks.js (#502), the rows are found with a plain read
// and deleted by id: a DELETE by user_id would lock the gaps of its index,
// where the sign-ups of the neighbouring accounts insert their own acceptance.
// An account deleted to free its document (releaseDocument) takes its rows
// with it through ON DELETE CASCADE, which does lock a gap of the index.
async function forgetAcceptances(userId, transaction) {
    const rows = await TermsAcceptance.findAll({ attributes: ['id'], where: { userId }, transaction });
    if (rows.length > 0) {
        await TermsAcceptance.destroy({ where: { id: rows.map((row) => row.id) }, transaction });
    }
}

module.exports = { recordAcceptance, keepLastAcceptance, forgetAcceptances };
