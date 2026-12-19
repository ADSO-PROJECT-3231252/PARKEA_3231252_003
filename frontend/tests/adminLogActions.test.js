import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminUsers from '../src/pages/AdminUsers';
import LogDetailsModal from '../src/components/LogDetailsModal';
import { AuthProvider } from '../src/context/AuthContext';
import { ACTION_LABELS, describeLog, logZoneName } from '../src/utils/adminUsersHelpers';
import { getUsers, getUserLogs } from '../src/services/adminService';

// The screen does not call the real API
jest.mock('../src/services/adminService', () => ({
    getUsers: jest.fn(),
    getUserLogs: jest.fn(),
    changeUserRole: jest.fn(),
    changeUserStatus: jest.fn(),
}));

// #485 (HU-32): the change log of "Gestión de usuarios" shows the six new
// actions. Each line comes as GET /admin/users/logs sends it; a line that
// points only to a zone has `targetUser: null`. Today the API writes
// request_approved, request_rejected and zone_admin_removed; the other three
// come with #494, #489 and #490, so their lines are made up here.
const ADMIN = { fullName: 'Ana Ruiz' };
const PEDRO = { fullName: 'Pedro Ríos' };
const OLAYA = { name: 'Parque Olaya' };
const line = (id, action, fields) => ({
    id, action, admin: ADMIN, targetUser: null, targetZone: null, targetZoneId: null, created_at: '2026-12-12T15:30:00.000Z', ...fields,
});

const LINES = {
    request_approved: line(1, 'request_approved', { targetUser: PEDRO, targetZone: OLAYA, targetZoneId: 7, details: 'Request approved: zone "Parque Olaya"' }),
    request_rejected: line(2, 'request_rejected', { targetUser: PEDRO, details: 'Request rejected: zone "La Popa"' }),
    zone_admin_added: line(3, 'zone_admin_added', { targetUser: PEDRO, targetZone: OLAYA, targetZoneId: 7 }),
    zone_admin_removed: line(4, 'zone_admin_removed', { targetUser: PEDRO, targetZone: OLAYA, targetZoneId: 7, details: 'Removed as zone administrator when the role changed to "user"' }),
    zone_photo_removed: line(5, 'zone_photo_removed', { targetZone: OLAYA, targetZoneId: 7 }),
    review_hidden: line(6, 'review_hidden', { targetZone: OLAYA, targetZoneId: 7 }),
};

describe('The sentence of each new action (#485)', () => {
    test.each([
        ['request_approved', 'Ana Ruiz aprobó la solicitud de Pedro Ríos y se creó la zona Parque Olaya.'],
        ['request_rejected', 'Ana Ruiz rechazó la solicitud de Pedro Ríos para la zona La Popa.'],
        ['zone_admin_added', 'Pedro Ríos fue agregado como administrador de la zona Parque Olaya por Ana Ruiz.'],
        ['zone_admin_removed', 'Pedro Ríos fue quitado como administrador de la zona Parque Olaya por Ana Ruiz.'],
        ['zone_photo_removed', 'Ana Ruiz eliminó la foto de la zona Parque Olaya.'],
        ['review_hidden', 'Ana Ruiz ocultó una reseña de la zona Parque Olaya.'],
    ])('%s', (action, sentence) => {
        expect(describeLog(LINES[action])).toBe(sentence);
    });

    test('a rejected request has no zone: its name comes from the details', () => {
        expect(LINES.request_rejected.targetZone).toBeNull();
        expect(logZoneName(LINES.request_rejected)).toBe('La Popa');
    });

    test('an approved request names the zone that was created, not the details', () => {
        expect(logZoneName({ ...LINES.request_approved, details: 'Request approved: zone "Otro nombre"' })).toBe('Parque Olaya');
    });

    test('without the name of the admin, the sentence still starts with a capital', () => {
        expect(describeLog({ ...LINES.zone_photo_removed, admin: null })).toBe('Un administrador eliminó la foto de la zona Parque Olaya.');
        expect(describeLog({ ...LINES.request_approved, admin: null, targetUser: null }))
            .toBe('Un administrador aprobó la solicitud de un usuario y se creó la zona Parque Olaya.');
    });

    test('the two actions of before keep their sentence', () => {
        expect(describeLog(line(7, 'role_changed', { targetUser: PEDRO, details: 'Role changed from "zone_admin" to "user"' })))
            .toBe('Pedro Ríos cambió de rol de Administrador de zona a Usuario por Ana Ruiz.');
        expect(describeLog(line(8, 'status_changed', { targetUser: PEDRO, details: 'Status changed to inactive' })))
            .toBe('Pedro Ríos fue desactivado por Ana Ruiz.');
    });
});

