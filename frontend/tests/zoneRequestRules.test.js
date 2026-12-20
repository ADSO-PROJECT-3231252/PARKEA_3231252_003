import { checkDigit, normalizeNit } from '../src/utils/nitRules';
import {
    EMPTY_ZONE_FORM,
    ZONE_FIELDS,
    buildZonePayload,
    contactPhoneError,
    mapZoneApiError,
    validateZoneForm,
} from '../src/utils/zoneForm';
import {
    DESCRIPTION_MAX,
    REQUEST_MESSAGES,
    REQUEST_STATUS,
    buildRequestPayload,
    hasPending,
    lengthOf,
    mapRequestApiError,
    newRequestForm,
    statusOf,
    validateRequestForm,
} from '../src/utils/zoneRequest';
import { translateError } from '../src/utils/errorMessages';
import { PHONE_RULE_MESSAGE } from '../src/utils/personRules';
import { REQUIRED_MESSAGE } from '../src/utils/validators';

// HU-33: the rules of "Registrar mi parqueadero" and of the phone of a parking
// lot. The screen is tested in parkingRequest.test.js.

// A request that the API would take: cars and motorcycles, open 24 hours
function validForm(changes = {}) {
    const form = newRequestForm({ accountPhone: '3001112233' });
    return {
        ...form,
        name: 'Parqueadero La 30',
        address: 'Calle 30 # 8-12',
        latitude: '4.8133',
        longitude: '-75.6961',
        open24h: true,
        vehicleTypes: {
            ...form.vehicleTypes,
            car: { checked: true, totalSlots: '20', hourlyRate: '3000' },
            truck: { checked: true, totalSlots: '4', hourlyRate: '6000' },
        },
        description: 'Cubierto, con vigilancia.',
        ...changes,
    };
}

const apiError = (data) => ({ response: { status: data.status ?? 400, data } });

describe('The check digit of a NIT, like the backend (AC-02)', () => {
    test.each([
        ['899999068', 1],
        ['860002964', 4],
        ['900123456', 8],
        ['800197268', 4],
        ['12345', 8],
    ])('%s has the check digit %i', (number, digit) => {
        expect(checkDigit(number)).toBe(digit);
    });

    test.each([
        ['899999068-1', '899999068-1'],
        ['899.999.068-1', '899999068-1'],
        ['8999990681', '899999068-1'],
        [' 860 002 964 4 ', '860002964-4'],
        ['12345-8', '12345-8'],
        ['123456789012345-2', '123456789012345-2'],
    ])('%p is kept as %p', (value, kept) => {
        expect(normalizeNit(value)).toBe(kept);
    });

    test.each([
        '899999068-2', '899999068', '1234-1', '1234567890123456-1', '899999068--1', '89999906a-1', 'ABC', '', null, 899999068,
    ])('%p is not a valid NIT', (value) => {
        expect(normalizeNit(value)).toBeNull();
    });
});

describe('The phone of a parking lot in the zone form (AC-02, AC-09)', () => {
    test('it is optional, and when written it is a mobile of 10 digits starting with 3', () => {
        expect(contactPhoneError('')).toBe('');
        expect(contactPhoneError('   ')).toBe('');
        expect(contactPhoneError('300 123 4567')).toBe('');
        expect(contactPhoneError('(300) 123-4567')).toBe('');
        expect(contactPhoneError('6012345678')).toBe(PHONE_RULE_MESSAGE);
        expect(contactPhoneError('3101234')).toBe(PHONE_RULE_MESSAGE);
        expect(contactPhoneError('30012345678')).toBe(PHONE_RULE_MESSAGE);
    });

    test('a form without the phone neither checks it nor sends it', () => {
        // Arrange: the zone of validForm, without the fields of a request
        const { contactPhone, nit, description, ...zone } = validForm({ contactPhone: '123' });
        expect([contactPhone, nit, description]).toEqual(['123', '', 'Cubierto, con vigilancia.']);

        // Act
        const errors = validateZoneForm(zone);
        const payload = buildZonePayload(zone);

        // Assert: a body without it keeps the saved phone. Each screen adds
        // its phone to EMPTY_ZONE_FORM (#531)
        expect(errors).toEqual({});
        expect(payload).not.toHaveProperty('contactPhone');
        expect(EMPTY_ZONE_FORM).not.toHaveProperty('contactPhone');
    });

    test('a form with the phone checks it and sends its 10 digits, or null when it was deleted', () => {
        expect(validateZoneForm(validForm({ contactPhone: '601 234' }))).toEqual({ contactPhone: PHONE_RULE_MESSAGE });
        expect(buildZonePayload(validForm({ contactPhone: ' 300 123-4567 ' })).contactPhone).toBe('3001234567');
        expect(buildZonePayload(validForm({ contactPhone: '' })).contactPhone).toBeNull();
    });

    test('its error gets the focus after the address and before the vehicle types', () => {
        expect(ZONE_FIELDS.slice(0, 4)).toEqual(['name', 'address', 'contactPhone', 'vehicleTypes']);
    });

    test('the phone the API refuses goes under its field', () => {
        const err = apiError({ code: 'VALIDATION_ERROR', errors: [{ path: 'contactPhone', msg: 'contactPhone must be a Colombian mobile number: 10 digits starting with 3' }] });
        expect(mapZoneApiError(err, validForm())).toEqual({ fields: { contactPhone: PHONE_RULE_MESSAGE } });
    });

    test('a name with a word that is not allowed is told apart from a long name (#281)', () => {
        const words = apiError({ code: 'VALIDATION_ERROR', errors: [{ path: 'name', msg: 'name contains a word that is not allowed' }] });
        const long = apiError({ code: 'VALIDATION_ERROR', errors: [{ path: 'name', msg: 'name must be at most 100 characters' }] });

        expect(mapZoneApiError(words, validForm())).toEqual({ fields: { name: translateError('NAME_NOT_ALLOWED') } });
        expect(mapZoneApiError(long, validForm())).toEqual({ fields: { name: 'El nombre puede tener máximo 100 caracteres.' } });
    });
});

