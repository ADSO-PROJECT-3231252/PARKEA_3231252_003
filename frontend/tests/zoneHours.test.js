import {
    closingOf,
    colombiaDay,
    colombiaTime,
    dayHoursLine,
    entryProblem,
    exitProblem,
    formatHour,
    groupedWeekHours,
    highlightedDay,
    hoursErrorMessage,
    hoursSentence,
    todayHoursLabel,
    weekHours,
} from '../src/utils/zoneHours';

// HU-29: the hours are in Colombia time (UTC-5). 2026-11-16 is a Monday.
const colombia = (date, time) => new Date(`${date}T${time}:00-05:00`);
const MONDAY = '2026-11-16';
const TUESDAY = '2026-11-17';
const WEDNESDAY = '2026-11-18';
// The spaces inside "6:00 a. m." are non-breaking, so the time never splits
const nb = (text) => text.replace(/ (?=a\.|p\.|m\.)/g, ' ');

// Open Monday and Tuesday from 6:00 a. m. to 8:00 p. m., and Friday from
// 7:00 a. m. to 1:00 p. m.; closed the other days
const custom = {
    open24h: false,
    schedule: [
        { day: 1, opensAt: '06:00', closesAt: '20:00' },
        { day: 2, opensAt: '06:00', closesAt: '20:00' },
        { day: 5, opensAt: '07:00', closesAt: '13:00' },
    ],
};
const open24h = { open24h: true, schedule: [] };

describe('formatHour', () => {
    test.each([
        ['06:00', '6:00 a. m.'],
        ['20:00', '8:00 p. m.'],
        ['12:00', '12:00 p. m.'],
        ['00:00', '12:00 a. m.'],
        ['23:59', '11:59 p. m.'],
        ['07:30', '7:30 a. m.'],
    ])('%s is %s', (time, text) => {
        expect(formatHour(time)).toBe(nb(text));
    });
});

describe('colombiaDay and colombiaTime', () => {
    test('8:00 p. m. on Monday in Colombia is still Monday, although it is Tuesday in UTC', () => {
        // Arrange
        const date = colombia(MONDAY, '20:00');
        // Act + Assert
        expect(date.toISOString()).toBe('2026-11-17T01:00:00.000Z');
        expect(colombiaDay(date).day).toBe(1);
        expect(colombiaTime(date)).toBe('20:00');
    });

    test('Sunday is 7', () => {
        expect(colombiaDay(colombia('2026-11-22', '10:00')).day).toBe(7);
    });
});

describe('todayHoursLabel (AC-06)', () => {
    test('a zone open 24 hours', () => {
        expect(todayHoursLabel(open24h, colombia(MONDAY, '10:00'))).toBe('Abierta 24 horas');
    });

    test('the hours of today', () => {
        expect(todayHoursLabel(custom, colombia(MONDAY, '22:00'))).toBe(nb('Hoy: 6:00 a. m. – 8:00 p. m.'));
    });

    test('closed today, opening tomorrow', () => {
        expect(todayHoursLabel(custom, colombia('2026-11-15', '10:00'))).toBe(nb('Cerrada hoy · Abre mañana a las 6:00 a. m.'));
    });

    test('closed today, opening another day of the week', () => {
        expect(todayHoursLabel(custom, colombia(WEDNESDAY, '10:00'))).toBe(nb('Cerrada hoy · Abre el viernes a las 7:00 a. m.'));
    });
});

describe('weekHours (AC-06)', () => {
    test('one line per day, Monday to Sunday', () => {
        // Act
        const week = weekHours(custom);
        // Assert
        expect(week.map((d) => d.name)).toEqual(['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']);
        expect(week[0].text).toBe(nb('6:00 a. m. – 8:00 p. m.'));
        expect(week[2].text).toBe('Cerrada');
    });
});