describe('"Detalle del cambio" with the new actions (#485)', () => {
    const rowsOf = (dialog) => Object.fromEntries(
        within(dialog).getAllByRole('term').map((term) => [term.textContent, term.nextElementSibling.textContent]),
    );

    test('"Tipo de acción" names each of the twelve actions (four of them of #494)', () => {
        expect(ACTION_LABELS).toEqual({
            role_changed: 'Cambio de rol',
            status_changed: 'Cambio de estado',
            request_approved: 'Solicitud aprobada',
            request_rejected: 'Solicitud rechazada',
            zone_admin_added: 'Administrador de zona agregado',
            zone_admin_removed: 'Administrador de zona quitado',
            zone_photo_removed: 'Foto de zona eliminada',
            review_hidden: 'Reseña ocultada',
            zone_admin_invited: 'Invitación enviada',
            zone_admin_invitation_accepted: 'Invitación aceptada',
            zone_admin_invitation_rejected: 'Invitación rechazada',
            zone_admin_invitation_approved: 'Invitación aprobada',
        });
        for (const [action, label] of Object.entries(ACTION_LABELS)) {
            const { unmount } = render(<LogDetailsModal log={line(9, action, { targetUser: PEDRO })} onClose={() => {}} />);
            expect(rowsOf(screen.getByRole('dialog'))['Tipo de acción']).toBe(label);
            unmount();
        }
    });

    test('a line with a user and a zone shows both', () => {
        // Act
        render(<LogDetailsModal log={LINES.zone_admin_removed} onClose={() => {}} />);

        // Assert
        const rows = rowsOf(screen.getByRole('dialog'));
        expect(rows.Usuario).toBe('Pedro Ríos');
        expect(rows.Zona).toBe('Parque Olaya');
        expect(rows['Tipo de acción']).toBe('Administrador de zona quitado');
    });

    test('a line without a user shows the zone and no empty user', () => {
        // Act
        render(<LogDetailsModal log={LINES.review_hidden} onClose={() => {}} />);

        // Assert
        const dialog = screen.getByRole('dialog');
        const rows = rowsOf(dialog);
        expect(rows).not.toHaveProperty('Usuario');
        expect(rows.Zona).toBe('Parque Olaya');
        expect(dialog).toHaveTextContent('Ana Ruiz ocultó una reseña de la zona Parque Olaya.');
    });

    test('a rejected request shows the name it asked for as its zone', () => {
        render(<LogDetailsModal log={LINES.request_rejected} onClose={() => {}} />);
        expect(rowsOf(screen.getByRole('dialog')).Zona).toBe('La Popa');
    });

    test('a change of role has no zone row, as before', () => {
        render(<LogDetailsModal log={line(10, 'role_changed', { targetUser: PEDRO, details: 'Role changed from "user" to "admin"' })} onClose={() => {}} />);
        expect(rowsOf(screen.getByRole('dialog'))).not.toHaveProperty('Zona');
    });
});

// jsdom has no ResizeObserver, and "Gestión de usuarios" uses it
class FakeResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}

