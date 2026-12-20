import fs from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ConfirmDialog from '../src/components/ConfirmDialog';
import Header from '../src/components/Header';
import NotFound from '../src/pages/NotFound';
import { AuthProvider } from '../src/context/AuthContext';

jest.mock('../src/services/userService', () => ({ getProfile: jest.fn() }));

// #529: the primary buttons shrink a little while they are pressed (the class
// press of index.css). The rule of the class is checked in motionStyles.test.js.

describe('The press feedback of the primary buttons (#529)', () => {
    test.each([
        ['default', 'Guardar'],
        ['danger', 'Eliminar'],
    ])('the confirm button of ConfirmDialog (%s) has it, and "Cancelar" does not', (variant, label) => {
        // Act
        render(<ConfirmDialog open variant={variant} title="¿Seguro?" message="Texto" confirmLabel={label} onConfirm={jest.fn()} onCancel={jest.fn()} />);

        // Assert
        expect(screen.getByRole('button', { name: label })).toHaveClass('press');
        expect(screen.getByRole('button', { name: 'Cancelar' })).not.toHaveClass('press');
    });

    test('"Crear cuenta" of the header has it, and "Iniciar sesión" does not', () => {
        // Arrange
        localStorage.clear();

        // Act
        render(<MemoryRouter><AuthProvider><Header /></AuthProvider></MemoryRouter>);

        // Assert
        expect(screen.getByRole('link', { name: 'Crear cuenta' })).toHaveClass('press');
        expect(screen.getByRole('link', { name: 'Iniciar sesión' })).not.toHaveClass('press');
    });

    test('"Volver al inicio" of the 404 has it', () => {
        // Act
        render(<MemoryRouter><AuthProvider><NotFound /></AuthProvider></MemoryRouter>);

        // Assert
        expect(screen.getByRole('link', { name: 'Volver al inicio' })).toHaveClass('press');
    });

    test('no element with an animation of its own has it, so releasing it does not play the animation again', () => {
        // Arrange: the lines of the screens that use press and an animate- class
        const src = path.join(path.dirname(expect.getState().testPath), '..', 'src');
        const found = [];
        const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) return walk(full);
            if (!/\.jsx$/.test(entry.name)) return;
            fs.readFileSync(full, 'utf8').split('\n').forEach((line, index) => {
                if (/\bpress\b/.test(line) && /\banimate-/.test(line)) found.push(`${entry.name}:${index + 1}`);
            });
        });

        // Act
        walk(src);

        // Assert
        expect(found).toEqual([]);
    });

    test('every button that sends a form has it, also one added later', () => {
        // Arrange: each type="submit" of the screens and its className, read as text
        const src = path.join(path.dirname(expect.getState().testPath), '..', 'src');
        const found = [];
        const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) return walk(full);
            if (!/\.jsx$/.test(entry.name)) return;
            const lines = fs.readFileSync(full, 'utf8').split('\n');
            lines.forEach((line, index) => {
                if (!line.includes('type="submit"')) return;
                const className = lines.slice(index, index + 6).find((next) => next.includes('className='));
                found.push({ file: `${entry.name}:${index + 1}`, pressed: /\bpress\b/.test(className ?? '') });
            });
        });
        walk(src);

        // Assert
        expect(found.length).toBeGreaterThanOrEqual(17);
        expect(found.filter((button) => !button.pressed).map((button) => button.file)).toEqual([]);
    });
});