describe('A new request (AC-02, AC-04)', () => {
    test('the first one starts empty, with the phone of the account', () => {
        // Act
        const form = newRequestForm({ accountPhone: '3001112233' });

        // Assert
        expect(form).toEqual({ ...EMPTY_ZONE_FORM, contactPhone: '3001112233', nit: '', description: '' });
    });

    test('without the phone of the account the field starts empty', () => {
        expect(newRequestForm({ accountPhone: null }).contactPhone).toBe('');
        expect(newRequestForm().contactPhone).toBe('');
    });

    test('after a rejection it starts with that request, to fix only what was wrong', () => {
        // Arrange: as GET /zone-requests/mine sends it
        const rejected = {
            id: 'r-1',
            name: 'Parqueadero La 30',
            address: 'Calle 30 # 8-12',
            latitude: '4.8133000',
            longitude: '-75.6961000',
            open24h: false,
            contactPhone: null,
            nit: '900123456-8',
            description: 'Cubierto.',
            status: 'Rejected',
            rejectionReason: 'La dirección no coincide con el mapa.',
            vehicleTypes: [
                { vehicleType: 'car', totalSlots: 20, hourlyRate: 3000 },
                { vehicleType: 'bicycle', totalSlots: 5, hourlyRate: 500 },
            ],
            schedule: [{ day: 2, opensAt: '07:00', closesAt: '19:00' }],
        };

        // Act
        const form = newRequestForm({ accountPhone: '3001112233', from: rejected });

        // Assert: its own phone (none), not the one of the account
        expect(form.name).toBe('Parqueadero La 30');
        expect([form.latitude, form.longitude]).toEqual(['4.8133', '-75.6961']);
        expect([form.contactPhone, form.nit, form.description]).toEqual(['', '900123456-8', 'Cubierto.']);
        expect(form.vehicleTypes.bicycle).toEqual({ checked: true, totalSlots: '5', hourlyRate: '500' });
        expect(form.vehicleTypes.motorcycle.checked).toBe(false);
        expect(form.open24h).toBe(false);
        expect(form.schedule.filter((row) => row.open)).toEqual([{ day: 2, open: true, opensAt: '07:00', closesAt: '19:00' }]);
    });
});

describe('The rules of a request (AC-01 to AC-03)', () => {
    test('a valid request has no errors', () => {
        expect(validateRequestForm(validForm())).toEqual({});
        expect(validateRequestForm(validForm({ nit: '900.123.456-8', contactPhone: '' }))).toEqual({});
    });

    test('the NIT is optional, and a written one needs its check digit', () => {
        expect(validateRequestForm(validForm({ nit: '   ' }))).toEqual({});
        expect(validateRequestForm(validForm({ nit: '900123456-7' }))).toEqual({ nit: REQUEST_MESSAGES.nit });
        expect(validateRequestForm(validForm({ nit: 'ABC' }))).toEqual({ nit: REQUEST_MESSAGES.nit });
    });

    test('the description is required, with at most 500 characters without the spaces around', () => {
        const full = 'a'.repeat(DESCRIPTION_MAX);
        expect(validateRequestForm(validForm({ description: '   ' }))).toEqual({ description: REQUIRED_MESSAGE });
        expect(validateRequestForm(validForm({ description: `  ${full}  ` }))).toEqual({});
        expect(validateRequestForm(validForm({ description: `${full}b` }))).toEqual({ description: REQUEST_MESSAGES.descriptionLong });
    });

    test('an emoji counts as one character, like the API counts it', () => {
        expect(lengthOf('  🚗 ok  ')).toBe(4);
        expect(validateRequestForm(validForm({ description: '🚗'.repeat(DESCRIPTION_MAX) }))).toEqual({});
        expect(validateRequestForm(validForm({ description: '🚗'.repeat(DESCRIPTION_MAX + 1) }))).toEqual({ description: REQUEST_MESSAGES.descriptionLong });
    });

    test('the rules of a zone and of the phone still apply', () => {
        const errors = validateRequestForm(validForm({ name: ' ', contactPhone: '123', nit: '1', description: '' }));
        expect(Object.keys(errors)).toEqual(['name', 'contactPhone', 'nit', 'description']);
    });

    test('the body is the zone with its phone, the NIT or null, and the description without the spaces around', () => {
        // Act
        const body = buildRequestPayload(validForm({ contactPhone: '300 123 4567', nit: ' 900.123.456-8 ', description: '  Cubierto.  ' }));
        const withoutNit = buildRequestPayload(validForm({ contactPhone: '', nit: '  ' }));

        // Assert
        expect(body).toEqual({
            name: 'Parqueadero La 30',
            address: 'Calle 30 # 8-12',
            vehicleTypes: [
                { vehicleType: 'car', totalSlots: 20, hourlyRate: 3000 },
                { vehicleType: 'truck', totalSlots: 4, hourlyRate: 6000 },
            ],
            latitude: 4.8133,
            longitude: -75.6961,
            open24h: true,
            contactPhone: '3001234567',
            nit: '900.123.456-8',
            description: 'Cubierto.',
        });
        expect([withoutNit.contactPhone, withoutNit.nit]).toEqual([null, null]);
    });
});

