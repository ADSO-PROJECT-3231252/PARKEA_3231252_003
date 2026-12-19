import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AdminParkingRequests from '../src/pages/AdminParkingRequests';
import { getZoneRequests } from '../src/services/adminService';
import { getJoinRequests, approveJoinRequest, rejectJoinRequest } from '../src/services/zoneInvitationService';

jest.mock('../src/services/adminService', () => ({
    getZoneRequests: jest.fn(),
    approveZoneRequest: jest.fn(),
    rejectZoneRequest: jest.fn(),
    getZoneRequestPhoto: jest.fn(),
}));
jest.mock('../src/services/zoneInvitationService', () => ({
    getJoinRequests: jest.fn(),
    approveJoinRequest: jest.fn(),
    rejectJoinRequest: jest.fn(),
}));

// HU-38 (#494) AC-03: "Solicitudes" has two tabs, and "Unirse a una zona"
// answers the invitations of zone administrators that were accepted. Each
// one comes as GET /admin/zone-invitations sends it.
const WAITING = {
    id: 'inv-1',
    status: 'Accepted',
    zone: { id: 'z1', name: 'Plaza Central' },
    invitedUser: { id: 'u1', fullName: 'Andrés Pérez', email: 'andres@correo.co' },
    inviter: { id: 'u2', fullName: 'Laura Martínez' },
    reviewer: null,
    createdAt: '2026-12-17T15:00:00.000Z',
    respondedAt: '2026-12-18T15:00:00.000Z',
    reviewedAt: null,
};
const APPROVED = {
    ...WAITING, id: 'inv-2', status: 'Approved', reviewer: { id: 'a1', fullName: 'Admin PARKEA' }, reviewedAt: '2026-12-19T15:00:00.000Z',
};
const answer = (invitations, extra = {}) => ({ data: { invitations, total: invitations.length, page: 1, limit: 20, pendingCount: 1, ...extra } });
const apiError = (code) => Object.assign(new Error(code), { response: { data: { code } } });

function Where() {
    const { search } = useLocation();
    return <p data-testid="search">{search}</p>;
}

function renderAt(path = '/admin/parking-requests?tab=join') {
    const events = userEvent.setup({ delay: null });
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/admin/parking-requests" element={<><AdminParkingRequests /><Where /></>} />
            </Routes>
        </MemoryRouter>,
    );
    return events;
}

beforeEach(() => {
    jest.resetAllMocks();
    getZoneRequests.mockResolvedValue({ data: { requests: [], total: 0, page: 1, limit: 20, pendingCount: 0 } });
    getJoinRequests.mockResolvedValue(answer([WAITING]));
});

