import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdminZones from '../src/pages/AdminZones';
import { getAllZones } from '../src/services/zoneService';

// The screens do not call the real API
jest.mock('../src/services/zoneService', () => ({
    getZone: jest.fn(),
    getAllZones: jest.fn(),
    createZone: jest.fn(),
    updateZone: jest.fn(),
    toggleZone: jest.fn(),
}));

// HU-31 AC-07: "Gestión de zonas" shows the vehicle types of each zone.

// A zone of cars and motorcycles that had trucks, as the two requests of
// "Editar zona" send it: GET /zones/:id has the types it takes, and GET
// /zones/all every type, with its counts
const ZONE = {
    id: 'zone-1',
    name: 'Centro',
    address: 'Calle 1 # 2-3',
    latitude: '4.8100000',
    longitude: '-75.6900000',
    isActive: true,
    open24h: true,
    schedule: [],
    totalSlots: 42,
    availableSlots: 40,
    vehicleTypes: [
        { vehicleType: 'car', totalSlots: 30, availableSlots: 29, hourlyRate: 2000 },
        { vehicleType: 'motorcycle', totalSlots: 12, availableSlots: 11, hourlyRate: 1000 },
    ],
};
const ADMIN_TYPES = [
    { vehicleType: 'car', totalSlots: 30, availableSlots: 29, hourlyRate: 2000, isAccepting: true, spotsInUse: 1, openReservations: 1 },
    { vehicleType: 'motorcycle', totalSlots: 12, availableSlots: 11, hourlyRate: 1000, isAccepting: true, spotsInUse: 2, openReservations: 3 },
    { vehicleType: 'truck', totalSlots: 4, availableSlots: 4, hourlyRate: 5000, isAccepting: false, spotsInUse: 0, openReservations: 0 },
];

describe('"Gestión de zonas" shows the types of each zone (HU-31 AC-07)', () => {
    test('with their spots and rates, and the types turned off say so', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [{ ...ZONE, activeReservations: 0, vehicleTypes: ADMIN_TYPES }] } });

        // Act
        render(<MemoryRouter><AdminZones /></MemoryRouter>);

        // Assert: the table on computers and the card on phones
        const rows = await screen.findAllByText('Carro');
        expect(rows).toHaveLength(2);
        const types = rows[0].closest('ul');
        expect([...types.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
            'Carro, 30 cupos, $\u00a02.000/h',
            'Moto, 12 cupos, $\u00a01.000/h',
            'Vehículo pesado, 4 cupos, $\u00a05.000/hNo recibe reservas nuevas',
        ]);
    });
});

// #465: the rows are in columns, as the list of the zones (ZoneTypeSpots), so
// the spots and the rates line up whatever the name of the type. In a box of
// 56 px, "Vehículo pesado" went over its spots at every width.
describe('The columns of the types in "Gestión de zonas" (#465)', () => {
    test('the table and the card show the types as rows of a grid, with no fixed width for the name', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [{ ...ZONE, activeReservations: 0, vehicleTypes: ADMIN_TYPES }] } });

        // Act
        render(<MemoryRouter><AdminZones /></MemoryRouter>);

        // Assert: the table on computers and the card on phones
        const [table, card] = (await screen.findAllByText('Carro')).map((name) => name.closest('ul'));
        expect(table.closest('td')).not.toBeNull();
        expect(table).toHaveClass('grid', 'grid-cols-[auto_auto_auto]', 'justify-start');
        // the box of the table holds the texts for screen readers when it scrolls
        expect(table.closest('.overflow-x-auto')).toHaveClass('relative');
        expect(card.closest('td')).toBeNull();
        expect(card).toHaveClass('grid', 'grid-cols-[auto_1fr]', '@[17.5rem]:grid-cols-[auto_auto_auto]', '@[17.5rem]:justify-start');
        expect(card.parentElement).toHaveClass('@container');
        for (const list of [table, card]) {
            expect(list.children).toHaveLength(3);
            for (const row of list.children) {
                expect(row).toHaveClass('col-span-full', 'grid', 'grid-cols-subgrid');
            }
            expect(list.querySelector('[class*="w-14"], [class*="w-16"]')).toBeNull();
            expect(within(list).getByText('No recibe reservas nuevas')).toHaveClass('col-span-full', 'pl-5');
        }
    });

    test('in the card the rate goes under the name below 17.5rem, and the panel finds the list (data-type-*)', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [{ ...ZONE, activeReservations: 0, vehicleTypes: ADMIN_TYPES }] } });

        // Act
        render(<MemoryRouter><AdminZones /></MemoryRouter>);

        // Assert: the table keeps its three columns, the column grows with them
        const [table, card] = (await screen.findAllByText('Carro')).map((name) => name.closest('ul'));
        const rateOf = (list) => within(list).getByText('$ 2.000/h');
        expect(card).toHaveAttribute('data-type-spots');
        expect(rateOf(card)).toHaveAttribute('data-type-rate');
        expect(rateOf(card)).toHaveClass('col-span-2', 'pl-5', '@[17.5rem]:col-span-1', '@[17.5rem]:pl-0');
        expect(table).not.toHaveAttribute('data-type-spots');
        expect(rateOf(table)).not.toHaveAttribute('data-type-rate');
        expect(rateOf(table)).not.toHaveClass('col-span-2');
        expect(document.querySelectorAll('[data-type-spots]')).toHaveLength(1);
        expect(document.querySelectorAll('[data-type-rate]')).toHaveLength(3);
    });
});