describe('The errors of the API under their fields (AC-03)', () => {
    test('the fields of a request come together, each under its field', () => {
        // Arrange: what crearSolicitud sends when four fields are wrong
        const err = apiError({
            code: 'VALIDATION_ERROR',
            errors: [
                { path: 'contactPhone', msg: 'contactPhone must be a Colombian mobile number: 10 digits starting with 3' },
                { path: 'nit', msg: 'nit must be a NIT or RUT with its check digit, like 900123456-8' },
                { path: 'description', msg: 'description contains a word that is not allowed' },
                { path: 'name', msg: 'name contains a word that is not allowed' },
            ],
        });

        // Act
        const result = mapRequestApiError(err, validForm());

        // Assert
        expect(result).toEqual({
            fields: {
                contactPhone: PHONE_RULE_MESSAGE,
                nit: REQUEST_MESSAGES.nit,
                description: REQUEST_MESSAGES.descriptionWords,
                name: translateError('NAME_NOT_ALLOWED'),
            },
        });
    });

    test.each([
        ['description is required', REQUIRED_MESSAGE],
        ['description must be at most 500 characters', REQUEST_MESSAGES.descriptionLong],
        ['description contains a word that is not allowed', REQUEST_MESSAGES.descriptionWords],
    ])('the description "%s" says %p', (msg, message) => {
        const err = apiError({ code: 'VALIDATION_ERROR', errors: [{ path: 'description', msg }] });
        expect(mapRequestApiError(err, validForm())).toEqual({ fields: { description: message } });
    });

    test('a taken name goes under the name, and the errors of a zone under theirs', () => {
        const taken = apiError({ status: 409, code: 'ZONE_NAME_TAKEN', message: 'A zone with this name already exists' });
        const outside = apiError({ code: 'COORDINATES_OUTSIDE_COLOMBIA', message: '...' });

        expect(mapRequestApiError(taken, validForm())).toEqual({ fields: { name: translateError('ZONE_NAME_TAKEN') } });
        expect(mapRequestApiError(outside, validForm())).toEqual({
            fields: { latitude: translateError('COORDINATES_OUTSIDE_COLOMBIA'), longitude: translateError('COORDINATES_OUTSIDE_COLOMBIA') },
        });
    });

    test.each([
        ['ZONE_REQUEST_PENDING', 409],
        ['TOO_MANY_REQUESTS', 429],
        ['MISSING_REQUIRED_FIELDS', 400],
    ])('%s has no field: one message on top', (code, status) => {
        expect(mapRequestApiError(apiError({ status, code }), validForm())).toEqual({ general: translateError(code) });
    });

    test('without an answer of the API it says that the server did not answer', () => {
        expect(mapRequestApiError({ message: 'Network Error' }, validForm())).toEqual({ general: translateError(undefined) });
    });
});

describe('The status of a request (AC-04)', () => {
    test('each status has its text, its icon and its colors', () => {
        expect(Object.keys(REQUEST_STATUS)).toEqual(['Pending', 'Approved', 'Rejected']);
        expect(Object.values(REQUEST_STATUS).map((s) => s.label)).toEqual(['Pendiente', 'Aprobada', 'Rechazada']);
        expect(REQUEST_STATUS.Pending.badge).toContain('bg-warning-soft');
        expect(REQUEST_STATUS.Approved.badge).toContain('bg-parkea-50');
        expect(REQUEST_STATUS.Rejected.badge).toContain('bg-danger-soft');
        expect(new Set(Object.values(REQUEST_STATUS).map((s) => s.Icon)).size).toBe(3);
    });

    test('an unknown status reads as Pending', () => {
        expect(statusOf({ status: 'Other' })).toBe(REQUEST_STATUS.Pending);
        expect(statusOf({ status: 'Rejected' })).toBe(REQUEST_STATUS.Rejected);
    });

    test('the form opens only when no request is Pending', () => {
        expect(hasPending([])).toBe(false);
        expect(hasPending([{ status: 'Rejected' }, { status: 'Approved' }])).toBe(false);
        expect(hasPending([{ status: 'Approved' }, { status: 'Pending' }])).toBe(true);
    });
});
