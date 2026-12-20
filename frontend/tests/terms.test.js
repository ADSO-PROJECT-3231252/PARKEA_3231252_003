import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from '../src/context/AuthContext';
import Layout from '../src/components/Layout';
import Register from '../src/pages/Register';
import Terms from '../src/pages/Terms';
import AppRoutes from '../src/routes/AppRoutes';
import api from '../src/services/api';
import { register } from '../src/services/authService';
import { acceptTerms, getProfile } from '../src/services/userService';
import { CONTACT_EMAIL, TERMS_CONSENT_MESSAGES, TERMS_EFFECTIVE_DATE, TERMS_VERSION } from '../src/constants/terms';
import { TERMS_REQUIRED_EVENT } from '../src/utils/termsEvent';

// #376: the terms and the personal data policy (Ley 1581 de 2012)
jest.mock('../src/services/authService', () => ({ register: jest.fn() }));
jest.mock('../src/services/userService', () => ({ acceptTerms: jest.fn(), getProfile: jest.fn() }));

const ADULT_TEXT = 'Leí y acepto los términos y la política de tratamiento de datos, y declaro que soy mayor de edad';
const MINOR_TEXT = 'Leí y acepto los términos y la política de tratamiento de datos';
const GUARDIAN_TEXT = 'Tengo 16 años o más, y mi madre, padre o representante legal escuchó mi opinión y autorizó el tratamiento de mis datos';
const USER = { id: 'user-1', fullName: 'Laura Gómez', email: 'laura@correo.test', role: 'user' };

const field = (id) => document.getElementById(id);
const checkbox = (name) => screen.getByRole('checkbox', { name });