describe('groupedWeekHours (AC-06, #430)', () => {
    // Closed on Monday, open from Tuesday to Sunday from 7:00 a. m. to 11:00 p. m.
    const tuesdayToSunday = {
        open24h: false,
        schedule: [2, 3, 4, 5, 6, 7].map((day) => ({ day, opensAt: '07:00', closesAt: '23:00' })),
    };
    const rows = (week) => week.map((group) => `${group.days} · ${group.text}`);

    test('groups consecutive days with the same hours, Monday to Sunday', () => {
        // Act
        const week = groupedWeekHours(tuesdayToSunday);

        // Assert
        expect(rows(week)).toEqual(['Lunes · Cerrada', nb('Martes a domingo · 7:00 a. m. – 11:00 p. m.')]);
        expect(week.map((group) => group.open)).toEqual([false, true]);
        expect(week.some((group) => group.highlighted)).toBe(false);
    });

    test('two days together say "y", more say "a"; closed days are grouped too', () => {
        // Act
        const week = groupedWeekHours(custom);

        // Assert
        expect(rows(week)).toEqual([
            nb('Lunes y martes · 6:00 a. m. – 8:00 p. m.'),
            'Miércoles y jueves · Cerrada',
            nb('Viernes · 7:00 a. m. – 1:00 p. m.'),
            'Sábado y domingo · Cerrada',
        ]);
    });

    test('days with the same hours that are not next to each other are not grouped', () => {
        // Arrange: Monday and Wednesday open, Tuesday closed
        const zone = {
            open24h: false,
            schedule: [1, 3].map((day) => ({ day, opensAt: '08:00', closesAt: '18:00' })),
        };

        // Act + Assert
        expect(rows(groupedWeekHours(zone)).slice(0, 3)).toEqual([
            nb('Lunes · 8:00 a. m. – 6:00 p. m.'),
            'Martes · Cerrada',
            nb('Miércoles · 8:00 a. m. – 6:00 p. m.'),
        ]);
    });

    test('the highlighted day goes on its own, splitting its group', () => {
        // Act: Thursday is highlighted
        const week = groupedWeekHours(tuesdayToSunday, 4);

        // Assert
        expect(rows(week)).toEqual([
            'Lunes · Cerrada',
            nb('Martes y miércoles · 7:00 a. m. – 11:00 p. m.'),
            nb('Jueves · 7:00 a. m. – 11:00 p. m.'),
            nb('Viernes a domingo · 7:00 a. m. – 11:00 p. m.'),
        ]);
        expect(week.map((group) => group.highlighted)).toEqual([false, false, true, false]);
    });

    test.each([
        [1, ['Lunes', 'Martes a domingo']],
        [2, ['Lunes', 'Martes', 'Miércoles a domingo']],
        [7, ['Lunes', 'Martes a sábado', 'Domingo']],
    ])('highlighting day %i at either end of a group', (day, days) => {
        expect(groupedWeekHours(tuesdayToSunday, day).map((group) => group.days)).toEqual(days);
    });

    test('every item has a different key', () => {
        // Act
        const keys = groupedWeekHours(custom, 3).map((group) => group.key);

        // Assert
        expect(new Set(keys).size).toBe(keys.length);
    });
});

describe('highlightedDay (#430)', () => {
    const now = colombia(MONDAY, '20:00');

    test('with no entry, today is highlighted', () => {
        expect(highlightedDay(null, now)).toEqual({ day: 1, today: true });
    });

    test('the day of the entry is highlighted, and says whether it is today', () => {
        expect(highlightedDay(colombia(MONDAY, '21:00'), now)).toEqual({ day: 1, today: true });
        expect(highlightedDay(colombia(WEDNESDAY, '09:00'), now)).toEqual({ day: 3, today: false });
    });

    test('the days are the days in Colombia, not in UTC', () => {
        // 8:00 p. m. on Monday in Colombia is already Tuesday in UTC
        expect(highlightedDay(colombia(TUESDAY, '00:30'), now)).toEqual({ day: 2, today: false });
        expect(highlightedDay(colombia(MONDAY, '23:59'), colombia(MONDAY, '00:00'))).toEqual({ day: 1, today: true });
    });

    test('an entry that is not a date highlights today', () => {
        expect(highlightedDay(new Date('nothing'), now)).toEqual({ day: 1, today: true });
    });
});

describe('dayHoursLine (#430)', () => {
    test('today, open', () => {
        expect(dayHoursLine(custom, { day: 1, today: true })).toBe(nb('Hoy abre de 6:00 a. m. a 8:00 p. m.'));
    });

    test('another day, open', () => {
        expect(dayHoursLine(custom, { day: 5, today: false })).toBe(nb('El viernes abre de 7:00 a. m. a 1:00 p. m.'));
    });

    test('today, closed: when it opens next', () => {
        expect(dayHoursLine(custom, { day: 3, today: true })).toBe(nb('Hoy está cerrada · abre el viernes a las 7:00 a. m.'));
    });

    test('another day, closed, opening the next week', () => {
        expect(dayHoursLine(custom, { day: 6, today: false })).toBe(nb('El sábado está cerrada · abre el lunes a las 6:00 a. m.'));
    });

    test('the day after names the day, as the card asks', () => {
        // Arrange: closed on Monday, open on Tuesday
        const zone = { open24h: false, schedule: [{ day: 2, opensAt: '07:00', closesAt: '23:00' }] };

        // Act + Assert
        expect(dayHoursLine(zone, { day: 1, today: true })).toBe(nb('Hoy está cerrada · abre el martes a las 7:00 a. m.'));
    });

    test('a zone that opens no day of the week', () => {
        expect(dayHoursLine({ open24h: false, schedule: [] }, { day: 1, today: true })).toBe('Hoy está cerrada.');
    });
});

