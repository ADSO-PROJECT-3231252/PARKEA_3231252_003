import { COLOMBIA_TIME_ZONE, formatDate, formatTime, keepTogether } from './format';

// #485 (HU-33): the rules and texts of "Solicitudes", where the super admin
// reads, approves and rejects the requests to register a parking lot.

// The API answers 20 a page unless asked for another number
export const REQUEST_PAGE_SIZE = 20;

// The filter starts in "Pendientes", which is what has to be answered.
// "Todas" sends no status, so the API answers every request.
export const REQUEST_FILTERS = [
    { status: 'Pending', label: 'Pendientes' },
    { status: 'Approved', label: 'Aprobadas' },
    { status: 'Rejected', label: 'Rechazadas' },
    { status: '', label: 'Todas' },
];

export const DEFAULT_REQUEST_FILTER = 'Pending';

// "Pendientes (3)": the count comes from the API (pendingCount), whatever
// filter is chosen
export const filterLabel = ({ status, label }, pendingCount) =>
    status === 'Pending' ? `${label} (${pendingCount})` : label;

// The line under the title. `count` goes in bold, so the line comes in parts:
// "… parqueadero. **3 pendientes** por responder." / "**1 pendiente** …" /
// "No hay pendientes por responder."
export const PENDING_LEAD = 'Revisa las solicitudes para registrar un parqueadero.';

export function pendingLine(pendingCount) {
    if (pendingCount === 0) return { count: null, rest: 'No hay pendientes por responder.' };
    return { count: `${pendingCount} ${pendingCount === 1 ? 'pendiente' : 'pendientes'}`, rest: 'por responder.' };
}

// What the list says when a filter has no requests
export const EMPTY_TEXTS = {
    Pending: { title: 'No hay solicitudes pendientes.', hint: 'Cuando alguien pida registrar su parqueadero, aparecerá aquí.' },
    Approved: { title: 'Todavía no hay solicitudes aprobadas.' },
    Rejected: { title: 'Todavía no hay solicitudes rechazadas.' },
    '': { title: 'Todavía no hay solicitudes.' },
};

// A date and time in Colombia, on any computer: "12 de dic de 2026, 09:41 a. m."
// (the time never splits across two lines)
export const colombiaDateTime = (isoString) =>
    `${formatDate(isoString, COLOMBIA_TIME_ZONE)}, ${keepTogether(formatTime(isoString, COLOMBIA_TIME_ZONE))}`;

// When an answered request was reviewed: "Aprobada el 12 de dic de 2026"
export function reviewedLine(request) {
    if (!request?.reviewedAt) return null;
    const day = formatDate(request.reviewedAt, COLOMBIA_TIME_ZONE);
    if (request.status === 'Approved') return `Aprobada el ${day}`;
    if (request.status === 'Rejected') return `Rechazada el ${day}`;
    return null;
}

// The coordinates as the zone forms show them, without zeros at the end
// (MySQL sends a DECIMAL as text: "4.8391000")
export const coordinatesText = (request) => `${Number(request.latitude)}, ${Number(request.longitude)}`;

export const googleMapsUrl = (request) =>
    `https://www.google.com/maps?q=${Number(request.latitude)},${Number(request.longitude)}`;