beforeEach(() => {
    localStorage.clear();
    register.mockReset().mockResolvedValue({ data: {} });
    acceptTerms.mockReset();
    getProfile.mockReset();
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

    test('changing TI for CC unchecks the boxes, as the first one now declares being of age', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await fillForm(user, 'TI');
        await user.click(checkbox(MINOR_TEXT));
        await user.click(checkbox(GUARDIAN_TEXT));

        // Act
        await user.selectOptions(field('documentType'), 'CC');

        // Assert
        expect(screen.queryByRole('checkbox', { name: GUARDIAN_TEXT })).toBeNull();
        expect(checkbox(ADULT_TEXT)).not.toBeChecked();
        await send(user);
        expect(register).not.toHaveBeenCalled();
        await user.click(checkbox(ADULT_TEXT));
        await send(user);
        expect(register.mock.calls[0][0]).not.toHaveProperty('guardianConsent');
    });

    test('changing CC for TI and back unchecks them again', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await fillForm(user, 'CC');
        await user.click(checkbox(ADULT_TEXT));

        // Act
        await user.selectOptions(field('documentType'), 'TI');

        // Assert
        expect(checkbox(MINOR_TEXT)).not.toBeChecked();
        expect(checkbox(GUARDIAN_TEXT)).not.toBeChecked();
        await user.click(checkbox(MINOR_TEXT));
        await user.click(checkbox(GUARDIAN_TEXT));
        await user.selectOptions(field('documentType'), 'CE');
        expect(checkbox(ADULT_TEXT)).not.toBeChecked();
    });

    test('changing between two documents of adults keeps the box', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await fillForm(user, 'CC');
        await user.click(checkbox(ADULT_TEXT));

        // Act
        await user.selectOptions(field('documentType'), 'PASSPORT');

        // Assert
        expect(checkbox(ADULT_TEXT)).toBeChecked();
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
            'Quién ve tus datos',
            'Si administras un parqueadero',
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
        // Article 12 of Ley 1581: answering about the data of a minor is optional
        expect(screen.getByText(/Responder las preguntas sobre los datos de un menor es voluntario/)).toHaveTextContent(
            'Sin ellos no se puede crear la cuenta',
        );
        // At 18 the person updates the document and accepts the terms as an adult
        expect(screen.getByText(/Cuando cumplas 18 años/)).toHaveTextContent(
            'la autorización de tu representante deja de valer y debes aceptar estos términos tú mismo: te los mostramos la próxima vez que uses PARKEA',
        );
        // The providers that process the data, and where (Decreto 1377, articles 24 and 25)
        const providers = screen.getByText(/usa proveedores que los procesan solo para prestar el servicio/).nextElementSibling;
        expect([...providers.querySelectorAll('strong')].map((name) => name.textContent)).toEqual([
            'Microsoft Azure',
            'Resend',
            'Namecheap',
            'Google',
        ]);
        expect(
            screen.getByText(/se guardan y se procesan fuera de Colombia: en Chile, en Brasil, en Estados Unidos y en los otros países donde Google/),
        ).toBeInTheDocument();
        expect(screen.getByText(/Esa copia solo la usamos para eso, y la borramos cuando respondemos tu solicitud/)).toBeInTheDocument();
    });

    // #488: the data of Sprint 5, who sees each one and for how long
    test('version 2.0 lists the data of Sprint 5 and what it is for', () => {
        // Act
        render(<MemoryRouter><Terms /></MemoryRouter>);

        // Assert
        const kinds = screen.getByRole('heading', { name: 'Qué datos recogemos y para qué' }).nextElementSibling;
        expect([...kinds.querySelectorAll('strong')].map((name) => name.textContent)).toEqual([
            'Tu cuenta:',
            'Tus vehículos:',
            'Tus reservas y pagos:',
            'Tus reseñas:',
            'Tus PQRS:',
            'Tu solicitud de parqueadero:',
            'Tus invitaciones a administrar un parqueadero:',
            'Los correos de PARKEA:',
        ]);
        expect(within(kinds).getByText(/Tu solicitud de parqueadero:/).closest('li')).toHaveTextContent(
            'el horario y, si los pones, su teléfono, el NIT o RUT y una foto',
        );
        expect(within(kinds).getByText(/Tus vehículos:/).closest('li')).toHaveTextContent('el serial del marco de una bicicleta');
        expect(within(kinds).getByText(/Los correos de PARKEA:/).closest('li')).toHaveTextContent(
            'si tu solicitud de parqueadero fue aprobada o rechazada (con el motivo), para avisarte si te invitan a administrar un parqueadero y para enviarte la respuesta a tus PQRS',
        );
    });

    test('version 2.0 says who sees the data, and what an administrator of a parking lot can do with them', () => {
        // Act
        render(<MemoryRouter><Terms /></MemoryRouter>);

        // Assert
        const who = screen.getByRole('heading', { name: 'Quién ve tus datos' }).nextElementSibling;
        expect([...who.querySelectorAll('strong')].map((name) => name.textContent)).toEqual([
            'El super administrador de PARKEA',
            'El administrador de un parqueadero',
            'Cualquier persona,',
            'El equipo de desarrollo',
        ]);
        const zoneAdmin = within(who).getByText('El administrador de un parqueadero').closest('li');
        expect(zoneAdmin).toHaveTextContent('tu nombre corto (tu primer nombre y la inicial de tu apellido, como «Laura M.»), tu teléfono y la placa');
        expect(zoneAdmin).toHaveTextContent('No ve tu nombre completo, tu correo ni tu documento.');
        expect(within(who).getByText('El super administrador de PARKEA').closest('li')).toHaveTextContent(
            'los últimos pagos en su panel (con la reserva, el parqueadero y el nombre de quien reservó)',
        );
        expect(within(who).getByText('Cualquier persona,').closest('li')).toHaveTextContent('sus reseñas visibles con el nombre corto');
        expect(screen.getByText(/Al aceptar estos términos te comprometes a no copiarlos/)).toHaveTextContent(
            'no compartirlos y no usarlos para publicidad ni para nada más',
        );
        const published = screen.getByText(/El teléfono y la foto del parqueadero son públicos/);
        expect(published).toHaveTextContent('el teléfono empieza con el de tu cuenta (o con el de la solicitud rechazada que reenvías)');
        expect(published).toHaveTextContent('El super administrador también puede cambiar o quitar el teléfono, y quitar la foto.');
    });

    test('version 2.0 says how long each new kind of data stays, and what it adds', () => {
        // Act
        render(<MemoryRouter><Terms /></MemoryRouter>);

        // Assert
        const times = screen.getByText(/con estas diferencias:/).nextElementSibling;
        expect(within(times).getAllByRole('listitem').map((item) => item.textContent.split(' ').slice(0, 4).join(' '))).toEqual([
            'Cada versión de estos',
            'La foto de una',
            'El teléfono y la',
            'Una reseña queda mientras',
            'Una invitación a administrar',
        ]);
        expect(screen.getByText(/Si pides que borremos tus datos/)).toHaveTextContent(
            'también tus solicitudes de parqueadero, tus reseñas, tus PQRS y tus invitaciones, salvo',
        );
        // #488: a PQRS needs the current terms accepted, so revoking without
        // accepting them is done by email
        expect(screen.getByText(/también puedes hacer tu consulta o tu reclamo con una PQRS/)).toHaveTextContent(
            'la atendemos igual y con los mismos plazos. Si no quieres aceptarlos y quieres revocar tu autorización o que borremos tus datos, escríbenos a ' + CONTACT_EMAIL,
        );
        expect(screen.getByText(/no tiene dirección ni teléfono propios/)).toHaveTextContent(
            'Puedes escribirnos al correo ' + CONTACT_EMAIL + ', donde el equipo de desarrollo del proyecto atiende las solicitudes, o enviarnos una PQRS desde tu cuenta si ya aceptaste estos términos.',
        );
        expect(screen.getByText(/Si pides que borremos tus datos/)).toHaveTextContent(
            'y la prueba de las versiones de estos términos que aceptaste (artículo 17 de la Ley 1581)',
        );
        expect(within(screen.getByText('La versión 2.0 agrega:').nextElementSibling).getAllByRole('listitem')).toHaveLength(8);
        expect(screen.getByText(/Tu nombre y tu teléfono los puedes cambiar/)).toHaveTextContent(
            'Para todo lo demás, escríbenos o envíanos una PQRS, como explicamos abajo.',
        );
    });
});

