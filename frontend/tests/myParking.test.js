import {
    SEARCH_MAX_LENGTH,
    countOf,
    keepShownState,
    reservationHours,
    reservationState,
    reservationsTodayText,
    searchResultText,
    takenPercent,
    typesOf,
    vehicleIdOf,
    zoneEditPath,
    zonePagePath,
} from '../src/utils/myParking';

// #487 (HU-34): the texts of "Mi parqueadero"
const NBSP = '\u00a0';

describe('The pages of a zone', () => {
    test('the zone and its edit form are inside "Mi parqueadero"', () => {
        expect(zonePagePath('zone-1')).toBe('/my-parking/zones/zone-1');
        expect(zoneEditPath('zone-1')).toBe('/my-parking/zones/zone-1/edit');
    });
});

describe('The hours of a reservation of today (AC-03)', () => {
    // 2026-12-14 in Colombia: 8:00 a. m. is 13:00 UTC
    test('the entry and the exit, in Colombia time', () => {
        const hours = reservationHours({ startTime: '2026-12-14T13:00:00.000Z', endTime: '2026-12-14T15:30:00.000Z', openEnded: false });
        expect(hours).toBe(`08:00${NBSP}a.${NBSP}m.${NBSP}– 10:30${NBSP}a.${NBSP}m.`);
    });

    test('an exit of tomorrow says its day', () => {
        const hours = reservationHours({ startTime: '2026-12-15T03:00:00.000Z', endTime: '2026-12-15T06:00:00.000Z', openEnded: false });
        expect(hours).toBe(`10:00${NBSP}p.${NBSP}m.${NBSP}– 15${NBSP}de${NBSP}dic, 01:00${NBSP}a.${NBSP}m.`);
    });

    test('an open stay says "Estadía abierta" instead of the exit', () => {
        const hours = reservationHours({ startTime: '2026-12-14T13:00:00.000Z', endTime: null, openEnded: true });
        expect(hours).toBe(`08:00${NBSP}a.${NBSP}m.${NBSP}– Estadía abierta`);
    });
});

describe('The vehicle of a reservation (AC-03)', () => {
    test('a vehicle with a plate shows its plate in the font of the plates', () => {
        expect(vehicleIdOf({ vehicleType: 'car', plate: 'GHT421', frameSerial: null })).toEqual({ label: null, id: 'GHT421', mono: true });
    });

    test('a bicycle shows "Bicicleta" and its serial', () => {
        expect(vehicleIdOf({ vehicleType: 'bicycle', plate: null, frameSerial: 'WTU123-X' })).toEqual({ label: 'Bicicleta', id: 'WTU123-X', mono: true });
    });

    test('a bicycle without a serial says "Sin serial", in normal text', () => {
        expect(vehicleIdOf({ vehicleType: 'bicycle', plate: null, frameSerial: null })).toEqual({ label: 'Bicicleta', id: 'Sin serial', mono: false });
    });
});

describe('The counts of the panel (AC-02)', () => {
    test('one and several', () => {
        expect(countOf(1, 'cupo', 'cupos')).toBe('1 cupo');
        expect(countOf(0, 'cupo', 'cupos')).toBe('0 cupos');
        expect(countOf(3, 'cupo', 'cupos')).toBe('3 cupos');
    });

    test('the bar of the spots fills with the part that is not free', () => {
        expect(takenPercent(3, 10)).toBe(70);
        expect(takenPercent(10, 10)).toBe(0);
        expect(takenPercent(0, 3)).toBe(100);
        expect(takenPercent(0, 0)).toBe(0);
    });

    test('the reservations of today, by state', () => {
        expect(reservationsTodayText({ inProgress: 2, upcoming: 1, finished: 1, total: 4 })).toBe('2 en curso · 1 por llegar · 1 terminada');
        expect(reservationsTodayText({ inProgress: 0, upcoming: 0, finished: 3, total: 3 })).toBe('0 en curso · 0 por llegar · 3 terminadas');
    });

    test('a reservation in its spot is "En curso", and one of later "Por llegar"', () => {
        expect(reservationState({ inProgress: true }).text).toBe('En curso');
        expect(reservationState({ inProgress: false }).text).toBe('Por llegar');
    });
});

describe('The vehicle types of a zone', () => {
    const types = [
        { vehicleType: 'truck', isAccepting: true },
        { vehicleType: 'bicycle', isAccepting: false },
        { vehicleType: 'car', isAccepting: true },
    ];

    test('go in the order of every screen, the ones turned off too', () => {
        expect(typesOf(types).map((t) => t.vehicleType)).toEqual(['car', 'bicycle', 'truck']);
    });

    test('can keep only the ones that take reservations, or only the ones turned off', () => {
        expect(typesOf(types, { accepting: true }).map((t) => t.vehicleType)).toEqual(['car', 'truck']);
        expect(typesOf(types, { accepting: false }).map((t) => t.vehicleType)).toEqual(['bicycle']);
    });

    test('a type without isAccepting takes reservations, and a list that is missing is empty', () => {
        expect(typesOf([{ vehicleType: 'car' }], { accepting: true })).toHaveLength(1);
        expect(typesOf(undefined)).toEqual([]);
    });
});

describe('The search (AC-04)', () => {
    test('takes up to 30 characters, like the API', () => {
        expect(SEARCH_MAX_LENGTH).toBe(30);
    });

    test('says how many it found, or that none', () => {
        expect(searchResultText('ght', 1)).toBe('1 reserva encontrada.');
        expect(searchResultText('ght', 2)).toBe('2 reservas encontradas.');
        expect(searchResultText('zzz', 0)).toBe('No hay reservas de hoy con esa placa o serial.');
    });

    test('says nothing without a search', () => {
        expect(searchResultText('  ', 0)).toBe('');
    });
});

// #549: an older reading of the list and the summary after turning the zone
// on or off
describe('The state shown of the zone after turning it on or off (#549)', () => {
    const shown = {
        zone: { id: 'zone-1', name: 'Centro', isActive: false },
        summary: { zone: { id: 'zone-1', isActive: false }, incomeToday: 1000 },
    };
    const older = {
        zone: { id: 'zone-1', name: 'Centro Norte', isActive: true },
        summary: { zone: { id: 'zone-1', isActive: true }, incomeToday: 2000 },
        zoneCount: 2,
    };

    test('a reading asked before the change keeps the state shown, in the zone and in the summary', () => {
        expect(keepShownState(true, older, shown)).toEqual({
            zone: { id: 'zone-1', name: 'Centro Norte', isActive: false },
            summary: { zone: { id: 'zone-1', isActive: false }, incomeToday: 2000 },
            zoneCount: 2,
        });
    });

    test('a reading asked after the change is used as it comes', () => {
        expect(keepShownState(false, older, shown)).toBe(older);
    });

    test('without data on screen the reading is used as it comes', () => {
        expect(keepShownState(true, older, null)).toBe(older);
    });
});
