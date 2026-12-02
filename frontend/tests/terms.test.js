import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../src/context/AuthContext';
import Layout from '../src/components/Layout';
import Terms from '../src/pages/Terms';
import AppRoutes from '../src/routes/AppRoutes';
import { CONTACT_EMAIL, TERMS_EFFECTIVE_DATE, TERMS_VERSION } from '../src/constants/terms';

// #376: the terms and the personal data policy (Ley 1581 de 2012)

beforeEach(() => {
    localStorage.clear();
});

describe('The page /terminos', () => {
    test('is open to a visitor, with the header and the footer', async () => {
        // Act
        render(<MemoryRouter initialEntries={['/terminos']}><AuthProvider><AppRoutes /></AuthProvider></MemoryRouter>);

        // Assert
        expect(await screen.findByRole('heading', { level: 1, name: 'Términos y política de tratamiento de datos' })).toBeInTheDocument();
        expect(screen.getByRole('banner')).toBeInTheDocument();
        expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    });

    test('has every item that article 13 of Decreto 1377 asks for', () => {
        // Act
        render(<MemoryRouter><Terms /></MemoryRouter>);

        // Assert
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Términos y política de tratamiento de datos');
        expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
            'Quién es el responsable de tus datos',
            'Qué datos recogemos y para qué',
            'Tus derechos',
            'Cómo hacer una consulta o un reclamo',
            'Menores de edad',
            'Cuánto tiempo guardamos tus datos',
            'Cambios en estos términos',
        ]);
        expect(screen.getByText(`Versión ${TERMS_VERSION}, vigente desde el ${TERMS_EFFECTIVE_DATE}.`)).toBeInTheDocument();
        for (const link of screen.getAllByRole('link', { name: CONTACT_EMAIL })) {
            expect(link).toHaveAttribute('href', `mailto:${CONTACT_EMAIL}`);
        }
        expect(screen.getByText(/en máximo 10 días hábiles/)).toHaveTextContent('máximo 5 días hábiles más');
        expect(screen.getByText(/en máximo 15 días hábiles/)).toHaveTextContent('máximo 8 días hábiles más');
        expect(screen.getByText(/Superintendencia de Industria y Comercio/)).toBeInTheDocument();
    });
});

describe('The footer links to the terms', () => {
    test('for everyone', async () => {
        // Act
        render(
            <MemoryRouter>
                <AuthProvider>
                    <Routes>
                        <Route element={<Layout />}>
                            <Route path="/" element={<h1>Inicio</h1>} />
                        </Route>
                    </Routes>
                </AuthProvider>
            </MemoryRouter>,
        );

        // Assert
        await waitFor(() => expect(screen.getByRole('link', { name: 'Términos y política de datos' })).toHaveAttribute('href', '/terminos'));
    });
});
