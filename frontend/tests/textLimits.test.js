import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import RegisterVehicle from '../src/pages/RegisterVehicle';
import EditVehicle from '../src/pages/EditVehicle';
import Register from '../src/pages/Register';
import Profile from '../src/pages/Profile';
import ResetPassword from '../src/pages/ResetPassword';
import { AuthProvider } from '../src/context/AuthContext';
import { PASSWORD_MESSAGE } from '../src/utils/validators';
import { createVehicle, getVehicle, getVehicleBrands, updateVehicle } from '../src/services/vehicleService';
import { resetPassword } from '../src/services/authService';
import { getProfile, changePassword } from '../src/services/userService';
import { answerBrands, chooseType } from './helpers/vehicleBrands';

// The screens do not call the real API
jest.mock('../src/services/vehicleService', () => ({
    createVehicle: jest.fn(),
    getVehicle: jest.fn(),
    getVehicleBrands: jest.fn(),
    updateVehicle: jest.fn(),
}));
jest.mock('../src/services/authService');

beforeEach(() => {
    getVehicleBrands.mockImplementation(answerBrands);
});
jest.mock('../src/services/userService', () => ({
    getProfile: jest.fn(),
    updateProfile: jest.fn(),
    changePassword: jest.fn(),
}));

// #388: maxLength counts UTF-16 units, so an emoji (two units) or an accent
// written apart used two and the browser cut the text before the limit.
// userEvent.paste respects maxLength like the browser, so these tests fail if a
// field cuts the text. The description goes to a VARCHAR(255) and MySQL counts
// code points, so it is counted after NFC; the password is counted like isLength.
const CAR = '\u{1F697}'; // 🚗, two UTF-16 units
const ACCENT = 'a\u0301'; // á written apart, one letter after NFC
const HEART = '❤️'; // ❤️, a letter and its variation selector (two code points)
const DESCRIPTION_255 = `${CAR.repeat(100)}${ACCENT.repeat(5)}${'a'.repeat(150)}`;
const SENT_255 = DESCRIPTION_255.normalize('NFC');
const DESCRIPTION_256 = `${DESCRIPTION_255}b`;
// isLength counts 255, but MySQL counts 260 and answers "Data too long"
const HEARTS_260 = `${'a'.repeat(250)}${HEART.repeat(5)}`;
const PASSWORD_20 = `Aa1*${'\u{1F600}'.repeat(16)}`; // 😀
const PASSWORD_21 = `Aa1*${'b'.repeat(17)}`;
const LENGTH_MESSAGE = 'Usa máximo 255 caracteres.';

const field = (id) => document.getElementById(id);
const fill = (id, value) => fireEvent.change(field(id), { target: { value } });

async function paste(user, id, text) {
    await user.click(field(id));
    await user.paste(text);
}

beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
});

describe('The texts of the tests are counted like MySQL and the backend (#388)', () => {
    test.each([
        ['the description of 255', DESCRIPTION_255, 255, 360],
        ['the description of 256', DESCRIPTION_256, 256, 361],
        ['the description with hearts', HEARTS_260, 260, 260],
        ['the password of 20', PASSWORD_20, 20, 36],
    ])('%s has that many code points after NFC and its UTF-16 units', (_name, text, letters, units) => {
        // Assert
        expect([...text.normalize('NFC')]).toHaveLength(letters);
        expect(text).toHaveLength(units);
    });
});

