import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Profile from '../src/pages/Profile';
import { AuthProvider } from '../src/context/AuthContext';
import { getProfile, updateProfile, changePassword } from '../src/services/userService';

// The screen does not call the real API
jest.mock('../src/services/userService', () => ({
    getProfile: jest.fn(),
    updateProfile: jest.fn(),
    changePassword: jest.fn(),
}));

const LAURA = { id: 'user-laura', fullName: 'Laura Gómez', email: 'laura@correo.test', phone: '3001234567', role: 'user' };

const renderProfile = () => render(
    <MemoryRouter>
        <AuthProvider>
            <Profile />
        </AuthProvider>
    </MemoryRouter>,
);

async function fillPasswords(user) {
    await user.click(document.getElementById('currentPassword'));
    await user.paste('Clave123*');
    await user.click(document.getElementById('newPassword'));
    await user.paste('Nueva123*');
    await user.click(document.getElementById('confirmNewPassword'));
    await user.paste('Nueva123*');
}

describe('Changing the password in the profile (#199)', () => {
    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('token', 'old-token');
        localStorage.setItem('user', JSON.stringify(LAURA));
        getProfile.mockReset().mockResolvedValue({ data: { user: LAURA } });
        updateProfile.mockReset();
        changePassword.mockReset();
    });

    test('keeps the session with the new token of the answer', async () => {
        // Arrange
        changePassword.mockResolvedValue({ data: { message: 'Password updated successfully', token: 'new-token' } });
        const user = userEvent.setup({ delay: null });
        renderProfile();
        await screen.findByDisplayValue('Laura Gómez');

        // Act
        await fillPasswords(user);
        await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        // Assert
        expect(await screen.findByText('Contraseña actualizada correctamente.')).toBeInTheDocument();
        expect(localStorage.getItem('token')).toBe('new-token');
        // The rest of the saved session is not touched
        expect(JSON.parse(localStorage.getItem('user'))).toEqual(LAURA);
    });

    test('the profile saved in the same click already goes with the new token', async () => {
        // Arrange: the token in the browser at the moment the profile is saved
        changePassword.mockResolvedValue({ data: { token: 'new-token' } });
        let tokenWhenProfileWasSaved;
        updateProfile.mockImplementation(async () => {
            tokenWhenProfileWasSaved = localStorage.getItem('token');
            return { data: { user: { ...LAURA, fullName: 'Laura Gómez Ríos' } } };
        });
        const user = userEvent.setup({ delay: null });
        renderProfile();
        await user.type(await screen.findByDisplayValue('Laura Gómez'), ' Ríos');

        // Act
        await fillPasswords(user);
        await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        // Assert
        expect(await screen.findByText('Contraseña actualizada correctamente.')).toBeInTheDocument();
        expect(tokenWhenProfileWasSaved).toBe('new-token');
    });

    test('a wrong current password keeps the token it had', async () => {
        // Arrange
        changePassword.mockRejectedValue({ response: { status: 401, data: { code: 'CURRENT_PASSWORD_INCORRECT' } } });
        const user = userEvent.setup({ delay: null });
        renderProfile();
        await screen.findByDisplayValue('Laura Gómez');

        // Act
        await fillPasswords(user);
        await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        // Assert
        expect(await screen.findByText('La contraseña actual es incorrecta')).toBeInTheDocument();
        expect(localStorage.getItem('token')).toBe('old-token');
    });
});

// #465: with a bigger text from 1024 px the panel keeps whole words, and a
// column of 1fr grew to a long email: its box went up to 302 px out of the card
describe('A long email in the profile (#465)', () => {
    const LONG_EMAIL = 'maria.fernanda.restrepo.villegas@correoinstitucional.edu.co';

    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('token', 'old-token');
        localStorage.setItem('user', JSON.stringify(LAURA));
        getProfile.mockReset().mockResolvedValue({ data: { user: { ...LAURA, email: LONG_EMAIL } } });
    });

    test('the columns of the card never grow with their content, and the email breaks inside its box', async () => {
        // Act
        renderProfile();

        // Assert
        const email = await screen.findByText(LONG_EMAIL);
        expect(email.closest('.grid')).toHaveClass('grid-cols-1', 'md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]');
        expect(email.closest('.grid')).not.toHaveClass('md:grid-cols-[auto_1fr_1fr]');
        expect(email).toHaveClass('wrap-anywhere');
    });
});
