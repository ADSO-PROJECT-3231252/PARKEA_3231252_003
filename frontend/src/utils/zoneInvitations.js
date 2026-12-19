import { isValidEmail } from './validators';
import { COLOMBIA_TIME_ZONE } from './format';

// HU-38 (#494): what the screens of the invitations to administer a zone share.

// "25 de diciembre de 2026, 8:40 p. m.", in Colombia time like the email.
// Some browsers put special spaces in "p. m.": they become plain ones, so
// the text is the same everywhere.
const DATE = new Intl.DateTimeFormat('es-CO', { timeZone: COLOMBIA_TIME_ZONE, dateStyle: 'long' });
const TIME = new Intl.DateTimeFormat('es-CO', { timeZone: COLOMBIA_TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true });
const plainSpaces = (text) => text.replace(/\s/g, ' ');

export const invitationDate = (iso) => plainSpaces(DATE.format(new Date(iso)));
export const invitationDateTime = (iso) => `${invitationDate(iso)}, ${plainSpaces(TIME.format(new Date(iso)))}`;

// The usual checks before sending (an email, at most 100 characters). The
// API is stricter with the format: its 400 is shown under the field too.
export const EMAIL_MAX_LENGTH = 100;

export function inviteEmailError(text) {
    const email = text.trim();
    if (!email) return 'Escribe el correo de la persona.';
    if (!isValidEmail(email)) return 'Escribe un correo válido.';
    if (email.length > EMAIL_MAX_LENGTH) return `El correo puede tener máximo ${EMAIL_MAX_LENGTH} caracteres.`;
    return '';
}

// AC-01: the same sentence whatever the email is
export const INVITE_SENT = 'Si ese correo es de una cuenta que puede administrar esta zona, le enviamos la invitación. Tiene 7 días para aceptarla.';

// Who invited, as "Mis invitaciones" says it: the short name of the zone
// administrator, or the platform when the super admin invited. A zone
// administrator whose account was deleted has no name.
export function inviterText(invitation) {
    if (!invitation.requiresApproval) return 'el administrador de PARKEA';
    return invitation.inviterName ?? 'un administrador de la zona';
}
