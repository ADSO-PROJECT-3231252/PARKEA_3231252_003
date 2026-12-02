import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../src/context/AuthContext';
import Layout from '../src/components/Layout';
import Register from '../src/pages/Register';
import Terms from '../src/pages/Terms';
import AppRoutes from '../src/routes/AppRoutes';
import { register } from '../src/services/authService';
import { CONTACT_EMAIL, TERMS_CONSENT_MESSAGES, TERMS_EFFECTIVE_DATE, TERMS_VERSION } from '../src/constants/terms';

// #376: the terms and the personal data policy (Ley 1581 de 2012)
jest.mock('../src/services/authService', () => ({ register: jest.fn() }));

const ADULT_TEXT = 'Leí y acepto los términos y la política de tratamiento de datos, y declaro que soy mayor de edad';
const MINOR_TEXT = 'Leí y acepto los términos y la política de tratamiento de datos';
const GUARDIAN_TEXT = 'Tengo 16 años o más y mi madre, padre o representante legal autorizó el tratamiento de mis datos';

const field = (id) => document.getElementById(id);
const checkbox = (name) => screen.getByRole('checkbox', { name });

beforeEach(() => {
    localStorage.clear();
    register.mockReset().mockResolvedValue({ data: {} });
});

describe('The sign-up asks for the terms', () => {
    async function fillForm(user, documentType = 'CC') {
        render(<MemoryRouter><AuthProvider><Register /></AuthProvider></MemoryRouter>);
        await user.selectOptions(field('documentType'), documentType);
        await user.click(field('documentNumber'));
        await user.paste('1012345678');
        await user.click(field('fullName'));
        await user.paste('Laura Gómez Ríos');
        await user.click(field('email'));
        await user.paste('laura@correo.test');
        await user.click(field('password'));
        await user.paste('Clave123*');
        await user.click(field('confirmPassword'));
        await user.paste('Clave123*');
        await user.click(field('phone'));
        await user.paste('3001234567');
    }
    const send = (user) => user.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    test('the checkbox starts unchecked, and without it nothing is sent', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await fillForm(user);
        expect(checkbox(ADULT_TEXT)).not.toBeChecked();

        // Act
        await send(user);

        // Assert
        expect(register).not.toHaveBeenCalled();
        expect(checkbox(ADULT_TEXT)).toHaveAttribute('aria-invalid', 'true');
        expect(field('acceptTerms-error')).toHaveTextContent(TERMS_CONSENT_MESSAGES.acceptTerms);
        expect(checkbox(ADULT_TEXT)).toHaveAttribute('aria-describedby', 'acceptTerms-error');
    });

    test('checking it removes its error, and the sign-up sends it with the version of this page', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await fillForm(user);
        await send(user);

        // Act
        await user.click(checkbox(ADULT_TEXT));
        expect(field('acceptTerms-error')).toBeNull();
        await send(user);

        // Assert
        expect(register).toHaveBeenCalledTimes(1);
        const body = register.mock.calls[0][0];
        expect(body).toMatchObject({ documentType: 'CC', acceptTerms: true, termsVersion: TERMS_VERSION });
        expect(body).not.toHaveProperty('guardianConsent');
    });

    test('with TI the first checkbox does not declare being of age, and a second one asks for the legal representative', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await fillForm(user, 'TI');

        // Act
        await user.click(checkbox(MINOR_TEXT));
        await send(user);

        // Assert
        expect(screen.queryByRole('checkbox', { name: ADULT_TEXT })).toBeNull();
        expect(register).not.toHaveBeenCalled();
        expect(field('guardianConsent-error')).toHaveTextContent(TERMS_CONSENT_MESSAGES.guardianConsent);
        expect(checkbox(GUARDIAN_TEXT)).toHaveAttribute('aria-invalid', 'true');
    });

    test('with TI and both checkboxes, the sign-up also sends the authorization', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await fillForm(user, 'TI');

        // Act
        await user.click(checkbox(MINOR_TEXT));
        await user.click(checkbox(GUARDIAN_TEXT));
        await send(user);

        // Assert
        expect(register.mock.calls[0][0]).toMatchObject({ documentType: 'TI', acceptTerms: true, termsVersion: TERMS_VERSION, guardianConsent: true });
    });

    test('changing TI for CC removes the second checkbox and does not send it', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await fillForm(user, 'TI');
        await user.click(checkbox(GUARDIAN_TEXT));

        // Act
        await user.selectOptions(field('documentType'), 'CC');
        await user.click(checkbox(ADULT_TEXT));
        await send(user);

        // Assert
        expect(screen.queryByRole('checkbox', { name: GUARDIAN_TEXT })).toBeNull();
        expect(register.mock.calls[0][0]).not.toHaveProperty('guardianConsent');
    });

    test.each([
        ['acceptTerms', ADULT_TEXT, 'CC'],
        ['guardianConsent', GUARDIAN_TEXT, 'TI'],
    ])('when the API rejects %s, its checkbox shows the error', async (path, label, documentType) => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        register.mockRejectedValue({ response: { data: { code: 'VALIDATION_ERROR', errors: [{ path }] } } });
        await fillForm(user, documentType);
        for (const box of screen.getAllByRole('checkbox')) await user.click(box);

        // Act
        await send(user);

        // Assert
        expect(await screen.findByText(TERMS_CONSENT_MESSAGES[path])).toBeInTheDocument();
        expect(checkbox(label)).toHaveAttribute('aria-invalid', 'true');
    });

    test('an old version of the page is told to reload', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        register.mockRejectedValue({ response: { status: 409, data: { code: 'TERMS_VERSION_OUTDATED' } } });
        await fillForm(user);
        await user.click(checkbox(ADULT_TEXT));

        // Act
        await send(user);

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent('Los términos cambiaron. Recarga la página para leer la versión nueva y aceptarla');
    });

    test('the link to the terms opens in another tab, outside the checkbox', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await fillForm(user);

        // Act
        const link = screen.getByRole('link', { name: 'Leer los términos y la política de tratamiento de datos (se abre en otra pestaña)' });

        // Assert
        expect(link).toHaveAttribute('href', '/terminos');
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        expect(link.closest('label')).toBeNull();
    });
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
