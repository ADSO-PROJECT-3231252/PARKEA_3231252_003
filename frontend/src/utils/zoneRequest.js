import { CircleCheck, CircleX, Hourglass } from 'lucide-react';
import { EMPTY_ZONE_FORM, buildZonePayload, mapZoneApiError, validateZoneForm, zoneToForm } from './zoneForm';
import { normalizeNit } from './nitRules';
import { REQUIRED_MESSAGE } from './validators';

// HU-33: the rules of "Registrar mi parqueadero". A request is a zone (the
// rules of zoneForm.js) with the phone of the parking lot, the NIT or RUT and
// a description, like crearSolicitud in the backend (zoneRequest.controller.js).

export const DESCRIPTION_MAX = 500;

// The fields after the ones of a zone, in the order they are on screen
export const REQUEST_FIELDS = ['nit', 'description'];

// AC-04: each status with its text, its icon and its colors. The status is
// always told by the icon and the text; the color only reinforces it.
export const REQUEST_STATUS = {
    Pending: {
        label: 'Pendiente',
        Icon: Hourglass,
        badge: 'border-warning/30 bg-warning-soft text-warning',
    },
    Approved: {
        label: 'Aprobada',
        Icon: CircleCheck,
        badge: 'border-parkea-200 bg-parkea-50 text-parkea-700',
    },
    Rejected: {
        label: 'Rechazada',
        Icon: CircleX,
        badge: 'border-danger/30 bg-danger-soft text-danger',
    },
};

export const statusOf = (request) => REQUEST_STATUS[request?.status] ?? REQUEST_STATUS.Pending;

export const REQUEST_MESSAGES = {
    nit: 'Revisa el NIT o RUT: escríbelo con su dígito de verificación, por ejemplo 900.123.456-8.',
    descriptionLong: `La descripción puede tener máximo ${DESCRIPTION_MAX} caracteres.`,
    descriptionWords: 'La descripción tiene palabras no permitidas.',
};

// The characters of a text as the API counts them: an emoji is one
export const lengthOf = (text) => [...text.trim()].length;

// A new form: the phone starts with the one of the account (AC-02), which
// the owner keeps, changes or deletes. Sending again after a rejection
// starts from the data of that request, so only what was wrong is fixed.
export function newRequestForm({ accountPhone = '', from = null } = {}) {
    if (!from) {
        return { ...EMPTY_ZONE_FORM, contactPhone: accountPhone ?? '', nit: '', description: '' };
    }
    return {
        ...zoneToForm(from),
        contactPhone: from.contactPhone ?? '',
        nit: from.nit ?? '',
        description: from.description ?? '',
    };
}

// The errors of the whole form: the ones of a zone (with the phone), then the
// NIT (AC-02: optional, with its check digit) and the description (required)
export function validateRequestForm(form) {
    const errors = validateZoneForm(form);
    if (form.nit.trim() !== '' && !normalizeNit(form.nit)) errors.nit = REQUEST_MESSAGES.nit;
    if (form.description.trim() === '') errors.description = REQUIRED_MESSAGE;
    else if (lengthOf(form.description) > DESCRIPTION_MAX) errors.description = REQUEST_MESSAGES.descriptionLong;
    return errors;
}

// Body of POST /api/zone-requests: the zone with its phone, the NIT (or null)
// and the description without the spaces around it
export function buildRequestPayload(form) {
    return {
        ...buildZonePayload(form),
        nit: form.nit.trim() === '' ? null : form.nit.trim(),
        description: form.description.trim(),
    };
}

// The fields of a request in a VALIDATION_ERROR. The API sends the words
// that are not allowed with the path of the field and no code of its own.
function requestFields(data) {
    const fields = {};
    if (data.code !== 'VALIDATION_ERROR' || !Array.isArray(data.errors)) return fields;
    for (const { path, msg } of data.errors) {
        if (path === 'nit') fields.nit = REQUEST_MESSAGES.nit;
        if (path === 'description') {
            if (typeof msg === 'string' && msg.includes('not allowed')) fields.description = REQUEST_MESSAGES.descriptionWords;
            else if (typeof msg === 'string' && msg.includes('required')) fields.description = REQUIRED_MESSAGE;
            else fields.description = REQUEST_MESSAGES.descriptionLong;
        }
    }
    return fields;
}

// AC-03: each error of the API under its field, like mapZoneApiError, or one
// message on top (a Pending request, too many tries, no answer)
export function mapRequestApiError(err, form) {
    const zone = mapZoneApiError(err, form);
    const fields = { ...(zone.fields ?? {}), ...requestFields(err.response?.data ?? {}) };
    if (Object.keys(fields).length > 0) return { fields };
    return { general: zone.general };
}

// AC-03 and AC-04: the form opens only when no request is Pending
export const hasPending = (requests) => requests.some((request) => request.status === 'Pending');