describe('The tabs', () => {
    test('"Registrar parqueadero" is the first one and opens by default, as before', async () => {
        // Act
        renderAt('/admin/parking-requests');

        // Assert
        expect(await screen.findByRole('group', { name: 'Filtrar solicitudes por estado' })).toBeInTheDocument();
        // Each tab says how many wait in it, so the other one is seen from here
        await waitFor(() => expect(screen.getAllByRole('tab').map((tab) => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual([
            ['Registrar parqueadero (0)', 'true'],
            ['Unirse a una zona (1)', 'false'],
        ]));
        expect(getJoinRequests).toHaveBeenCalledTimes(1);
        expect(getJoinRequests).toHaveBeenCalledWith({ status: 'Accepted', page: 1, limit: 1 });
    });

    test('choosing "Unirse a una zona" shows it and keeps it in the address; the arrows move between the tabs', async () => {
        // Arrange
        const events = renderAt('/admin/parking-requests');

        // Act
        await events.click(screen.getByRole('tab', { name: /^Unirse a una zona/ }));

        // Assert
        expect(screen.getByTestId('search')).toHaveTextContent('?tab=join');
        expect(await screen.findByRole('heading', { name: 'Unirse a Plaza Central' })).toBeInTheDocument();
        expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'requests-tab-join');

        // And with the keyboard back to the first one
        await events.keyboard('{ArrowLeft}');
        expect(screen.getByRole('tab', { name: /^Registrar parqueadero/ })).toHaveFocus();
        expect(screen.getByTestId('search')).toHaveTextContent('');
        expect(screen.getByRole('tab', { name: /^Registrar parqueadero/ })).toHaveAttribute('aria-selected', 'true');
    });
});

describe('The count of each tab (suggestion of Michael)', () => {
    test('opened on "Unirse a una zona", only its list is read, and the count follows it after approving', async () => {
        // Arrange
        approveJoinRequest.mockResolvedValue({ data: {} });
        const events = renderAt();
        await screen.findByRole('heading', { name: 'Unirse a Plaza Central' });
        expect(screen.getByRole('tab', { name: /^Unirse a una zona/ })).toHaveTextContent('Unirse a una zona (1)');
        getJoinRequests.mockResolvedValue(answer([], { pendingCount: 0 }));

        // Act
        await events.click(screen.getByRole('button', { name: 'Aprobar que Andrés Pérez administre Plaza Central' }));
        await events.click(screen.getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert
        await waitFor(() => expect(screen.getByRole('tab', { name: /^Unirse a una zona/ })).toHaveTextContent('Unirse a una zona (0)'));
        expect(getJoinRequests.mock.calls.map(([params]) => params.limit)).toEqual([20, 20]);
    });

    test('a first count that arrives late does not replace the one the tab already said', async () => {
        // Arrange: the count of the page answers only after approving
        let answerLate;
        getJoinRequests.mockImplementation(({ limit }) => (limit === 1
            ? new Promise((resolve) => { answerLate = () => resolve(answer([WAITING])); })
            : Promise.resolve(answer([WAITING]))));
        approveJoinRequest.mockResolvedValue({ data: {} });
        const events = renderAt('/admin/parking-requests');
        await events.click(screen.getByRole('tab', { name: /^Unirse a una zona/ }));
        await screen.findByRole('heading', { name: 'Unirse a Plaza Central' });
        getJoinRequests.mockResolvedValue(answer([], { pendingCount: 0 }));
        await events.click(screen.getByRole('button', { name: 'Aprobar que Andrés Pérez administre Plaza Central' }));
        await events.click(screen.getByRole('button', { name: 'Aprobar solicitud' }));
        await waitFor(() => expect(screen.getByRole('tab', { name: /^Unirse a una zona/ })).toHaveTextContent('Unirse a una zona (0)'));

        // Act
        await act(async () => answerLate());

        // Assert
        expect(screen.getByRole('tab', { name: /^Unirse a una zona/ })).toHaveTextContent('Unirse a una zona (0)');
    });

    test('without the count, the tab shows only its name', async () => {
        // Arrange
        getJoinRequests.mockRejectedValue(apiError('INTERNAL_ERROR'));

        // Act
        renderAt('/admin/parking-requests');

        // Assert
        await screen.findByRole('group', { name: 'Filtrar solicitudes por estado' });
        await waitFor(() => expect(getJoinRequests).toHaveBeenCalledTimes(1));
        expect(screen.getByRole('tab', { name: /^Unirse a una zona/ })).toHaveTextContent(/^Unirse a una zona$/);
    });
});

describe('"Unirse a una zona"', () => {
    test('opens on "Por aprobar" with the count, and each card says who, by whom, the zone and the dates', async () => {
        // Act
        renderAt();

        // Assert
        const card = (await screen.findByRole('heading', { name: 'Unirse a Plaza Central' })).closest('li');
        expect(within(card).getByText('Por aprobar')).toBeInTheDocument();
        expect(card).toHaveTextContent('Andrés Pérez · andres@correo.co');
        expect(card).toHaveTextContent('Invitación de Laura Martínez del 17 de diciembre de 2026. Aceptó el 18 de diciembre de 2026.');
        expect(screen.getByText('1 persona espera para unirse a una zona.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Por aprobar (1)', pressed: true })).toBeInTheDocument();
        expect(getJoinRequests).toHaveBeenCalledWith({ page: 1, limit: 20, status: 'Accepted' });
    });

    test('an approved one says by whom, without buttons; "Todas" sends no status', async () => {
        // Arrange
        getJoinRequests.mockResolvedValueOnce(answer([WAITING])).mockResolvedValueOnce(answer([APPROVED], { pendingCount: 0 }));
        const events = renderAt();
        await screen.findByRole('heading', { name: 'Unirse a Plaza Central' });

        // Act
        await events.click(screen.getByRole('button', { name: 'Todas' }));

        // Assert
        const card = (await screen.findByText('Aprobada el 19 de diciembre de 2026 por Admin PARKEA.')).closest('li');
        expect(within(card).queryByRole('button')).not.toBeInTheDocument();
        expect(getJoinRequests).toHaveBeenLastCalledWith({ page: 1, limit: 20 });
        expect(screen.getByText('0 personas esperan para unirse a una zona.')).toBeInTheDocument();
    });

    test.each([
        ['Por aprobar', [], 'No hay solicitudes por aprobar.'],
        ['Aprobadas', [], 'Todavía no hay solicitudes aprobadas.'],
        ['Rechazadas', [], 'Todavía no hay solicitudes rechazadas.'],
    ])('"%s" with nothing says so', async (label, list, text) => {
        // Arrange
        getJoinRequests.mockResolvedValue(answer(list, { pendingCount: 0 }));
        const events = renderAt();
        await screen.findByText(label === 'Por aprobar' ? text : 'No hay solicitudes por aprobar.');

        // Act
        if (label !== 'Por aprobar') await events.click(screen.getByRole('button', { name: label }));

        // Assert
        expect(await screen.findByText(text)).toBeInTheDocument();
    });

    test('approving: the dialog says what happens, then the success gets the focus and the list is read again', async () => {
        // Arrange
        approveJoinRequest.mockResolvedValue({ data: { invitation: { id: 'inv-1', status: 'Approved' } } });
        const events = renderAt();
        await screen.findByRole('heading', { name: 'Unirse a Plaza Central' });
        getJoinRequests.mockResolvedValue(answer([], { pendingCount: 0 }));

        // Act
        await events.click(screen.getByRole('button', { name: 'Aprobar que Andrés Pérez administre Plaza Central' }));
        const dialog = screen.getByRole('alertdialog');
        expect(within(dialog).getByText('Vas a aprobar que Andrés Pérez administre la zona Plaza Central. Podrá entrar por el login de administradores. Si era usuario, pasa a ser administrador de zona.')).toBeInTheDocument();
        await events.click(within(dialog).getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert
        const success = await screen.findByText('Aprobaste que Andrés Pérez administre la zona Plaza Central.');
        await waitFor(() => expect(success).toHaveFocus());
        expect(approveJoinRequest).toHaveBeenCalledWith('inv-1');
        expect(await screen.findByText('No hay solicitudes por aprobar.')).toBeInTheDocument();
    });

    test('rejecting asks in a red dialog without a reason', async () => {
        // Arrange
        rejectJoinRequest.mockResolvedValue({ data: { invitation: { id: 'inv-1', status: 'Rejected' } } });
        const events = renderAt();
        await screen.findByRole('heading', { name: 'Unirse a Plaza Central' });

        // Act
        await events.click(screen.getByRole('button', { name: 'Rechazar que Andrés Pérez administre Plaza Central' }));
        const dialog = screen.getByRole('alertdialog');
        expect(within(dialog).getByText('Vas a rechazar que Andrés Pérez administre la zona Plaza Central. La invitación queda rechazada; la zona puede volver a invitar a esta persona.')).toBeInTheDocument();
        expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
        await events.click(within(dialog).getByRole('button', { name: 'Rechazar solicitud' }));

        // Assert
        expect(await screen.findByText('Rechazaste que Andrés Pérez administre la zona Plaza Central.')).toBeInTheDocument();
        expect(rejectJoinRequest).toHaveBeenCalledWith('inv-1');
    });

    test.each([
        ['ZONE_INVITATION_ALREADY_REVIEWED', 'Otro administrador ya respondió esta solicitud.', true],
        ['ZONE_INVITATION_NOT_FOUND', 'Esta solicitud ya no existe.', true],
        ['ZONE_INVITATION_ACCOUNT_DEACTIVATED', 'La cuenta de esta persona está desactivada. Actívala en "Gestión de usuarios" para aprobarla, o recházala.', false],
        ['ZONE_INVITATION_ACCOUNT_IS_ADMIN', 'Esta persona ahora es administrador de PARKEA y no puede administrar una zona. Solo se puede rechazar.', true],
    ])('%s says it in the dialog', async (code, message, final) => {
        // Arrange
        approveJoinRequest.mockRejectedValue(apiError(code));
        const events = renderAt();
        await screen.findByRole('heading', { name: 'Unirse a Plaza Central' });

        // Act
        await events.click(screen.getByRole('button', { name: 'Aprobar que Andrés Pérez administre Plaza Central' }));
        await events.click(screen.getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert
        const dialog = screen.getByRole('alertdialog');
        expect(await within(dialog).findByText(message)).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: final ? 'Cerrar' : 'Cancelar' })).toBeInTheDocument();
        if (final) await waitFor(() => expect(getJoinRequests).toHaveBeenCalledTimes(2));
        else expect(getJoinRequests).toHaveBeenCalledTimes(1);
    });

    test('a list that could not load says so, and "Reintentar" reads it again', async () => {
        // Arrange
        getJoinRequests.mockRejectedValueOnce(apiError('INTERNAL_ERROR'));
        const events = renderAt();

        // Act
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('No pudimos cargar las solicitudes. Intenta de nuevo.');
        await events.click(within(alert).getByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(await screen.findByRole('heading', { name: 'Unirse a Plaza Central' })).toBeInTheDocument();
    });

    test('answering the last card of the last page shows the page before, not an empty list', async () => {
        // Arrange: 21 to approve, the second page has one
        getJoinRequests.mockImplementation(({ page }) => Promise.resolve(answer(page === 2 ? [{ ...WAITING, id: 'inv-21' }] : [WAITING], { total: 21, pendingCount: 21 })));
        approveJoinRequest.mockResolvedValue({ data: {} });
        const events = renderAt();
        await screen.findByRole('heading', { name: 'Unirse a Plaza Central' });
        await events.click(screen.getByRole('button', { name: 'Siguiente' }));
        await screen.findByText('Página 2 de 2');
        getJoinRequests.mockImplementation(({ page }) => Promise.resolve(answer(page === 2 ? [] : [WAITING], { total: 20, pendingCount: 20 })));

        // Act
        await events.click(screen.getByRole('button', { name: 'Aprobar que Andrés Pérez administre Plaza Central' }));
        await events.click(screen.getByRole('button', { name: 'Aprobar solicitud' }));

        // Assert
        await waitFor(() => expect(getJoinRequests).toHaveBeenLastCalledWith({ page: 1, limit: 20, status: 'Accepted' }));
        expect(await screen.findByRole('heading', { name: 'Unirse a Plaza Central' })).toBeInTheDocument();
        expect(screen.queryByText('No hay solicitudes por aprobar.')).not.toBeInTheDocument();
    });

    test('more than 20 moves by pages', async () => {
        // Arrange
        getJoinRequests.mockResolvedValue(answer([WAITING], { total: 25 }));
        const events = renderAt();
        await screen.findByRole('heading', { name: 'Unirse a Plaza Central' });

        // Act
        await events.click(screen.getByRole('button', { name: 'Siguiente' }));

        // Assert
        await waitFor(() => expect(getJoinRequests).toHaveBeenLastCalledWith({ page: 2, limit: 20, status: 'Accepted' }));
        expect(await screen.findByText('Página 2 de 2')).toBeInTheDocument();
    });
});