describe('The terms 2.0 and the invitations to administer a parking lot (#565)', () => {
    // #494: only invitations to registered accounts are saved, the inviter
    // never learns whether the email has an account, the other administrators
    // see a short name and never an email, and the super admin sees them all
    test('say what is saved of an invitation and what for', () => {
        // Act
        render(<MemoryRouter><Terms /></MemoryRouter>);

        // Assert
        const kinds = screen.getByRole('heading', { name: 'Qué datos recogemos y para qué' }).nextElementSibling;
        const invitations = within(kinds).getByText('Tus invitaciones a administrar un parqueadero:').closest('li');
        expect(invitations).toHaveTextContent(
            'el parqueadero, quién te invitó, las fechas, tu respuesta y, si te invitó su administrador, si el super administrador la aprobó o la rechazó.',
        );
        expect(invitations).toHaveTextContent(
            'solo guardamos la invitación si el correo es de una cuenta de PARKEA, y a quien invita nunca le decimos si lo es.',
        );
    });

    test('say who sees an invitation and the name of whoever sent or accepted it', () => {
        // Act
        render(<MemoryRouter><Terms /></MemoryRouter>);

        // Assert
        const who = screen.getByRole('heading', { name: 'Quién ve tus datos' }).nextElementSibling;
        expect(within(who).getByText('El super administrador de PARKEA').closest('li')).toHaveTextContent(
            'su foto, las invitaciones a administrar los parqueaderos, las PQRS',
        );
        expect(within(who).getByText('El administrador de un parqueadero').closest('li')).toHaveTextContent(
            'Si aceptas una invitación a administrar su parqueadero, ve tu nombre corto y el día en que la aceptaste, pero no tu correo.',
        );
        expect(screen.getByText(/Si invitas a alguien a administrar tu parqueadero/)).toHaveTextContent(
            'esa persona ve tu nombre corto en la invitación y en el correo que le llega. Los demás administradores de tu parqueadero ven tu nombre corto y desde qué día lo administras, pero no tu correo.',
        );
        expect(within(who).getByText('El super administrador de PARKEA').closest('li')).toHaveTextContent(
            'el registro de los cambios que hacen los administradores y de las respuestas a las invitaciones.',
        );
    });

    test('say how long an invitation stays, and list it among the changes', () => {
        // Act
        render(<MemoryRouter><Terms /></MemoryRouter>);

        // Assert
        expect(screen.getByText(/Una invitación a administrar un parqueadero queda/)).toHaveTextContent(
            'queda mientras tu cuenta exista, también después de responderla o de que venza, como registro de quién administra cada parqueadero.',
        );
        expect(within(screen.getByText('La versión 2.0 agrega:').nextElementSibling).getAllByRole('listitem').at(-1)).toHaveTextContent(
            'Las invitaciones a administrar un parqueadero y el correo que las avisa.',
        );
    });
});

