import { translateError } from './errorMessages';

// #482: why the session ended, for both logins. api.js adds the reason to the
// address of the login (/login?expired=1, /admin/login?roleChanged=1...).
export function sessionEndedMessage(searchParams) {
    // DEF-010: the account lost its role while it was signed in
    if (searchParams.get('roleChanged') === '1') return 'Tus permisos cambiaron. Inicia sesión de nuevo.';
    // HU-23 AC-11: the account was deactivated while it was signed in
    if (searchParams.get('deactivated') === '1') return translateError('ACCOUNT_DEACTIVATED');
    // #482: the screen needs the session of the other login
    if (searchParams.get('wrongSession') === '1') return translateError('WRONG_SESSION');
    if (searchParams.get('expired') === '1') return 'Tu sesión expiró. Inicia sesión de nuevo.';
    return '';
}
