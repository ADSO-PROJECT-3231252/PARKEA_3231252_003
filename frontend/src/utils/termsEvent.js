// #376: the event that opens the terms (TermsGate) when the API answers
// TERMS_NOT_ACCEPTED, for example to a session saved before the terms existed.
// services/api.js sends it and AuthContext listens to it.
export const TERMS_REQUIRED_EVENT = 'parkea:terms-required';
