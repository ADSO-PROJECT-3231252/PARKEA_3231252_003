// #376: the version of the terms and the personal data policy (Ley 1581 de
// 2012) that every account must have accepted. The web app shows the same
// version on /terminos (frontend/src/constants/terms.js) and sends it when
// the person accepts, so the API can tell which text was read. Changing the
// text of the policy means a new version here and there: every account must
// accept it again the next time it uses PARKEA (until then, the API answers
// 403 TERMS_NOT_ACCEPTED to everything except reading the profile and
// accepting them). #488: 2.0 adds the data of Sprint 5
// (zone administrators, parking requests, reviews and PQRS), and every
// version an account accepts stays in terms_acceptances.
const TERMS_VERSION = '2.0';

module.exports = { TERMS_VERSION };
