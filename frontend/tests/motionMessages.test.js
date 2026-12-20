import fs from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react';
import ConfirmDialog from '../src/components/ConfirmDialog';
import ReviewNotice from '../src/components/ReviewNotice';

// #529: the messages of success, the errors on top and the status of a
// request fade in when they appear, and only then

const FADE = 'motion-safe:animate-fade-in';

describe('Messages (#529)', () => {
    test('a message of success fades in, and a new text does not play it again', () => {
        // Arrange
        const { rerender } = render(<ReviewNotice>Publicamos tu respuesta.</ReviewNotice>);
        const notice = screen.getByRole('status');

        // Act
        rerender(<ReviewNotice>Ocultamos la reseña.</ReviewNotice>);

        // Assert: the same element, so its animation does not start again
        expect(screen.getByRole('status')).toBe(notice);
        expect(notice).toHaveClass(FADE);
        expect(notice).toHaveTextContent('Ocultamos la reseña.');
    });

    test('the error of a dialog fades in when it appears', () => {
        // Arrange
        const props = { open: true, title: 'Cancelar reserva', message: 'Texto', onConfirm: jest.fn(), onCancel: jest.fn() };
        const { rerender } = render(<ConfirmDialog {...props} />);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();

        // Act
        rerender(<ConfirmDialog {...props} error="No pudimos cancelar la reserva." />);

        // Assert
        expect(screen.getByRole('alert')).toHaveClass(FADE);
    });

    test('every colored message that is announced fades in, also one added later', () => {
        // Arrange: each role="alert" or role="status" whose box is green,
        // red or yellow, with its className in the next lines, read as text
        const src = path.join(path.dirname(expect.getState().testPath), '..', 'src');
        const found = [];
        const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) return walk(full);
            if (!/\.jsx$/.test(entry.name)) return;
            const lines = fs.readFileSync(full, 'utf8').split('\n');
            lines.forEach((line, index) => {
                if (!/role="(alert|status)"/.test(line)) return;
                const className = lines.slice(index, index + 4).find((next) => next.includes('className='));
                if (!/bg-(danger-soft|parkea-50|warning-soft)/.test(className ?? '')) return;
                found.push({ file: `${entry.name}:${index + 1}`, fades: className.includes(FADE) });
            });
        });
        walk(src);

        // Assert
        expect(found.length).toBeGreaterThanOrEqual(30);
        expect(found.filter((message) => !message.fades).map((message) => message.file)).toEqual([]);
    });
});