describe('The change log of "Gestión de usuarios" (#485)', () => {
    beforeAll(() => {
        globalThis.ResizeObserver = FakeResizeObserver;
    });

    afterAll(() => {
        delete globalThis.ResizeObserver;
    });

    beforeEach(() => {
        jest.clearAllMocks();
        localStorage.clear();
        localStorage.setItem('token', 'test-token');
        localStorage.setItem('user', JSON.stringify({ id: 'admin-1', fullName: 'Administrador PARKEA', role: 'admin', session: 'admin' }));
        getUsers.mockResolvedValue({ data: { users: [], pagination: { total: 0, totalPages: 1 }, summary: { total: 0, active: 0, inactive: 0, admins: 0 } } });
    });

    test('a line that points only to a zone shows the zone, and its detail opens', async () => {
        // Arrange
        const user = userEvent.setup();
        getUserLogs.mockResolvedValue({ data: { logs: [LINES.zone_photo_removed] } });
        render(<MemoryRouter><AuthProvider><AdminUsers /></AuthProvider></MemoryRouter>);

        // Act
        await screen.findByText('Ana Ruiz eliminó la foto de la zona Parque Olaya.');
        await user.click(screen.getByRole('button', { name: 'Ver detalles' }));

        // Assert
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText('Foto de zona eliminada')).toBeInTheDocument();
        expect(within(dialog).getByText('Parque Olaya')).toBeInTheDocument();
    });

    test('the change of a zone administrator to user writes its two lines', async () => {
        // Arrange: what PATCH /admin/users/:id/role writes (HU-32)
        getUserLogs.mockResolvedValue({
            data: {
                logs: [
                    line(11, 'role_changed', { targetUser: PEDRO, details: 'Role changed from "zone_admin" to "user"' }),
                    LINES.zone_admin_removed,
                ],
            },
        });

        // Act
        render(<MemoryRouter><AuthProvider><AdminUsers /></AuthProvider></MemoryRouter>);

        // Assert
        expect(await screen.findByText('Pedro Ríos cambió de rol de Administrador de zona a Usuario por Ana Ruiz.')).toBeInTheDocument();
        expect(screen.getByText('Pedro Ríos fue quitado como administrador de la zona Parque Olaya por Ana Ruiz.')).toBeInTheDocument();
    });
});

// HU-38 (#494): the four actions of the invitations to administer a zone, as
// the API writes them (in the answers of the invited account, `adminId` is
// that account)
describe('The sentence of each invitation action (#494)', () => {
    const ANA_ID = 'a1';
    const PEDRO_ID = 'p1';
    const invitation = (action, adminId, admin) => line(10, action, {
        adminId, admin, targetUserId: PEDRO_ID, targetUser: PEDRO, targetZone: OLAYA, targetZoneId: 7, details: 'x zone "Parque Olaya"',
    });

    test.each([
        ['zone_admin_invited', ANA_ID, ADMIN, 'Invitación enviada', 'Ana Ruiz invitó a Pedro Ríos a administrar la zona Parque Olaya.'],
        ['zone_admin_invitation_accepted', PEDRO_ID, PEDRO, 'Invitación aceptada', 'Pedro Ríos aceptó la invitación para administrar la zona Parque Olaya.'],
        ['zone_admin_invitation_rejected', PEDRO_ID, PEDRO, 'Invitación rechazada', 'Pedro Ríos rechazó la invitación para administrar la zona Parque Olaya.'],
        ['zone_admin_invitation_rejected', ANA_ID, ADMIN, 'Invitación rechazada', 'Ana Ruiz rechazó que Pedro Ríos administre la zona Parque Olaya.'],
        ['zone_admin_invitation_approved', ANA_ID, ADMIN, 'Invitación aprobada', 'Ana Ruiz aprobó que Pedro Ríos administre la zona Parque Olaya.'],
    ])('%s by %s', (action, adminId, admin, label, sentence) => {
        expect(ACTION_LABELS[action]).toBe(label);
        expect(describeLog(invitation(action, adminId, admin))).toBe(sentence);
    });

    test('without a zone in the line, its name comes from the details, and without names the sentence still starts with a capital', () => {
        const bare = line(11, 'zone_admin_invited', { adminId: ANA_ID, admin: null, targetUserId: PEDRO_ID, targetUser: null, details: 'Invited to administer zone "La Popa"' });
        expect(describeLog(bare)).toBe('Un administrador invitó a un usuario a administrar la zona La Popa.');
    });
});
