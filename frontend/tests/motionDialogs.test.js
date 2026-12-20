import fs from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ConfirmDialog from '../src/components/ConfirmDialog';
import LogDetailsModal from '../src/components/LogDetailsModal';
import AccessibilityPanel from '../src/components/AccessibilityPanel';
import Header from '../src/components/Header';
import { AuthProvider } from '../src/context/AuthContext';
import { getProfile } from '../src/services/userService';

// The header reads the role again when the tab comes back (useRoleRefresh)
jest.mock('../src/services/userService', () => ({ getProfile: jest.fn() }));

// #529: a dialog appears with a short fade and scale over a backdrop that
// fades in, and the menus of the header with a short fade. The focus goes
// where it went before.

const DIALOG = 'motion-safe:animate-dialog-in';
const FADE = 'motion-safe:animate-fade-in';

// The dark layer behind a dialog: the element before it, hidden from screen readers
const backdropOf = (dialog) => dialog.previousElementSibling;

describe('Dialogs (#529)', () => {
    test('ConfirmDialog fades and scales in over a backdrop that fades in, with the focus still on "Cancelar"', () => {
        // Act
        render(<ConfirmDialog open title="Eliminar vehículo" message="No se puede deshacer." onConfirm={jest.fn()} onCancel={jest.fn()} />);

        // Assert
        const dialog = screen.getByRole('alertdialog', { name: 'Eliminar vehículo' });
        expect(dialog).toHaveClass(DIALOG);
        expect(backdropOf(dialog)).toHaveClass(FADE);
        expect(backdropOf(dialog)).toHaveAttribute('aria-hidden', 'true');
        expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    });

    test('ConfirmDialog does not play it again while it is open and its content changes', () => {
        // Arrange
        const props = { open: true, title: 'Ampliar estadía', message: 'Elige las horas.', onConfirm: jest.fn(), onCancel: jest.fn() };
        const { rerender } = render(<ConfirmDialog {...props} />);
        const dialog = screen.getByRole('alertdialog');

        // Act: a field of the dialog and the request that runs
        rerender(<ConfirmDialog {...props} confirming>Campo</ConfirmDialog>);
        rerender(<ConfirmDialog {...props} error="No pudimos ampliar la estadía.">Campo</ConfirmDialog>);

        // Assert: the same element, so its animation does not start again
        expect(screen.getByRole('alertdialog')).toBe(dialog);
    });

    test('LogDetailsModal fades and scales in, with the focus on its button', () => {
        // Act
        const log = { id: 'log-1', action: 'role_changed', admin: { fullName: 'Administrador PARKEA' }, created_at: '2026-12-19T15:00:00Z', details: 'Rol' };
        render(<LogDetailsModal log={log} onClose={jest.fn()} />);

        // Assert
        const dialog = screen.getByRole('dialog');
        expect(dialog).toHaveClass(DIALOG);
        expect(backdropOf(dialog)).toHaveClass(FADE);
        expect(dialog).toContainElement(document.activeElement);
    });

    test('the accessibility panel fades and scales in when it opens', async () => {
        // Arrange
        const user = userEvent.setup();
        render(<AccessibilityPanel />);

        // Act
        await user.click(screen.getByRole('button', { name: 'Accesibilidad' }));

        // Assert
        const dialog = screen.getByRole('dialog');
        expect(dialog).toHaveClass(DIALOG);
        expect(backdropOf(dialog)).toHaveClass(FADE);
        expect(dialog).toContainElement(document.activeElement);
    });

    test('every dialog of the app has the motion, also one added later', () => {
        // Every file with a modal dialog, read as text: a new dialog without
        // the fade fails here instead of appearing at once
        const src = path.join(path.dirname(expect.getState().testPath), '..', 'src');
        const files = [];
        const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (/\.jsx$/.test(entry.name) && fs.readFileSync(full, 'utf8').includes('aria-modal="true"')) files.push(full);
        });
        walk(src);

        // Assert
        expect(files.map((file) => path.basename(file)).sort()).toEqual([
            'AccessibilityPanel.jsx', 'ConfirmDialog.jsx', 'LogDetailsModal.jsx', 'PayReservation.jsx', 'PhotoViewer.jsx', 'ZoneAdminsDialog.jsx',
        ]);
        files.forEach((file) => {
            const text = fs.readFileSync(file, 'utf8');
            // The photo viewer is the dark layer itself: it fades in whole
            expect(text.includes(DIALOG) || path.basename(file) === 'PhotoViewer.jsx').toBe(true);
            expect(text).toContain(FADE);
        });
    });
});

describe('Menus of the header (#529)', () => {
    const USER = { id: 'user-1', fullName: 'Laura Gómez', email: 'laura@test.co', role: 'user', session: 'user' };

    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('token', 'test-token');
        localStorage.setItem('user', JSON.stringify({ ...USER, termsAccepted: true }));
        getProfile.mockResolvedValue({ data: { user: USER } });
    });

    test('the account menu fades in when it opens', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        render(<MemoryRouter><AuthProvider><Header /></AuthProvider></MemoryRouter>);

        // Act
        await user.click(screen.getByRole('button', { name: /abrir menú de usuario/ }));

        // Assert
        expect(screen.getByRole('link', { name: 'Mi perfil' }).parentElement).toHaveClass(FADE);
    });

    test('the menu of a phone fades in when it opens', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        render(<MemoryRouter><AuthProvider><Header /></AuthProvider></MemoryRouter>);

        // Act
        await user.click(screen.getByRole('button', { name: 'Abrir menú' }));

        // Assert
        expect(screen.getByRole('navigation', { name: 'Navegación principal (móvil)' })).toHaveClass(FADE);
    });
});
