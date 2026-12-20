import { render, screen, waitFor, within } from '@testing-library/react';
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

// Every space as a plain one, so a non-breaking space reads as a space
const read = (text) => text.replace(/\s/g, ' ');

const renderScreen = () => {
    const user = userEvent.setup();
    render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
    return user;
};

const filter = () => screen.getByRole('group', { name: 'Filtrar solicitudes por estado' });
const cards = () => screen.getAllByRole('listitem');

beforeEach(() => {
    jest.clearAllMocks();
    getZoneRequests.mockResolvedValue(answer());
});

describe('The list of "Solicitudes" (#485)', () => {
    test('it starts in "Pendientes", 20 a page, with the count under the title', async () => {
        // Arrange
        getZoneRequests.mockResolvedValue(answer({ pendingCount: 3 }));

        // Act
        renderScreen();

        // Assert
        expect(screen.getByRole('heading', { level: 1, name: 'Solicitudes de parqueaderos' })).toBeInTheDocument();
        // #196: the tab says which screen it is
        expect(document.title).toBe('Solicitudes de parqueaderos | PARKEA');
        expect(await screen.findByRole('button', { name: 'Pendientes (3)' })).toHaveAttribute('aria-pressed', 'true');
        expect(getZoneRequests).toHaveBeenCalledWith({ status: 'Pending', page: 1, limit: 20 });
        const line = screen.getByText(/^Revisa las solicitudes/);
        expect(read(line.textContent)).toBe('Revisa las solicitudes para registrar un parqueadero. 3 pendientes por responder.');
        expect(within(line).getByText('3 pendientes').tagName).toBe('STRONG');
    });

    test.each([
        [1, 'Revisa las solicitudes para registrar un parqueadero. 1 pendiente por responder.'],
        [0, 'Revisa las solicitudes para registrar un parqueadero. No hay pendientes por responder.'],
    ])('with %i pending the line says so', async (pendingCount, text) => {
        // Arrange
        getZoneRequests.mockResolvedValue(answer({ requests: [], pendingCount }));

        // Act
        renderScreen();

        // Assert
        await screen.findByRole('button', { name: `Pendientes (${pendingCount})` });
        expect(read(screen.getByText(/^Revisa las solicitudes/).textContent)).toBe(text);
    });

    test('the filter is a group of four buttons, and only one is pressed', async () => {
        // Act
        renderScreen();

        // Assert
        await screen.findByRole('button', { name: 'Pendientes (1)' });
        const buttons = within(filter()).getAllByRole('button');
        expect(buttons.map((b) => b.textContent)).toEqual(['Pendientes (1)', 'Aprobadas', 'Rechazadas', 'Todas']);
        expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    });

    test.each([
        ['Aprobadas', 'Approved'],
        ['Rechazadas', 'Rejected'],
        ['Todas', undefined],
    ])('"%s" asks the API for its requests from the first page', async (label, status) => {
        // Arrange
        const user = renderScreen();
        await screen.findByRole('button', { name: 'Pendientes (1)' });

        // Act
        await user.click(within(filter()).getByRole('button', { name: label }));

        // Assert: "Todas" sends no status
        await waitFor(() => expect(getZoneRequests).toHaveBeenLastCalledWith({ status, page: 1, limit: 20 }));
        expect(within(filter()).getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
    });

    test('a card says what it is, where, who sent it and when, in Colombia time', async () => {
        // Arrange: 9:30 p. m. of December 12 in Colombia, already the 13th in UTC
        getZoneRequests.mockResolvedValue(answer({ requests: [request({ created_at: '2026-12-13T02:30:00.000Z' })] }));

        // Act
        renderScreen();

        // Assert
        const card = (await screen.findAllByRole('listitem'))[0];
        expect(within(card).getByRole('heading', { level: 2, name: 'Parqueadero La Pradera' })).toBeInTheDocument();
        expect(within(card).getByText('Calle 26 # 12-40, Dosquebradas')).toBeInTheDocument();
        expect(read(within(card).getByText(/^Enviada por/).textContent)).toBe('Enviada por Carlos Mejía · 12 de dic de 2026, 09:30 p. m.');
        // #526: in the same letter as the date of review, not in mono
        const date = within(card).getByText(/^12 de dic de 2026/);
        expect(date).toHaveClass('tabular-nums');
        expect(date).not.toHaveClass('font-mono');
    });

    test('the status is the badge of "Mi solicitud", with its icon', async () => {
        // Arrange
        getZoneRequests.mockResolvedValue(answer({
            requests: [
                request({ id: 1 }),
                request({ id: 2, status: 'Approved', reviewedAt: '2026-12-13T02:30:00.000Z' }),
                request({ id: 3, status: 'Rejected', reviewedAt: '2026-12-11T15:00:00.000Z', rejectionReason: 'La dirección no coincide con el mapa.' }),
            ],
        }));

        // Act
        renderScreen();

        // Assert
        await screen.findAllByRole('listitem');
        const [pending, approved, rejected] = cards();
        const badge = (card, text) => within(card).getByText(text).closest('span');
        expect(badge(pending, 'Pendiente')).toHaveClass('bg-warning-soft');
        expect(badge(approved, 'Aprobada')).toHaveClass('bg-parkea-50');
        expect(badge(rejected, 'Rechazada')).toHaveClass('bg-danger-soft');
        for (const card of [pending, approved, rejected]) {
            expect(within(card).getByText(/^(Pendiente|Aprobada|Rechazada)$/).closest('span').querySelector('svg')).not.toBeNull();
        }
        expect(read(within(approved).getByText(/^Aprobada el/).textContent)).toBe('Aprobada el 12 de dic de 2026');
        expect(read(within(rejected).getByText(/^Rechazada el/).textContent)).toBe('Rechazada el 11 de dic de 2026');
        expect(within(pending).queryByText(/el \d/)).not.toBeInTheDocument();
    });
});

describe('Loading, errors and empty lists (#485)', () => {
    test('while the list is read it says so', async () => {
        // Arrange
        getZoneRequests.mockReturnValue(new Promise(() => {}));

        // Act
        renderScreen();

        // Assert
        expect(screen.getByText('Cargando solicitudes…')).toHaveAttribute('role', 'status');
    });

    test('a list that cannot be read says so, and "Reintentar" reads it again', async () => {
        // Arrange
        getZoneRequests.mockRejectedValueOnce({ response: { status: 500, data: { code: 'INTERNAL_ERROR' } } });
        const user = renderScreen();

        // Act
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('No pudimos cargar las solicitudes. Intenta de nuevo.');
        await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(await screen.findByRole('heading', { level: 2, name: 'Parqueadero La Pradera' })).toBeInTheDocument();
        expect(getZoneRequests).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    test('a first list that cannot be read does not say there are no pending requests (#526)', async () => {
        // Arrange
        getZoneRequests.mockRejectedValueOnce({ response: { status: 500, data: { code: 'INTERNAL_ERROR' } } });

        // Act
        renderScreen();

        // Assert: the count is not known, so no zero
        await screen.findByRole('alert');
        expect(within(filter()).getAllByRole('button')[0]).toHaveTextContent(/^Pendientes$/);
        expect(screen.queryByText(/\(0\)/)).not.toBeInTheDocument();
        expect(screen.queryByText(/No hay pendientes/)).not.toBeInTheDocument();
        expect(read(screen.getByText(/^Revisa las solicitudes/).textContent)).toBe('Revisa las solicitudes para registrar un parqueadero.');
    });

    test('after "Reintentar" the zero of the API is shown (#526)', async () => {
        // Arrange
        getZoneRequests.mockRejectedValueOnce({ response: { status: 500, data: { code: 'INTERNAL_ERROR' } } });
        getZoneRequests.mockResolvedValue(answer({ requests: [], pendingCount: 0 }));
        const user = renderScreen();

        // Act
        await user.click(await screen.findByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(await screen.findByRole('button', { name: 'Pendientes (0)' })).toBeInTheDocument();
        expect(read(screen.getByText(/^Revisa las solicitudes/).textContent)).toBe('Revisa las solicitudes para registrar un parqueadero. No hay pendientes por responder.');
    });

    test('when the API does not answer, it says so (#385)', async () => {
        // Arrange: no response at all
        getZoneRequests.mockRejectedValueOnce(new Error('Network Error'));

        // Act
        renderScreen();

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'No pudimos cargar las solicitudes. El servidor no respondió. Intenta de nuevo en unos segundos.',
        );
    });

    test.each([
        ['Pendientes (0)', 'No hay solicitudes pendientes.', 'Cuando alguien pida registrar su parqueadero, aparecerá aquí.'],
        ['Aprobadas', 'Todavía no hay solicitudes aprobadas.', null],
        ['Rechazadas', 'Todavía no hay solicitudes rechazadas.', null],
        ['Todas', 'Todavía no hay solicitudes.', null],
    ])('"%s" without requests says "%s"', async (label, title, hint) => {
        // Arrange
        getZoneRequests.mockResolvedValue(answer({ requests: [], pendingCount: 0 }));
        const user = renderScreen();
        await screen.findByRole('button', { name: 'Pendientes (0)' });

        // Act
        await user.click(within(filter()).getByRole('button', { name: label }));

        // Assert
        expect(await screen.findByText(title)).toBeInTheDocument();
        if (hint) expect(screen.getByText(hint)).toBeInTheDocument();
        else expect(screen.queryByText(/aparecerá aquí/)).not.toBeInTheDocument();
        expect(screen.queryByRole('navigation', { name: 'Paginación de solicitudes' })).not.toBeInTheDocument();
    });
});

describe('The pages of the list, like "Gestión de usuarios" (#485)', () => {
    test('45 requests are three pages, and another page is asked with its number and gets the focus', async () => {
        // Arrange
        getZoneRequests.mockResolvedValue(answer({ total: 45, pendingCount: 45 }));
        const user = renderScreen();
        const pages = await screen.findByRole('navigation', { name: 'Paginación de solicitudes' });
        expect(screen.getByText('Mostrando 1 a 20 de 45 solicitudes')).toBeInTheDocument();
        expect(within(pages).getByRole('button', { name: 'Página anterior' })).toHaveAttribute('aria-disabled', 'true');

        // Act
        await user.click(within(pages).getByRole('button', { name: 'Página 3' }));

        // Assert
        await waitFor(() => expect(getZoneRequests).toHaveBeenLastCalledWith({ status: 'Pending', page: 3, limit: 20 }));
        const range = await screen.findByText('Mostrando 41 a 45 de 45 solicitudes');
        await waitFor(() => expect(range).toHaveFocus());
        expect(within(screen.getByRole('navigation', { name: 'Paginación de solicitudes' })).getByRole('button', { name: 'Página 3' }))
            .toHaveAttribute('aria-current', 'page');
    });

    test('a change of filter goes back to the first page', async () => {
        // Arrange
        getZoneRequests.mockResolvedValue(answer({ total: 45, pendingCount: 45 }));
        const user = renderScreen();
        const pages = await screen.findByRole('navigation', { name: 'Paginación de solicitudes' });
        await user.click(within(pages).getByRole('button', { name: 'Página 2' }));
        await screen.findByText('Mostrando 21 a 40 de 45 solicitudes');

        // Act
        await user.click(within(filter()).getByRole('button', { name: 'Todas' }));

        // Assert
        await waitFor(() => expect(getZoneRequests).toHaveBeenLastCalledWith({ status: undefined, page: 1, limit: 20 }));
    });
});
