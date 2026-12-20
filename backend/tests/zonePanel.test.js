const { todayInColombia, forPanel } = require('../src/services/zonePanel');

// HU-34: "today" in Colombia for the panel of a zone administrator, and one
// reservation of "Reservas de hoy" as the API sends it
describe('todayInColombia', () => {
    test.each([
        ['2026-12-15T04:00:00Z', '2026-12-14', '11 p.m. in Colombia, already the 15th in UTC'],
        ['2026-12-15T04:59:59Z', '2026-12-14', 'one second before midnight in Colombia'],
        ['2026-12-15T05:00:00Z', '2026-12-15', 'midnight in Colombia'],
        ['2026-12-16T06:00:00Z', '2026-12-16', '1 a.m. in Colombia'],
        ['2027-01-01T04:30:00Z', '2026-12-31', 'the last night of the year'],
    ])('at %s today is %s (%s)', (now, date) => {
        // Act
        const today = todayInColombia(new Date(now));

        // Assert
        expect(today.date).toBe(date);
        expect(today.from.toISOString()).toBe(`${date}T05:00:00.000Z`);
        expect(today.to.getTime() - today.from.getTime()).toBe(24 * 60 * 60 * 1000);
    });
});

describe('forPanel', () => {
    const NOW = new Date('2026-12-15T04:00:00Z');
    const reserva = (cambios = {}) => ({
        id: 'r1',
        startTime: new Date('2026-12-15T03:00:00Z'),
        endTime: new Date('2026-12-15T05:00:00Z'),
        openEnded: false,
        spotNumber: 3,
        vehicle: { vehicleType: 'motorcycle', plate: 'GHT42D', frameSerial: null },
        user: { fullName: 'Laura Marcela Gómez Ruiz', phone: '3001234567' },
        parkingSpot: { vehicleType: 'motorcycle' },
        ...cambios,
    });

    test('sends the times, the vehicle, the spot with its type and the client shortened', () => {
        // Act
        const item = forPanel(reserva(), NOW);

        // Assert
        expect(item).toEqual({
            id: 'r1',
            startTime: new Date('2026-12-15T03:00:00Z'),
            endTime: new Date('2026-12-15T05:00:00Z'),
            openEnded: false,
            inProgress: true,
            vehicle: { vehicleType: 'motorcycle', plate: 'GHT42D', frameSerial: null },
            spot: { number: 3, vehicleType: 'motorcycle' },
            client: { name: 'Laura G.', phone: '3001234567' },
        });
    });

    test('an open stay has no exit time', () => {
        // Act
        const item = forPanel(reserva({ openEnded: true }), NOW);

        // Assert
        expect([item.endTime, item.openEnded]).toEqual([null, true]);
    });

    test('a stay that starts later is not in progress, and one that starts now is', () => {
        // Act
        const luego = forPanel(reserva({ startTime: new Date('2026-12-15T04:30:00Z') }), NOW);
        const ahora = forPanel(reserva({ startTime: NOW }), NOW);

        // Assert
        expect([luego.inProgress, ahora.inProgress]).toEqual([false, true]);
    });

    test('a bicycle has no plate, and maybe a serial', () => {
        // Act
        const item = forPanel(reserva({ vehicle: { vehicleType: 'bicycle', plate: null, frameSerial: 'WTU-0012' }, parkingSpot: { vehicleType: 'bicycle' } }), NOW);

        // Assert
        expect(item.vehicle).toEqual({ vehicleType: 'bicycle', plate: null, frameSerial: 'WTU-0012' });
    });

    test('a reservation without a spot of its own (saved before parking_spot_id) has the type of its vehicle', () => {
        // Act
        const item = forPanel(reserva({ parkingSpot: null }), NOW);

        // Assert
        expect(item.spot).toEqual({ number: 3, vehicleType: 'motorcycle' });
    });

    test.each([[null], ['']])('a client without phone (%p) has phone null', (phone) => {
        // Act
        const item = forPanel(reserva({ user: { fullName: 'Ana', phone } }), NOW);

        // Assert
        expect(item.client).toEqual({ name: 'Ana', phone: null });
    });

    test('never sends the full name, nor anything of the account it was not given', () => {
        // Act
        const item = forPanel(reserva(), NOW);

        // Assert
        expect(JSON.stringify(item)).not.toContain('Laura Marcela Gómez Ruiz');
        expect(Object.keys(item.client)).toEqual(['name', 'phone']);
    });
});
