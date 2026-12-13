import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminParkingRequests from '../src/pages/AdminParkingRequests';
import { getZoneRequests } from '../src/services/adminService';
import { answer, request } from './helpers/zoneRequests';

// The screen does not call the real API
jest.mock('../src/services/adminService', () => ({
    getZoneRequests: jest.fn(),
    approveZoneRequest: jest.fn(),
    rejectZoneRequest: jest.fn(),
}));

// #485 (HU-33): "Ver detalle" opens everything a request carries inside its
// card, in the formats of the rest of the app

// Every space as a plain one, so a non-breaking space reads as a space
const read = (text) => text.replace(/\s/g, ' ');

async function openDetail(requests = [request()], name = 'Parqueadero La Pradera') {
    getZoneRequests.mockResolvedValue(answer({ requests }));
    const user = userEvent.setup();
    render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: `Ver detalle de ${name}` }));
    return { user, detail: document.getElementById(`request-detail-${requests.find((r) => r.name === name).id}`) };
}

// The value of a term of the detail ("NIT", "Teléfono"…), in one section
const valueOf = (section, term) => within(section).getByText(term, { selector: 'dt' }).nextElementSibling;
const section = (detail, title) => within(detail).getByRole('heading', { level: 3, name: title }).closest('section');

beforeEach(() => {
    jest.clearAllMocks();
});

