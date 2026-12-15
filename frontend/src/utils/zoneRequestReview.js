import { COLOMBIA_TIME_ZONE, formatDate, formatTime, keepTogether } from './format';
import { translateError } from './errorMessages';
import { lengthOf } from './zoneRequest';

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
// filter is chosen. While it is not known (null: the list is loading or could
// not be read) it says only "Pendientes", never a zero that is not true.
export const filterLabel = ({ status, label }, pendingCount) =>
    status === 'Pending' && pendingCount !== null ? `${label} (${pendingCount})` : label;

// The line under the title. `count` goes in bold, so the line comes in parts:
// "… parqueadero. **3 pendientes** por responder." / "**1 pendiente** …" /
// "No hay pendientes por responder."
export const PENDING_LEAD = 'Revisa las solicitudes para registrar un parqueadero.';

export function pendingLine(pendingCount) {
    if (pendingCount === null) return { count: null, rest: null };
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

// "Aprobar" (texts of the Product Owner). The phone of the parking lot is
// optional: without one the zone gets none, so the message does not promise it.
const sender = (request) => request.user?.fullName ?? 'esta persona';

export function approveMessage(request) {
    const what = request.contactPhone ? 'cupos, tarifas, horario y teléfono' : 'cupos, tarifas y horario';
    return `Vas a aprobar la solicitud de ${sender(request)}. Se creará la zona ${request.name} con sus tipos de vehículo, ${what}, y aparecerá en la lista pública. ${sender(request)} la administrará como administrador de zona y le llegará un correo con el enlace al login de administradores.`;
}

export const approveSuccess = (request) =>
    `Aprobaste la solicitud de ${sender(request)}. La zona ${request.name} ya está creada y aparece en la lista pública.`;

// ZONE_NAME_TAKEN says something else when it comes from approving: the only
// way out is to reject the request and ask for a new one
export const APPROVE_NAME_TAKEN = 'Ya existe una zona con este nombre. Rechaza la solicitud y pide en el motivo que envíe una nueva con otro nombre.';

export const approveErrorText = (code) => (code === 'ZONE_NAME_TAKEN' ? APPROVE_NAME_TAKEN : translateError(code));

// After these answers approving again gives the same answer, so "Aprobar
// solicitud" is turned off and only "Cancelar" is left
export const APPROVE_DEAD_ENDS = ['ZONE_NAME_TAKEN', 'ZONE_REQUEST_ACCOUNT_IS_ADMIN', 'ZONE_REQUEST_ALREADY_REVIEWED', 'ZONE_REQUEST_NOT_FOUND'];

// After these the list on screen is old (another admin answered it, or it is
// gone), so the screen reads it again
export const LIST_IS_OLD = ['ZONE_REQUEST_ALREADY_REVIEWED', 'ZONE_REQUEST_NOT_FOUND'];

// "Rechazar" (texts of the Product Owner). The reason is counted without the
// spaces at the ends, and an emoji is one character; for the minimum, the
// characters that show nothing do not count either.
export const REASON_MIN = 20;
export const REASON_MAX = 500;
export const REASON_ERROR = `El motivo debe tener entre ${REASON_MIN} y ${REASON_MAX} caracteres.`;

// #526: characters that show nothing (zero width spaces, control characters,
// the blank of braille) do not count for the minimum: 20 of them are no
// reason. The maximum stays on the text the API receives.
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cc}\u2800]/gu;
export const visibleLengthOf = (reason) => lengthOf(reason.replace(INVISIBLE, ''));

export const isReasonValid = (reason) => visibleLengthOf(reason) >= REASON_MIN && lengthOf(reason) <= REASON_MAX;
export const reasonCounter = (reason) => `${lengthOf(reason)} de ${REASON_MAX} caracteres`;

export const rejectMessage = (request) =>
    `Vas a rechazar la solicitud de ${sender(request)} para la zona ${request.name}. Le llegará un correo con el motivo y podrá enviar una nueva solicitud.`;

export const rejectSuccess = (request) => `Rechazaste la solicitud de ${sender(request)} para la zona ${request.name}.`;

// After these rejecting again gives the same answer
export const REJECT_DEAD_ENDS = ['ZONE_REQUEST_ALREADY_REVIEWED', 'ZONE_REQUEST_NOT_FOUND'];