describe('Register a vehicle: the visual description (#388)', () => {
    async function renderForm() {
        render(<MemoryRouter initialEntries={['/vehicles/new']}>
            <Routes>
                <Route path="/vehicles/new" element={<RegisterVehicle />} />
                <Route path="/vehicles" element={<p>Mis vehículos</p>} />
            </Routes>
        </MemoryRouter>);
        // #429: the type first, so the list of its brands arrives
        await chooseType('car');
        for (const [id, value] of Object.entries({ plate: 'ABC123', brand: 'Mazda', model: '3', color: 'Rojo' })) {
            fill(id, value);
        }
    }

    const submit = (user) => user.click(screen.getByRole('button', { name: 'Registrar vehículo' }));

    test('255 letters with emojis keep every letter and are sent', async () => {
        // Arrange
        createVehicle.mockResolvedValue({ data: { vehicle: { id: 'veh-1' } } });
        const user = userEvent.setup();
        await renderForm();

        // Act
        await paste(user, 'visualDescription', DESCRIPTION_255);
        const kept = field('visualDescription').value;
        await submit(user);

        // Assert: after saving, the form goes away
        expect(kept).toBe(DESCRIPTION_255);
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ visualDescription: SENT_255 }));
    });

    test('256 letters show the message under the field, take the focus and send nothing', async () => {
        // Arrange
        const user = userEvent.setup();
        await renderForm();

        // Act
        await paste(user, 'visualDescription', DESCRIPTION_256);
        await submit(user);

        // Assert
        expect(field('visualDescription')).toHaveValue(DESCRIPTION_256);
        expect(field('visualDescription-error')).toHaveTextContent(LENGTH_MESSAGE);
        expect(field('visualDescription')).toHaveAttribute('aria-invalid', 'true');
        expect(field('visualDescription')).toHaveAttribute('aria-describedby', 'visualDescription-error');
        expect(field('visualDescription')).toHaveFocus();
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('the spaces at the ends do not count, like in the backend', async () => {
        // Arrange
        createVehicle.mockResolvedValue({ data: { vehicle: { id: 'veh-1' } } });
        const user = userEvent.setup();
        await renderForm();

        // Act
        await paste(user, 'visualDescription', `  ${DESCRIPTION_255} `);
        await submit(user);

        // Assert
        expect(field('visualDescription-error')).toBeNull();
        expect(createVehicle).toHaveBeenCalledWith(expect.objectContaining({ visualDescription: SENT_255 }));
    });

    test('250 letters and five hearts show the message, because MySQL counts 260', async () => {
        // Arrange
        const user = userEvent.setup();
        await renderForm();

        // Act
        await paste(user, 'visualDescription', HEARTS_260);
        await submit(user);

        // Assert
        expect(field('visualDescription-error')).toHaveTextContent(LENGTH_MESSAGE);
        expect(createVehicle).not.toHaveBeenCalled();
    });
});