describe('hoursSentence and hoursErrorMessage (AC-03)', () => {
    test.each([
        [{ day: 2, opensAt: '06:00', closesAt: '20:00' }, 'El martes esta zona abre de 6:00 a. m. a 8:00 p. m.'],
        [{ day: 1, closed: true }, 'Esta zona no abre los lunes.'],
        [{ day: 6, closed: true }, 'Esta zona no abre los sábados.'],
        [{ day: 7, closed: true }, 'Esta zona no abre los domingos.'],
    ])('%o', (hours, text) => {
        expect(hoursSentence(hours)).toBe(nb(text));
    });

    test('without hours there is no sentence', () => {
        expect(hoursSentence(undefined)).toBeNull();
        expect(hoursErrorMessage('OUTSIDE_ZONE_HOURS', undefined)).toBeNull();
    });

    test('OUTSIDE_ZONE_HOURS adds the rule of the 30 minutes', () => {
        expect(hoursErrorMessage('OUTSIDE_ZONE_HOURS', { day: 2, opensAt: '06:00', closesAt: '20:00' })).toBe(
            nb('El martes esta zona abre de 6:00 a. m. a 8:00 p. m. La reserva debe quedar dentro de ese horario, con la entrada al menos 30 minutos antes del cierre.'),
        );
    });

    test('ZONE_CLOSED_THAT_DAY says the day is closed', () => {
        expect(hoursErrorMessage('ZONE_CLOSED_THAT_DAY', { day: 3, closed: true })).toBe('Esta zona no abre los miércoles.');
    });
});

describe('entryProblem, exitProblem and closingOf (AC-03, AC-04)', () => {
    test.each([
        ['at the opening time', '06:00'],
        ['30 minutes before closing', '19:30'],
    ])('accepts the entry %s', (_label, time) => {
        expect(entryProblem(custom, colombia(MONDAY, time))).toBeNull();
    });

    test.each([
        ['before the opening time', '05:59'],
        ['29 minutes before closing', '19:31'],
        ['after the closing time', '21:00'],
    ])('rejects the entry %s, with the hours and the last entry', (_label, time) => {
        expect(entryProblem(custom, colombia(MONDAY, time))).toBe(
            nb('El lunes esta zona abre de 6:00 a. m. a 8:00 p. m. La entrada puede ser hasta las 7:30 p. m.'),
        );
    });

    test('rejects a closed day', () => {
        expect(entryProblem(custom, colombia(WEDNESDAY, '10:00'))).toBe('Esta zona no abre los miércoles.');
    });

    test('the exit can be at the closing time, not after', () => {
        expect(exitProblem(custom, colombia(MONDAY, '10:00'), colombia(MONDAY, '20:00'))).toBeNull();
        expect(exitProblem(custom, colombia(MONDAY, '10:00'), colombia(MONDAY, '20:01'))).toBe(
            nb('El lunes esta zona cierra a las 8:00 p. m. La salida debe ser hasta esa hora.'),
        );
    });

    test('the exit cannot go on into the next day', () => {
        expect(exitProblem(custom, colombia(MONDAY, '19:00'), colombia(TUESDAY, '07:00'))).not.toBeNull();
    });

    test('an open stay ends at the closing time of its day', () => {
        expect(closingOf(custom, colombia(MONDAY, '19:30')).toISOString()).toBe('2026-11-17T01:00:00.000Z');
    });

    test('a zone open 24 hours has no limits', () => {
        expect(entryProblem(open24h, colombia(WEDNESDAY, '03:00'))).toBeNull();
        expect(exitProblem(open24h, colombia(WEDNESDAY, '23:00'), colombia('2026-11-19', '05:00'))).toBeNull();
        expect(closingOf(open24h, colombia(WEDNESDAY, '03:00'))).toBeNull();
    });
});
