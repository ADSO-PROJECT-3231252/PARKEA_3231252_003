import { COLOMBIA_TIME_ZONE, formatStayHours, formatTime, keepTogether } from './format';
import { VEHICLE_TYPES } from './vehicleTypes';
import { isBicycle, plateText } from './vehicleIdentity';
import { MY_PARKING_PATH } from './sessionKind';

// HU-34 (#487): the texts of "Mi parqueadero", the panel of a zone
// administrator. The API is described in API_REFERENCE.md ("Zone
// administrator panel").

// The page of one zone in "Mi parqueadero", and the page to edit it
export const zonePagePath = (id) => `${MY_PARKING_PATH}/zones/${id}`;
export const zoneEditPath = (id) => `${zonePagePath(id)}/edit`;

// AC-04: the longest search the API takes, the longest serial of a frame
// (vehicles.frame_serial). A longer one answers 400.
export const SEARCH_MAX_LENGTH = 30;

// HU-31 AC-14: the colors of the state of the free spots (getZoneAvailability),
// always next to the state in words, never alone
export const AVAILABILITY_TEXT = { full: 'text-danger', almost: 'text-warning', available: 'text-parkea-600' };
export const AVAILABILITY_BAR = { full: 'bg-danger', almost: 'bg-warning', available: 'bg-parkea-600' };

// How full the bar of the spots is: the part of them not free, from 0 to 100
export const takenPercent = (free, total) => (total > 0 ? Math.round(((total - free) / total) * 100) : 0);

// "3 cupos", "1 cupo"
export const countOf = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;

// AC-03: the phone in groups, "300 123 4567". The screens keep it on one
// line (whitespace-nowrap); with a bigger text it may use two, between its
// groups (#431). A phone that is not of 10 digits (saved before #312) shows
// as it is.
export function phoneText(phone) {
    const value = String(phone ?? '');
    if (!/^\d{10}$/.test(value)) return value;
    return `${value.slice(0, 3)} ${value.slice(3, 6)} ${value.slice(6)}`;
}

// AC-03: the link to call a phone. A Colombian mobile goes with +57, so it
// can be called from a phone of any country.
export function phoneHref(phone) {
    const digits = String(phone ?? '').replace(/[^\d+]/g, '');
    return /^3\d{9}$/.test(digits) ? `tel:+57${digits}` : `tel:${digits}`;
}

// AC-03: the entry and the exit of a reservation of today, in Colombia time
// like every stay (#357): "08:00 a. m. – 10:00 a. m.", with the day of the
// exit when it is tomorrow. An open stay (HU-27) has no exit: "08:00 a. m. –
// Estadía abierta".
export function reservationHours({ startTime, endTime, openEnded }) {
    if (openEnded || !endTime) {
        return `${keepTogether(formatTime(startTime, COLOMBIA_TIME_ZONE))}\u00a0– Estadía abierta`;
    }
    return formatStayHours(startTime, endTime);
}

// AC-03: what tells the vehicle apart where it arrives. The plate or, for a
// bicycle (it has none, #428), "Bicicleta" and the serial of its frame, or
// "Sin serial". `mono` says whether `id` is written in the font of the plates.
export function vehicleIdOf(vehicle) {
    if (isBicycle(vehicle)) {
        return { label: 'Bicicleta', id: vehicle.frameSerial || 'Sin serial', mono: Boolean(vehicle.frameSerial) };
    }
    return { label: null, id: plateText(vehicle), mono: Boolean(vehicle?.plate) };
}

// AC-03: a reservation of the list is in its spot now or arrives later today
export const reservationState = (reservation) =>
    (reservation.inProgress ? { key: 'inProgress', text: 'En curso' } : { key: 'upcoming', text: 'Por llegar' });

// AC-02: "2 en curso · 1 por llegar · 3 terminadas"
export function reservationsTodayText({ inProgress = 0, upcoming = 0, finished = 0 } = {}) {
    return [
        `${inProgress} en curso`,
        `${upcoming} por llegar`,
        countOf(finished, 'terminada', 'terminadas'),
    ].join(' · ');
}

// The vehicle types of a zone as GET /zones/all and the summary send them to
// an administrator, in the order of every screen. The ones turned off (HU-31
// AC-05) come too, with isAccepting false: `accepting` says which to keep.
export function typesOf(vehicleTypes, { accepting } = {}) {
    const list = Array.isArray(vehicleTypes) ? vehicleTypes : [];
    return VEHICLE_TYPES
        .map((type) => list.find((item) => item.vehicleType === type))
        .filter((item) => item && (accepting === undefined || (item.isAccepting !== false) === accepting));
}

// AC-04: what a screen reader hears after a search. Nothing without one.
export function searchResultText(search, count) {
    if (!search.trim()) return '';
    if (count === 0) return 'No hay reservas de hoy con esa placa o serial.';
    return `${countOf(count, 'reserva encontrada', 'reservas encontradas')}.`;
}