describe('Edit a vehicle: the visual description (#388)', () => {
    const VEHICLE = { id: 'veh-1', plate: 'ABC123', vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo', visualDescription: '' };

    async function openEdit() {
        getVehicle.mockResolvedValue({ data: { vehicle: VEHICLE } });
        render(<MemoryRouter initialEntries={['/vehicles/veh-1/edit']}>
            <Routes>
                <Route path="/vehicles/:id/edit" element={<EditVehicle />} />
                <Route path="/vehicles" element={<p>Mis vehículos</p>} />
            </Routes>
        </MemoryRouter>);
        await screen.findByRole('button', { name: 'Guardar cambios' });
    }

    const save = (user) => user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    test('255 letters with emojis keep every letter and are sent', async () => {
        // Arrange
        updateVehicle.mockResolvedValue({ data: { vehicle: VEHICLE } });
        const user = userEvent.setup();
        await openEdit();

        // Act
        await paste(user, 'visualDescription', DESCRIPTION_255);
        const kept = field('visualDescription').value;
        await save(user);

        // Assert: after saving, the form goes away
        expect(kept).toBe(DESCRIPTION_255);
        expect(updateVehicle).toHaveBeenCalledWith('veh-1', expect.objectContaining({ visualDescription: SENT_255 }));
    });

    test('256 letters show the message under the field, take the focus and send nothing', async () => {
        // Arrange
        const user = userEvent.setup();
        await openEdit();

        // Act
        await paste(user, 'visualDescription', DESCRIPTION_256);
        await save(user);

        // Assert
        expect(field('visualDescription')).toHaveValue(DESCRIPTION_256);
        expect(field('visualDescription-error')).toHaveTextContent(LENGTH_MESSAGE);
        expect(field('visualDescription')).toHaveAttribute('aria-invalid', 'true');
        expect(field('visualDescription')).toHaveAttribute('aria-describedby', 'visualDescription-error');
        expect(field('visualDescription')).toHaveFocus();
        expect(updateVehicle).not.toHaveBeenCalled();
    });

    test('the spaces at the ends do not count, like in the backend', async () => {
        // Arrange
        updateVehicle.mockResolvedValue({ data: { vehicle: VEHICLE } });
        const user = userEvent.setup();
        await openEdit();

        // Act
        await paste(user, 'visualDescription', `  ${DESCRIPTION_255} `);
        await save(user);

        // Assert
        expect(field('visualDescription-error')).toBeNull();
        expect(updateVehicle).toHaveBeenCalledWith('veh-1', expect.objectContaining({ visualDescription: SENT_255 }));
    });

    test('250 letters and five hearts show the message, because MySQL counts 260', async () => {
        // Arrange
        const user = userEvent.setup();
        await openEdit();

        // Act
        await paste(user, 'visualDescription', HEARTS_260);
        await save(user);

        // Assert
        expect(field('visualDescription-error')).toHaveTextContent(LENGTH_MESSAGE);
        expect(updateVehicle).not.toHaveBeenCalled();
    });
});

describe('The passwords are not cut by the form (#388)', () => {
    describe('Sign up', () => {
        const renderRegister = () => render(<MemoryRouter initialEntries={['/register']}>
            <AuthProvider><Register /></AuthProvider>
        </MemoryRouter>);
        const submit = (user) => user.click(screen.getByRole('button', { name: 'Crear cuenta' }));

        test('a password of 20 letters with emojis keeps every letter and passes the rule', async () => {
            // Arrange
            const user = userEvent.setup();
            renderRegister();

            // Act
            await paste(user, 'password', PASSWORD_20);
            await paste(user, 'confirmPassword', PASSWORD_20);
            await submit(user);

            // Assert
            expect(field('password')).toHaveValue(PASSWORD_20);
            expect(field('confirmPassword')).toHaveValue(PASSWORD_20);
            expect(field('password-error')).toBeNull();
            expect(field('confirmPassword-error')).toBeNull();
        });

        test('a password of 21 letters shows the message of the rule', async () => {
            // Arrange
            const user = userEvent.setup();
            renderRegister();

            // Act
            await paste(user, 'password', PASSWORD_21);
            await submit(user);

            // Assert
            expect(field('password')).toHaveValue(PASSWORD_21);
            expect(field('password-error')).toHaveTextContent(PASSWORD_MESSAGE);
        });
    });

    describe('Mi perfil', () => {
        const LAURA = { id: 'user-laura', fullName: 'Laura Gómez', email: 'laura@correo.test', phone: '3001234567', role: 'user' };

        async function renderProfile() {
            localStorage.setItem('token', 'old-token');
            localStorage.setItem('user', JSON.stringify(LAURA));
            getProfile.mockResolvedValue({ data: { user: LAURA } });
            render(<MemoryRouter><AuthProvider><Profile /></AuthProvider></MemoryRouter>);
            await screen.findByDisplayValue('Laura Gómez');
        }

        const submit = (user) => user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        test('a new password of 20 letters with emojis keeps every letter and is sent', async () => {
            // Arrange
            changePassword.mockResolvedValue({ data: { token: 'new-token' } });
            const user = userEvent.setup();
            await renderProfile();

            // Act
            await paste(user, 'currentPassword', 'Clave123*');
            await paste(user, 'newPassword', PASSWORD_20);
            await paste(user, 'confirmNewPassword', PASSWORD_20);
            const kept = field('newPassword').value;
            await submit(user);

            // Assert: after saving, the password fields are emptied
            expect(kept).toBe(PASSWORD_20);
            expect(changePassword).toHaveBeenCalledTimes(1);
            expect(JSON.stringify(changePassword.mock.calls[0])).toContain(JSON.stringify(PASSWORD_20));
        });

        test('a new password of 21 letters shows the message of the rule and sends nothing', async () => {
            // Arrange
            const user = userEvent.setup();
            await renderProfile();

            // Act
            await paste(user, 'currentPassword', 'Clave123*');
            await paste(user, 'newPassword', PASSWORD_21);
            await paste(user, 'confirmNewPassword', PASSWORD_21);
            await submit(user);

            // Assert
            expect(field('newPassword-error')).toHaveTextContent(PASSWORD_MESSAGE);
            expect(changePassword).not.toHaveBeenCalled();
        });
    });

    describe('Reset the password with the link', () => {
        const renderReset = () => render(
            <MemoryRouter initialEntries={[`/reset-password?token=${'a'.repeat(64)}`]}>
                <ResetPassword />
            </MemoryRouter>,
        );
        const submit = (user) => user.click(screen.getByRole('button', { name: 'Guardar nueva contraseña' }));

        test('a new password of 20 letters with emojis keeps every letter and is sent', async () => {
            // Arrange
            resetPassword.mockResolvedValue({ data: {} });
            const user = userEvent.setup();
            renderReset();

            // Act
            await paste(user, 'newPassword', PASSWORD_20);
            await paste(user, 'confirmNewPassword', PASSWORD_20);
            await submit(user);

            // Assert
            expect(resetPassword).toHaveBeenCalledTimes(1);
            expect(JSON.stringify(resetPassword.mock.calls[0])).toContain(JSON.stringify(PASSWORD_20));
        });

        test('a new password of 21 letters shows the message of the rule and sends nothing', async () => {
            // Arrange
            const user = userEvent.setup();
            renderReset();

            // Act
            await paste(user, 'newPassword', PASSWORD_21);
            await paste(user, 'confirmNewPassword', PASSWORD_21);
            await submit(user);

            // Assert
            expect(field('newPassword-error')).toHaveTextContent(PASSWORD_MESSAGE);
            expect(resetPassword).not.toHaveBeenCalled();
        });
    });
});
