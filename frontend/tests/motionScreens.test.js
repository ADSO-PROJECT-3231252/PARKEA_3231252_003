import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import Layout from '../src/components/Layout';
import AuthCard from '../src/components/AuthCard';
import { AuthProvider } from '../src/context/AuthContext';

// #529: every screen rises once when it opens, and only then

const RISE = 'motion-safe:animate-screen-in';

// A screen with a field, a "reload" of its data, a filter in the query, a
// message cleared from the history, and links to another screen
function Screen({ name }) {
    const navigate = useNavigate();
    const [data, setData] = useState(1);
    return (
        <>
            <h1>{name}</h1>
            <label>
                Buscar
                <input />
            </label>
            <p>Datos {data}</p>
            <button type="button" onClick={() => setData((n) => n + 1)}>Actualizar</button>
            <button type="button" onClick={() => navigate('?status=Pending')}>Filtrar</button>
            <button type="button" onClick={() => navigate('/vehicles', { replace: true, state: null })}>Limpiar aviso</button>
            <button type="button" onClick={() => navigate('/reservations')}>Ir a reservas</button>
            <button type="button" onClick={() => navigate('/')}>Ir al inicio</button>
        </>
    );
}

const renderApp = (path = '/vehicles') => render(
    <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
            <Routes>
                <Route element={<Layout />}>
                    <Route index element={<h1>Inicio</h1>} />
                    <Route path="/admin/dashboard" element={<h1>Inicio del administrador</h1>} />
                    <Route path="/vehicles" element={<Screen name="Mis vehículos" />} />
                    <Route path="/reservations" element={<Screen name="Mis reservas" />} />
                </Route>
            </Routes>
        </AuthProvider>
    </MemoryRouter>,
);

const screenOf = (heading) => screen.getByRole('heading', { name: heading }).closest('[data-screen]');

describe('A screen rises once when it opens (#529)', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    test('the content of a screen rises, inside <main>, with the motion-safe: prefix', () => {
        // Act
        renderApp();

        // Assert
        const content = screenOf('Mis vehículos');
        expect(content).toHaveClass(RISE, 'relative', 'top-0');
        expect(content.parentElement).toHaveAttribute('id', 'main-content');
    });

    test('a reload of the data, typing in a field, a filter in the query or a message cleared do not play it again', async () => {
        // Arrange
        const user = userEvent.setup();
        renderApp();
        const content = screenOf('Mis vehículos');

        // Act
        await user.click(screen.getByRole('button', { name: 'Actualizar' }));
        await user.type(screen.getByRole('textbox', { name: 'Buscar' }), 'ABC');
        await user.click(screen.getByRole('button', { name: 'Filtrar' }));
        await user.click(screen.getByRole('button', { name: 'Limpiar aviso' }));

        // Assert: the same element, so the animation does not start again,
        // and the screen kept what was typed and loaded
        expect(screenOf('Mis vehículos')).toBe(content);
        expect(screen.getByRole('textbox', { name: 'Buscar' })).toHaveValue('ABC');
        expect(screen.getByText('Datos 2')).toBeInTheDocument();
    });

    test('opening another screen plays it again', async () => {
        // Arrange
        const user = userEvent.setup();
        renderApp();
        const before = screenOf('Mis vehículos');

        // Act
        await user.click(screen.getByRole('button', { name: 'Ir a reservas' }));

        // Assert
        const after = screenOf('Mis reservas');
        expect(after).not.toBe(before);
        expect(after).toHaveClass(RISE);
    });

    test.each([
        ['/', 'Inicio'],
        ['/admin/dashboard', 'Inicio del administrador'],
    ])('the home at %s keeps only its own motion (#330)', (path, heading) => {
        // Act
        renderApp(path);

        // Assert
        const content = screenOf(heading);
        expect(content).not.toHaveClass(RISE);
        expect(content.className).not.toMatch(/animate-/);
    });
});

describe('The screens without the header rise once too (#529)', () => {
    test('the card of the email screens rises with fade-up', () => {
        // Act
        render(
            <AuthCard pageTitle="Revisa tu correo" title="Revisa tu correo" icon={() => null}>
                <p>Texto</p>
            </AuthCard>,
        );

        // Assert
        expect(screen.getByRole('heading', { name: 'Revisa tu correo' }).parentElement).toHaveClass('motion-safe:animate-fade-up');
    });
});
