import api from '../src/services/api';
import { approveZoneRequest, getZoneRequests, rejectZoneRequest } from '../src/services/adminService';
import { translateError } from '../src/utils/errorMessages';
import {
    DEFAULT_REQUEST_FILTER,
    EMPTY_TEXTS,
    REQUEST_FILTERS,
    REQUEST_PAGE_SIZE,
    colombiaDateTime,
    coordinatesText,
    filterLabel,
    googleMapsUrl,
    isReasonValid,
    pendingLine,
    reviewedLine,
    visibleLengthOf,
} from '../src/utils/zoneRequestReview';

// #485 (HU-33): the calls, the texts and the rules of "Solicitudes"
jest.mock('../src/services/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));

// Every space as a plain one, so a non-breaking space reads as a space
const read = (text) => text.replace(/\s/g, ' ');

// A date without its own time zone reads as on a computer in UTC, like the CI:
// 9:30 p. m. of December 12 in Colombia is already the 13th there
function inUtc(run) {
    const toLocaleDateString = Date.prototype.toLocaleDateString;
    const toLocaleTimeString = Date.prototype.toLocaleTimeString;
    const date = jest.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (locale, options = {}) {
        return toLocaleDateString.call(this, locale, { ...options, timeZone: options.timeZone ?? 'UTC' });
    });
    const time = jest.spyOn(Date.prototype, 'toLocaleTimeString').mockImplementation(function (locale, options = {}) {
        return toLocaleTimeString.call(this, locale, { ...options, timeZone: options.timeZone ?? 'UTC' });
    });
    try {
        return run();
    } finally {
        date.mockRestore();
        time.mockRestore();
    }
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('The calls of "Solicitudes" (#485)', () => {
    test('the list asks GET /admin/zone-requests with its filter and its page', async () => {
        api.get.mockResolvedValue({ data: { requests: [] } });
        await getZoneRequests({ status: 'Pending', page: 2, limit: 20 });
        expect(api.get).toHaveBeenCalledWith('/admin/zone-requests', { params: { status: 'Pending', page: 2, limit: 20 } });
    });

    test('approving posts to /approve, and rejecting posts the reason to /reject', async () => {
        api.post.mockResolvedValue({ data: {} });
        await approveZoneRequest(7);
        await rejectZoneRequest(8, 'La dirección no coincide con el mapa.');
        expect(api.post).toHaveBeenNthCalledWith(1, '/admin/zone-requests/7/approve');
        expect(api.post).toHaveBeenNthCalledWith(2, '/admin/zone-requests/8/reject', { reason: 'La dirección no coincide con el mapa.' });
    });
});

describe('The errors of approving and rejecting (#485)', () => {
    test.each([
        ['ZONE_REQUEST_ALREADY_REVIEWED', 'Otro administrador ya respondió esta solicitud.'],
        ['ZONE_REQUEST_NOT_FOUND', 'Esta solicitud ya no existe.'],
        ['ZONE_REQUEST_ACCOUNT_DEACTIVATED', 'La cuenta que envió esta solicitud está desactivada. Actívala en "Gestión de usuarios" para aprobarla, o recházala.'],
        ['ZONE_REQUEST_ACCOUNT_IS_ADMIN', 'La cuenta que envió esta solicitud ahora es administrador de PARKEA y no puede administrar una zona. Solo se puede rechazar.'],
    ])('%s has its own text', (code, text) => {
        expect(translateError(code)).toBe(text);
    });
});

describe('The filter and the count (#485)', () => {
    test('it starts in "Pendientes", and "Todas" sends no status', () => {
        expect(DEFAULT_REQUEST_FILTER).toBe('Pending');
        expect(REQUEST_FILTERS.map((f) => [f.status, f.label])).toEqual([
            ['Pending', 'Pendientes'], ['Approved', 'Aprobadas'], ['Rejected', 'Rechazadas'], ['', 'Todas'],
        ]);
        expect(REQUEST_PAGE_SIZE).toBe(20);
    });

    test('only "Pendientes" carries the count', () => {
        expect(REQUEST_FILTERS.map((f) => filterLabel(f, 3))).toEqual(['Pendientes (3)', 'Aprobadas', 'Rechazadas', 'Todas']);
        expect(filterLabel(REQUEST_FILTERS[0], 0)).toBe('Pendientes (0)');
        // #526: while the count is not known, no number
        expect(filterLabel(REQUEST_FILTERS[0], null)).toBe('Pendientes');
    });

    test.each([
        [3, '3 pendientes', 'por responder.'],
        [1, '1 pendiente', 'por responder.'],
        [0, null, 'No hay pendientes por responder.'],
        [null, null, null],
    ])('the line under the title with %i', (n, count, rest) => {
        expect(pendingLine(n)).toEqual({ count, rest });
    });

    test('each filter has its own empty list', () => {
        expect(EMPTY_TEXTS.Pending).toEqual({ title: 'No hay solicitudes pendientes.', hint: 'Cuando alguien pida registrar su parqueadero, aparecerá aquí.' });
        expect(EMPTY_TEXTS.Approved.title).toBe('Todavía no hay solicitudes aprobadas.');
        expect(EMPTY_TEXTS.Rejected.title).toBe('Todavía no hay solicitudes rechazadas.');
        expect(EMPTY_TEXTS[''].title).toBe('Todavía no hay solicitudes.');
    });
});

describe('The dates of a request are the ones of Colombia (#485)', () => {
    const LATE = '2026-12-13T02:30:00.000Z';

    test('when it was sent, also on a computer in UTC', () => {
        expect(read(inUtc(() => colombiaDateTime(LATE)))).toBe('12 de dic de 2026, 09:30 p. m.');
    });

    test('the time never splits across two lines', () => {
        expect(colombiaDateTime(LATE)).toMatch(/, 09:30\u00a0p\.\u00a0m\.$/);
    });

    test.each([
        ['Approved', 'Aprobada el 12 de dic de 2026'],
        ['Rejected', 'Rechazada el 12 de dic de 2026'],
    ])('when a %s one was reviewed, also on a computer in UTC', (status, line) => {
        expect(read(inUtc(() => reviewedLine({ status, reviewedAt: LATE })))).toBe(line);
    });

    test('a Pending one has no review line', () => {
        expect(reviewedLine({ status: 'Pending', reviewedAt: null })).toBeNull();
    });
});

describe('Where the parking lot is (#485)', () => {
    const AT = { latitude: '4.8391000', longitude: '-75.6721000' };

    test('the coordinates without the zeros MySQL adds', () => {
        expect(coordinatesText(AT)).toBe('4.8391, -75.6721');
    });

    test('"Ver en Google Maps" is built from the coordinates', () => {
        expect(googleMapsUrl(AT)).toBe('https://www.google.com/maps?q=4.8391,-75.6721');
    });
});

describe('A reason of characters that show nothing (#526)', () => {
    test.each([
        ['zero width spaces', '\u200B'],
        ['blanks of braille', '\u2800'],
        ['joiners', '\u200D'],
        ['control characters', '\u0007'],
    ])('20 %s are not 20 characters', (_what, invisible) => {
        expect(visibleLengthOf(invisible.repeat(20))).toBe(0);
        expect(isReasonValid(invisible.repeat(20))).toBe(false);
        expect(isReasonValid(`${invisible.repeat(10)}${'a'.repeat(19)}`)).toBe(false);
    });

    test('visible letters around them still count, and the maximum is the text the API gets', () => {
        expect(isReasonValid(`${'a'.repeat(20)}\u200B`)).toBe(true);
        expect(isReasonValid(`${'a'.repeat(499)}${'\u200B'.repeat(2)}`)).toBe(false);
        expect(isReasonValid('Falta el NIT 🚗 y la foto')).toBe(true);
    });
});
