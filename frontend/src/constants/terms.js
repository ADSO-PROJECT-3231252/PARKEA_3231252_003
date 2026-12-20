// #376: the version of the terms and the personal data policy shown on
// /terminos. The API keeps the same one (backend/src/constants/terms.js) and
// only accepts this version: a page opened before a new version answers 409
// TERMS_VERSION_OUTDATED. Changing the text of the policy means a new version
// here and in the backend, and every account accepts it again. #488: 2.0
// adds the data of Sprint 5 (TermsText.jsx, "Cambios en estos términos").
export const TERMS_VERSION = '2.0';

// The day this version takes effect, as the page shows it: the day of the
// deploy of v0.5
export const TERMS_EFFECTIVE_DATE = '20 de diciembre de 2026';

// Where the requests about the personal data are answered
export const CONTACT_EMAIL = 'contacto@parkeaweb.me';

// The messages of the checkboxes of the terms (TermsConsent) when they are not checked
export const TERMS_CONSENT_MESSAGES = {
    acceptTerms: 'Debes aceptar los términos y la política de tratamiento de datos.',
    guardianConsent: 'Necesitas la autorización de tu madre, padre o representante legal.',
};