describe('An account without the current terms sees them before anything else', () => {
    function CurrentPath() {
        const { pathname } = useLocation();
        return <output aria-label="Ruta actual">{pathname}</output>;
    }

    function renderAt(path, saved) {
        if (saved) {
            localStorage.setItem('token', 'token-1');
            localStorage.setItem('user', JSON.stringify(saved));
        }
        render(
            <MemoryRouter initialEntries={[path]}>
                <AuthProvider>
                    <Routes>
                        <Route element={<Layout />}>
                            <Route path="/" element={<h1>Inicio</h1>} />
                            <Route path="/vehicles" element={<h1>Mis vehículos</h1>} />
                            {/* Like "Mi perfil": a page that only reads GET /users/me */}
                            <Route path="/profile-like" element={<h1>Mis vehículos</h1>} />
                        </Route>
                    </Routes>
                    <CurrentPath />
                </AuthProvider>
            </MemoryRouter>,
        );
    }

    test('an account that accepted sees the page', async () => {
        // Act
        renderAt('/vehicles', { ...USER, termsAccepted: true });

        // Assert
        expect(await screen.findByRole('heading', { name: 'Mis vehículos' })).toBeInTheDocument();
        expect(getProfile).not.toHaveBeenCalled();
    });

    test('a session saved before the terms asks the API first, and an account that accepted sees the page', async () => {
        // Arrange
        let answer;
        getProfile.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));

        // Act
        renderAt('/profile-like', { ...USER });

        // Assert
        expect(await screen.findByText('Cargando…')).toHaveAttribute('role', 'status');
        expect(screen.queryByRole('heading', { name: 'Mis vehículos' })).toBeNull();
        await act(async () => answer({ data: { user: { termsAccepted: true } } }));
        expect(await screen.findByRole('heading', { name: 'Mis vehículos' })).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem('user')).termsAccepted).toBe(true);
    });

    test('a session saved before the terms whose account did not accept them gets the terms, not the page', async () => {
        // Arrange
        getProfile.mockResolvedValue({ data: { user: { documentType: 'CC', termsAccepted: false } } });

        // Act
        renderAt('/profile-like', { ...USER });

        // Assert
        expect(await screen.findByRole('heading', { name: 'Antes de seguir' })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Mis vehículos' })).toBeNull();
        expect(JSON.parse(localStorage.getItem('user')).termsAccepted).toBe(false);
    });

    test('if the API does not answer that question, the page opens and the next 403 brings the terms', async () => {
        // Arrange
        getProfile.mockRejectedValueOnce(new Error('Network Error'));

        // Act
        renderAt('/profile-like', { ...USER });

        // Assert
        expect(await screen.findByRole('heading', { name: 'Mis vehículos' })).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem('user'))).not.toHaveProperty('termsAccepted');
    });

    test('an account that did not accept sees the terms in place of the page, with the focus on their heading', async () => {
        // Arrange
        getProfile.mockResolvedValue({ data: { user: { documentType: 'CC' } } });

        // Act
        renderAt('/vehicles', { ...USER, termsAccepted: false });

        // Assert
        const heading = await screen.findByRole('heading', { level: 1, name: 'Antes de seguir' });
        expect(heading).toHaveFocus();
        expect(screen.queryByRole('heading', { name: 'Mis vehículos' })).toBeNull();
        expect(screen.getByRole('heading', { level: 2, name: 'Tus derechos' })).toBeInTheDocument();
        expect(await screen.findByRole('checkbox', { name: ADULT_TEXT })).not.toBeChecked();
        expect(screen.queryByRole('link', { name: /Leer los términos/ })).toBeNull();
    });

    // #488: the version it accepted before comes with the profile
    test.each([
        ['an account that accepted another version is told the terms changed', '1.0', true],
        ['an account that never accepted them is not told that', null, false],
    ])('%s', async (_, termsVersion, told) => {
        // Arrange
        getProfile.mockResolvedValue({ data: { user: { documentType: 'CC', termsVersion } } });

        // Act
        renderAt('/vehicles', { ...USER, termsAccepted: false });

        // Assert
        await screen.findByRole('checkbox', { name: ADULT_TEXT });
        const intro = screen.getByText(/Para usar PARKEA necesitamos que leas y aceptes/);
        if (told) {
            expect(intro).toHaveTextContent('Los actualizamos desde la última vez que los aceptaste: lo nuevo está al final, en «Cambios en estos términos».');
        } else {
            expect(intro).not.toHaveTextContent('Los actualizamos');
        }
    });

    test('accepting sends the version and opens the page that was asked for', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        getProfile.mockResolvedValue({ data: { user: { documentType: 'CC' } } });
        acceptTerms.mockResolvedValue({ data: { termsAccepted: true } });
        renderAt('/vehicles', { ...USER, termsAccepted: false });

        // Act
        await user.click(await screen.findByRole('checkbox', { name: ADULT_TEXT }));
        await user.click(screen.getByRole('button', { name: 'Aceptar' }));

        // Assert
        expect(await screen.findByRole('heading', { name: 'Mis vehículos' })).toBeInTheDocument();
        expect(acceptTerms).toHaveBeenCalledWith({ termsVersion: TERMS_VERSION });
        expect(JSON.parse(localStorage.getItem('user')).termsAccepted).toBe(true);
    });

    test('without the checkbox nothing is sent', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        getProfile.mockResolvedValue({ data: { user: { documentType: 'CC' } } });
        renderAt('/vehicles', { ...USER, termsAccepted: false });
        await screen.findByRole('checkbox', { name: ADULT_TEXT });

        // Act
        await user.click(screen.getByRole('button', { name: 'Aceptar' }));

        // Assert
        expect(acceptTerms).not.toHaveBeenCalled();
        expect(screen.getByText(TERMS_CONSENT_MESSAGES.acceptTerms)).toBeInTheDocument();
    });

    test('an account with TI also declares the authorization of the legal representative', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        getProfile.mockResolvedValue({ data: { user: { documentType: 'TI' } } });
        acceptTerms.mockResolvedValue({ data: { termsAccepted: true } });
        renderAt('/vehicles', { ...USER, termsAccepted: false });

        // Act
        await user.click(await screen.findByRole('checkbox', { name: MINOR_TEXT }));
        await user.click(screen.getByRole('button', { name: 'Aceptar' }));
        expect(acceptTerms).not.toHaveBeenCalled();
        expect(screen.getByText(TERMS_CONSENT_MESSAGES.guardianConsent)).toBeInTheDocument();
        await user.click(checkbox(GUARDIAN_TEXT));
        await user.click(screen.getByRole('button', { name: 'Aceptar' }));

        // Assert
        expect(acceptTerms).toHaveBeenCalledWith({ termsVersion: TERMS_VERSION, guardianConsent: true });
        expect(await screen.findByRole('heading', { name: 'Mis vehículos' })).toBeInTheDocument();
    });

    test('nothing is sent until the account is loaded', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        getProfile.mockReturnValue(new Promise(() => {}));
        renderAt('/vehicles', { ...USER, termsAccepted: false });

        // Act
        const accept = await screen.findByRole('button', { name: 'Aceptar' });
        await user.click(accept);

        // Assert
        expect(screen.getByText('Cargando…')).toHaveAttribute('role', 'status');
        expect(accept).toHaveAttribute('aria-disabled', 'true');
        expect(acceptTerms).not.toHaveBeenCalled();
    });

    test('if the account cannot be loaded, it says so and can try again', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        getProfile.mockRejectedValueOnce({ response: { data: { code: 'INTERNAL_ERROR' } } });
        getProfile.mockResolvedValueOnce({ data: { user: { documentType: 'CC' } } });
        renderAt('/vehicles', { ...USER, termsAccepted: false });

        // Act
        expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar tu cuenta. Intenta de nuevo.');
        await user.click(screen.getByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(await screen.findByRole('checkbox', { name: ADULT_TEXT })).toBeInTheDocument();
        expect(getProfile).toHaveBeenCalledTimes(2);
    });

    test('an error of the API keeps the terms, with the message', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        getProfile.mockResolvedValue({ data: { user: { documentType: 'CC' } } });
        acceptTerms.mockRejectedValue({ response: { status: 409, data: { code: 'TERMS_VERSION_OUTDATED' } } });
        renderAt('/vehicles', { ...USER, termsAccepted: false });

        // Act
        await user.click(await screen.findByRole('checkbox', { name: ADULT_TEXT }));
        await user.click(screen.getByRole('button', { name: 'Aceptar' }));

        // Assert
        expect(await screen.findByText('Los términos cambiaron. Recarga la página para leer la versión nueva y aceptarla')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Antes de seguir' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Aceptar' })).not.toHaveAttribute('aria-disabled');
    });

    test('a late answer of another account never marks this one as accepted', async () => {
        // Arrange: account A accepts, and its answer is late
        const user = userEvent.setup({ delay: null });
        getProfile.mockResolvedValue({ data: { user: { documentType: 'CC' } } });
        let answer;
        acceptTerms.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        renderAt('/vehicles', { ...USER, termsAccepted: false });
        await user.click(await screen.findByRole('checkbox', { name: ADULT_TEXT }));
        await user.click(screen.getByRole('button', { name: 'Aceptar' }));

        // Act: another tab signs in with account B, which did not accept either
        const other = { ...USER, id: 'user-2', fullName: 'Pedro Ruiz', termsAccepted: false };
        act(() => {
            localStorage.setItem('token', 'token-2');
            localStorage.setItem('user', JSON.stringify(other));
            window.dispatchEvent(new StorageEvent('storage', { key: 'user', storageArea: localStorage }));
        });
        await act(async () => answer({ data: { termsAccepted: true } }));

        // Assert: B still has to accept, with its own unchecked box
        expect(screen.getByRole('heading', { name: 'Antes de seguir' })).toBeInTheDocument();
        expect(await screen.findByRole('checkbox', { name: ADULT_TEXT })).not.toBeChecked();
        expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({ id: 'user-2', termsAccepted: false });
    });

    test('"Cerrar sesión" signs out and goes to the home', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        getProfile.mockResolvedValue({ data: { user: { documentType: 'CC' } } });
        renderAt('/vehicles', { ...USER, termsAccepted: false });
        const gate = (await screen.findByRole('heading', { name: 'Antes de seguir' })).parentElement;

        // Act
        await user.click(within(gate).getByRole('button', { name: 'Cerrar sesión' }));

        // Assert
        expect(await screen.findByRole('heading', { name: 'Inicio' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Ruta actual' })).toHaveTextContent('/');
        expect(localStorage.getItem('token')).toBeNull();
        expect(acceptTerms).not.toHaveBeenCalled();
    });

    test('when the API says the terms are missing, the page gives way to them and the session stays', async () => {
        // Arrange
        getProfile.mockResolvedValue({ data: { user: { documentType: 'CC' } } });
        renderAt('/vehicles', { ...USER, termsAccepted: true });
        await screen.findByRole('heading', { name: 'Mis vehículos' });

        // Act
        act(() => {
            window.dispatchEvent(new Event(TERMS_REQUIRED_EVENT));
        });

        // Assert
        expect(await screen.findByRole('heading', { name: 'Antes de seguir' })).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem('user')).termsAccepted).toBe(false);
        expect(localStorage.getItem('token')).toBe('token-1');
    });

    test('a visitor is never shown the terms by that event', async () => {
        // Arrange
        renderAt('/');
        await screen.findByRole('heading', { name: 'Inicio' });

        // Act
        act(() => {
            window.dispatchEvent(new Event(TERMS_REQUIRED_EVENT));
        });

        // Assert
        expect(screen.queryByRole('heading', { name: 'Antes de seguir' })).toBeNull();
        expect(localStorage.getItem('user')).toBeNull();
    });
});

describe('api.js and TERMS_NOT_ACCEPTED', () => {
    const realAdapter = api.defaults.adapter;
    let heard;
    const listen = () => {
        heard += 1;
    };

    beforeEach(() => {
        heard = 0;
        window.addEventListener(TERMS_REQUIRED_EVENT, listen);
        api.defaults.adapter = (config) =>
            Promise.reject(Object.assign(new Error('403'), { config, response: { status: 403, data: { code: 'TERMS_NOT_ACCEPTED' } } }));
    });

    afterEach(() => {
        window.removeEventListener(TERMS_REQUIRED_EVENT, listen);
        api.defaults.adapter = realAdapter;
    });

    test('with a session it asks for the terms and keeps the session', async () => {
        // Arrange
        localStorage.setItem('token', 'token-1');
        localStorage.setItem('user', JSON.stringify(USER));

        // Act
        await expect(api.get('/vehicles')).rejects.toBeDefined();

        // Assert
        expect(heard).toBe(1);
        expect(localStorage.getItem('token')).toBe('token-1');
    });

    test('without a session it does nothing', async () => {
        // Act
        await expect(api.get('/vehicles')).rejects.toBeDefined();

        // Assert
        expect(heard).toBe(0);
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
