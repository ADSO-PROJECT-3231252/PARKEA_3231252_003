// Shared constants and helpers for the user management screen (HU-23).

export const PAGE_SIZE_OPTIONS = [10, 25, 50];

// HU-32: the three roles, in the order of the filter. The label of a zone
// administrator is the one of the header.
export const ROLE_LABELS = { admin: 'Administrador', zone_admin: 'Administrador de zona', user: 'Usuario' };

// "Cambiar rol" is one button: a user becomes an administrator, and an
// administrator or a zone administrator becomes a user. Nobody becomes a zone
// administrator here (only an approved request does it), and a zone
// administrator never becomes an administrator (400 ZONE_ADMIN_ONLY_TO_USER).
export function nextRoleOf(role) {
    return role === 'user' ? 'admin' : 'user';
}

// "Tipo de acción" of each change of the log (HU-23, and HU-32 since #485)
export const ACTION_LABELS = {
    role_changed: 'Cambio de rol',
    status_changed: 'Cambio de estado',
    request_approved: 'Solicitud aprobada',
    request_rejected: 'Solicitud rechazada',
    zone_admin_added: 'Administrador de zona agregado',
    zone_admin_removed: 'Administrador de zona quitado',
    zone_photo_removed: 'Foto de zona eliminada',
    review_hidden: 'Reseña ocultada',
    // HU-38 (#494)
    zone_admin_invited: 'Invitación enviada',
    zone_admin_invitation_accepted: 'Invitación aceptada',
    zone_admin_invitation_rejected: 'Invitación rechazada',
    zone_admin_invitation_approved: 'Invitación aprobada',
};

// #485: the zone of a line. A rejected request created no zone, so its name
// comes from `details`: `Request rejected: zone "Name"`.
export function logZoneName(log) {
    if (log.targetZone?.name) return log.targetZone.name;
    const match = /zone "(.+)"$/.exec(log.details || '');
    return match ? match[1] : '';
}

const startWithCapital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// The backend's audit-log `details` field is a short English sentence
// (e.g. `Role changed from "user" to "admin"` / `Status changed to active`).
// Parse the part we need and render it as a Spanish sentence.
export function describeLog(log) {
    const targetName = log.targetUser?.fullName || 'Un usuario';
    const adminName = log.admin?.fullName || 'un administrador';
    const zoneName = logZoneName(log);
    const ofZone = zoneName ? `la zona ${zoneName}` : 'una zona';
    // In the middle of a sentence, a user without a name is "un usuario"
    const user = log.targetUser?.fullName || 'un usuario';

    switch (log.action) {
        case 'request_approved':
            return startWithCapital(`${adminName} aprobó la solicitud de ${user} y se creó ${ofZone}.`);
        case 'request_rejected':
            return startWithCapital(`${adminName} rechazó la solicitud de ${user} para ${ofZone}.`);
        case 'zone_admin_added':
            return `${targetName} fue agregado como administrador de ${ofZone} por ${adminName}.`;
        case 'zone_admin_removed':
            return `${targetName} fue quitado como administrador de ${ofZone} por ${adminName}.`;
        case 'zone_photo_removed':
            return startWithCapital(`${adminName} eliminó la foto de ${ofZone}.`);
        case 'review_hidden':
            return startWithCapital(`${adminName} ocultó una reseña de ${ofZone}.`);
        // HU-38 (#494): in the answers of the invited account, `admin` is
        // that account
        case 'zone_admin_invited':
            return startWithCapital(`${adminName} invitó a ${user} a administrar ${ofZone}.`);
        case 'zone_admin_invitation_accepted':
            return startWithCapital(`${user} aceptó la invitación para administrar ${ofZone}.`);
        case 'zone_admin_invitation_rejected':
            return log.adminId && log.adminId === log.targetUserId
                ? startWithCapital(`${user} rechazó la invitación para administrar ${ofZone}.`)
                : startWithCapital(`${adminName} rechazó que ${user} administre ${ofZone}.`);
        case 'zone_admin_invitation_approved':
            return startWithCapital(`${adminName} aprobó que ${user} administre ${ofZone}.`);
        default:
            break;
    }

    if (log.action === 'status_changed') {
        const activated = /to active$/i.test(log.details || '');
        return `${targetName} fue ${activated ? 'activado' : 'desactivado'} por ${adminName}.`;
    }

    if (log.action === 'role_changed') {
        const match = /from "(\w+)" to "(\w+)"/i.exec(log.details || '');
        if (match) {
            const [, from, to] = match;
            const fromLabel = ROLE_LABELS[from] || from;
            const toLabel = ROLE_LABELS[to] || to;
            return `${targetName} cambió de rol de ${fromLabel} a ${toLabel} por ${adminName}.`;
        }
        return `${targetName} tuvo un cambio de rol realizado por ${adminName}.`;
    }

    return log.details || `${targetName}: acción registrada por ${adminName}.`;
}

// Page numbers to show: first, current-1/current/current+1 and last,
// with an ellipsis marker wherever numbers are skipped.
export function getPageWindow(current, total) {
    const keep = new Set([1, total, current, current - 1, current + 1]);
    const sorted = [...keep].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
    const result = [];
    let prev = 0;
    for (const n of sorted) {
        if (prev && n - prev > 1) result.push(`ellipsis-${n}`);
        result.push(n);
        prev = n;
    }
    return result;
}
