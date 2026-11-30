import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ForgotPassword from '../src/pages/ForgotPassword';
import ResendVerification from '../src/pages/ResendVerification';
import CheckEmail from '../src/pages/CheckEmail';
import VerifyEmail from '../src/pages/VerifyEmail';
import { forgotPassword, resendVerification, verifyEmail } from '../src/services/authService';

// #385: when the API does not answer (no connection, the 60-second timeout of
// api.js or a page of the hosting), the three screens that send an email say
// so, and so does the link of the confirmation email. Any answer of the API
// still shows the same text as a success, so the screens never reveal whether
// an account exists (HU-07 AC-04, HU-30 AC-05).

jest.mock('../src/services/authService', () => ({
    forgotPassword: jest.fn(),
    resendVerification: jest.fn(),
    verifyEmail: jest.fn(),
}));

const NO_RESPONSE = 'El servidor no respondió. Intenta de nuevo en unos segundos';
// What axios rejects with when the 60 seconds pass: no response at all
const TIMED_OUT = { code: 'ECONNABORTED', message: 'timeout of 60000ms exceeded' };
const SERVER_ERROR = { response: { status: 500, data: { code: 'INTERNAL_ERROR' } } };
// What the hosting answers while the API is down or waking up: its own page,
// with no code of the API, so the request never reached PARKEA
const HOSTING_PAGE = { response: { status: 503, data: '<html><body>Service Unavailable</body></html>' } };

beforeEach(() => {
    forgotPassword.mockReset();
    resendVerification.mockReset();
    verifyEmail.mockReset();
});

async function sendForgotPassword() {
    const user = userEvent.setup();
    render(
        <MemoryRouter>
            <ForgotPassword />
        </MemoryRouter>,
    );
    await user.type(screen.getByLabelText('Correo electrónico'), 'laura@correo.test');
    await user.click(screen.getByRole('button', { name: 'Enviar enlace de recuperación' }));
}

async function sendResendVerification() {
    const user = userEvent.setup();
    render(
        <MemoryRouter>
            <ResendVerification />
        </MemoryRouter>,
    );
    await user.type(screen.getByLabelText('Correo electrónico'), 'laura@correo.test');
    await user.click(screen.getByRole('button', { name: 'Enviar nuevo enlace' }));
}

async function clickResendButton() {
    const user = userEvent.setup();
    render(
        <MemoryRouter initialEntries={[{ pathname: '/verify-email/sent', state: { email: 'laura@correo.test' } }]}>
            <CheckEmail />
        </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: 'Reenviar correo' }));
}

describe('"¿Olvidaste tu contraseña?"', () => {
    test.each([
        ['the timeout', TIMED_OUT],
        ['a page of the hosting', HOSTING_PAGE],
    ])('%s says the server did not answer, and not that the link was sent', async (name, error) => {
        // Arrange
        forgotPassword.mockRejectedValue(error);

        // Act
        await sendForgotPassword();

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(NO_RESPONSE);
        expect(screen.queryByText(/te hemos enviado un enlace/)).toBeNull();
    });

    test('an error of the server still shows the text of a success', async () => {
        // Arrange
        forgotPassword.mockRejectedValue(SERVER_ERROR);

        // Act
        await sendForgotPassword();

        // Assert
        expect(await screen.findByRole('status')).toHaveTextContent('te hemos enviado un enlace');
        expect(screen.queryByText(NO_RESPONSE)).toBeNull();
    });
});

describe('"Pedir un nuevo enlace de confirmación"', () => {
    test.each([
        ['the timeout', TIMED_OUT],
        ['a page of the hosting', HOSTING_PAGE],
    ])('%s says the server did not answer, and not that the link was sent', async (name, error) => {
        // Arrange
        resendVerification.mockRejectedValue(error);

        // Act
        await sendResendVerification();

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(NO_RESPONSE);
        expect(screen.queryByText(/Si la cuenta aún no está confirmada/)).toBeNull();
    });

    test('an error of the server still shows the text of a success', async () => {
        // Arrange
        resendVerification.mockRejectedValue(SERVER_ERROR);

        // Act
        await sendResendVerification();

        // Assert
        expect(await screen.findByRole('status')).toHaveTextContent('Si la cuenta aún no está confirmada');
        expect(screen.queryByText(NO_RESPONSE)).toBeNull();
    });
});

describe('"Reenviar correo" after signing up', () => {
    test.each([
        ['the timeout', TIMED_OUT],
        ['a page of the hosting', HOSTING_PAGE],
    ])('%s says the server did not answer, and not that the link was sent', async (name, error) => {
        // Arrange
        resendVerification.mockRejectedValue(error);

        // Act
        await clickResendButton();

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(NO_RESPONSE);
        expect(screen.queryByText(/te enviamos un nuevo enlace/i)).toBeNull();
    });

    test('an error of the server still shows the text of a success', async () => {
        // Arrange
        resendVerification.mockRejectedValue(SERVER_ERROR);

        // Act
        await clickResendButton();

        // Assert
        expect(await screen.findByText(/te enviamos un nuevo enlace/i)).toBeInTheDocument();
        expect(screen.queryByText(NO_RESPONSE)).toBeNull();
    });
});

describe('"Confirmar correo" (the link of the email)', () => {
    test('with no answer of the API it says so and lets the person try again', async () => {
        // Arrange
        verifyEmail.mockRejectedValueOnce(TIMED_OUT).mockResolvedValueOnce({ data: {} });
        const user = userEvent.setup();
        render(
            <MemoryRouter initialEntries={[`/verify-email?token=${'a'.repeat(64)}`]}>
                <VerifyEmail />
            </MemoryRouter>,
        );

        // Act
        expect(await screen.findByRole('alert')).toHaveTextContent(NO_RESPONSE);
        await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

        // Assert
        expect(await screen.findByRole('heading', { name: 'Correo confirmado' })).toBeInTheDocument();
        expect(verifyEmail).toHaveBeenCalledTimes(2);
    });
});