describe('"Ver detalle" (#485)', () => {
    test('each card has its own button, which says what it opens and opens it in place', async () => {
        // Arrange
        getZoneRequests.mockResolvedValue(answer({ requests: [request({ id: 1 }), request({ id: 2, name: 'Parking Centro Victoria' })] }));
        const user = userEvent.setup();
        render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
        const first = await screen.findByRole('button', { name: 'Ver detalle de Parqueadero La Pradera' });
        expect(screen.getByRole('button', { name: 'Ver detalle de Parking Centro Victoria' })).toBeInTheDocument();
        expect(first).toHaveAttribute('aria-expanded', 'false');
        expect(first).toHaveAttribute('aria-controls', 'request-detail-1');
        expect(document.getElementById('request-detail-1')).toBeNull();

        // Act
        await user.click(first);

        // Assert
        expect(first).toHaveAttribute('aria-expanded', 'true');
        expect(first).toHaveAccessibleName('Ocultar detalle de Parqueadero La Pradera');
        expect(first).toHaveTextContent('Ocultar detalle');
        expect(document.getElementById('request-detail-1')).not.toBeNull();
        expect(document.getElementById('request-detail-2')).toBeNull();

        // Act
        await user.click(first);

        // Assert
        expect(first).toHaveAttribute('aria-expanded', 'false');
        expect(document.getElementById('request-detail-1')).toBeNull();
    });

    test('the parking lot: description, NIT in mono, phone with formatPhone and the hours of "Reservar cupo"', async () => {
        // Act
        const { detail } = await openDetail();

        // Assert
        const lot = section(detail, 'Parqueadero');
        expect(valueOf(lot, 'Descripción')).toHaveTextContent('Parqueadero cubierto con vigilancia.');
        expect(within(valueOf(lot, 'NIT')).getByText('900123456-8')).toHaveClass('font-mono');
        const phone = within(valueOf(lot, 'Teléfono')).getByText('310 456 7890');
        expect(phone).toHaveClass('tabular-nums');
        expect(phone).not.toHaveClass('font-mono');
        const hours = within(valueOf(lot, 'Horario')).getAllByRole('listitem').map((item) => read(item.textContent));
        expect(hours).toEqual(['Lunes a viernes 6:00 a. m. – 8:00 p. m.', 'Sábado y domingo Cerrada']);
    });

    test('a request open 24 hours says so', async () => {
        // Act
        const { detail } = await openDetail([request({ open24h: true, schedule: [] })]);

        // Assert
        expect(valueOf(section(detail, 'Parqueadero'), 'Horario')).toHaveTextContent(/^Abierta 24 horas$/);
    });

    test('a request without NIT nor phone has no row for them', async () => {
        // Act
        const { detail } = await openDetail([request({ nit: null, contactPhone: null })]);

        // Assert
        const lot = section(detail, 'Parqueadero');
        expect(within(lot).queryByText('NIT', { selector: 'dt' })).not.toBeInTheDocument();
        expect(within(lot).queryByText('Teléfono', { selector: 'dt' })).not.toBeInTheDocument();
        expect(within(lot).getByText('Descripción', { selector: 'dt' })).toBeInTheDocument();
    });

    test('a description of 500 characters breaks inside its column', async () => {
        // Act
        const { detail } = await openDetail([request({ description: 'Parqueadero'.repeat(46).slice(0, 500) })]);

        // Assert
        const value = valueOf(section(detail, 'Parqueadero'), 'Descripción');
        expect(value).toHaveClass('min-w-0', 'break-words');
        expect(value.textContent).toHaveLength(500);
    });

    test('the vehicle types: spots and the rate with formatCurrency', async () => {
        // Act
        const { detail } = await openDetail([request({
            vehicleTypes: [{ vehicleType: 'car', totalSlots: 20, hourlyRate: 3000 }, { vehicleType: 'motorcycle', totalSlots: 15, hourlyRate: 1500 }],
        })]);

        // Assert
        const table = within(section(detail, 'Tipos de vehículo')).getByRole('table');
        expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Tipo', 'Cupos', 'Tarifa por hora']);
        const rows = within(table).getAllByRole('row').slice(1).map((row) => [...row.children].map((cell) => cell.textContent));
        expect(rows).toEqual([['Carro', '20', '$\u00a03.000'], ['Moto', '15', '$\u00a01.500']]);
    });

    test('on a phone each vehicle type is a block, and from 640 px the table (#485, 150 % at 320 px)', async () => {
        // Act
        const { detail } = await openDetail();

        // Assert: at 320 px with a bigger text "$ 3.000" broke in two inside the table
        const types = section(detail, 'Tipos de vehículo');
        const blocks = within(types).getByRole('list');
        expect(blocks).toHaveClass('sm:hidden');
        expect(blocks).toHaveAttribute('data-whole-words');
        const [car] = within(blocks).getAllByRole('listitem');
        expect(within(car).getByText('Carro')).toBeInTheDocument();
        expect(valueOf(car, 'Cupos')).toHaveTextContent('20');
        expect(valueOf(car, 'Tarifa por hora').textContent).toBe('$\u00a03.000');
        expect(valueOf(car, 'Tarifa por hora')).toHaveClass('[white-space:nowrap]');
        const table = within(types).getByRole('table');
        expect(table).toHaveClass('hidden', 'sm:table');
        expect(table).toHaveAttribute('data-whole-words');
    });

    test('the detail is in two columns only from 1024 px, and the hours keep their words whole', async () => {
        // Act
        const { detail } = await openDetail();

        // Assert: between 768 and 1023 px with a bigger text "Bicicleta" broke in the table
        expect(detail).toHaveClass('lg:grid-cols-2');
        expect(detail).not.toHaveClass('md:grid-cols-2');
        expect(within(valueOf(section(detail, 'Parqueadero'), 'Horario')).getByRole('list')).toHaveAttribute('data-whole-words');
    });

    test('who sent it, with the phone like the one of the parking lot', async () => {
        // Act
        const { detail } = await openDetail();

        // Assert
        const sender = section(detail, 'Quién la envió');
        expect(valueOf(sender, 'Nombre')).toHaveTextContent('Carlos Mejía');
        expect(valueOf(sender, 'Correo')).toHaveTextContent('carlos@correo.test');
        const phone = within(valueOf(sender, 'Teléfono')).getByText('315 222 3344');
        expect(phone).toHaveClass('tabular-nums');
        expect(phone).not.toHaveClass('font-mono');
    });

    test('where it is: the coordinates in mono and "Ver en Google Maps" in a new tab', async () => {
        // Act
        const { detail } = await openDetail();

        // Assert
        const place = section(detail, 'Ubicación');
        expect(within(place).getByText('4.8391, -75.6721')).toHaveClass('font-mono');
        const link = within(place).getByRole('link', { name: 'Ver en Google Maps (se abre en una pestaña nueva)' });
        expect(link).toHaveAttribute('href', 'https://www.google.com/maps?q=4.8391,-75.6721');
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    test('a rejected request shows its reason, and a pending one has none', async () => {
        // Arrange
        const rejected = request({ id: 3, name: 'Parqueadero San Fernando', status: 'Rejected', reviewedAt: '2026-12-11T15:00:00.000Z', rejectionReason: 'La dirección no coincide con el mapa.' });

        // Act
        const { detail } = await openDetail([request(), rejected], 'Parqueadero San Fernando');

        // Assert
        expect(section(detail, 'Motivo del rechazo')).toHaveTextContent('La dirección no coincide con el mapa.');
        await userEvent.setup().click(screen.getByRole('button', { name: 'Ver detalle de Parqueadero La Pradera' }));
        expect(within(document.getElementById('request-detail-1')).queryByText('Motivo del rechazo')).not.toBeInTheDocument();
    });
});
