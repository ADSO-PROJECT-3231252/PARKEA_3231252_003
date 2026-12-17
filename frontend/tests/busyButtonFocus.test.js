import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import RegisterVehicle from '../src/pages/RegisterVehicle';
import EditVehicle from '../src/pages/EditVehicle';
import VehicleList from '../src/pages/VehicleList';
import CreateZone from '../src/pages/CreateZone';
import EditZone from '../src/pages/EditZone';
import ReserveSpot from '../src/pages/ReserveSpot';
import Profile from '../src/pages/Profile';
import ResendVerification from '../src/pages/ResendVerification';
import ResendEmailButton from '../src/components/ResendEmailButton';
import { AuthProvider } from '../src/context/AuthContext';
import {
    createVehicle,
    getVehicle,
    getVehicleBrands,
    getVehicles,
    setDefaultVehicle,
    updateVehicle,
} from '../src/services/vehicleService';
import { createZone, getAllZones, getZone, updateZone } from '../src/services/zoneService';
import { createReservation, hasPendingBalance } from '../src/services/reservationService';
import { getProfile, updateProfile } from '../src/services/userService';
import { resendVerification } from '../src/services/authService';
import { answerBrands, chooseType } from './helpers/vehicleBrands';

// The screens do not call the real API
jest.mock('../src/services/vehicleService', () => ({
    createVehicle: jest.fn(),
    getVehicle: jest.fn(),
    getVehicleBrands: jest.fn(),
    getVehicles: jest.fn(),
    updateVehicle: jest.fn(),
    setDefaultVehicle: jest.fn(),
    deleteVehicle: jest.fn(),
}));
// #375: the free spots for the chosen hours never answer here
jest.mock('../src/services/zoneService', () => ({
    getZone: jest.fn(),
    getAllZones: jest.fn(),
    createZone: jest.fn(),
    updateZone: jest.fn(),
    toggleZone: jest.fn(),
    getAvailabilityForHours: jest.fn(() => new Promise(() => {})),
}));
jest.mock('../src/services/reservationService', () => ({
    createReservation: jest.fn(),
    hasPendingBalance: jest.fn(),
}));
jest.mock('../src/services/userService', () => ({
    getProfile: jest.fn(),
    updateProfile: jest.fn(),
    changePassword: jest.fn(),
}));
jest.mock('../src/services/authService', () => ({ resendVerification: jest.fn() }));
// #491: the reviews of the zone are not part of these tests
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn(() => new Promise(() => {})) }));

// #412: Chrome moves the focus to <body> when the focused button becomes
// disabled. While these buttons wait for the API they are aria-disabled
// instead, so they keep the focus, and a second Enter or click sends nothing.

const HOUR = 60 * 60 * 1000;
const apiError = (status, code) => ({ response: { status, data: { code } } });

// A request that answers when the test says so, to look at the button while it waits
function answerLater(mock) {
    let settle;
    mock.mockReturnValue(new Promise((resolve, reject) => {
        settle = { resolve, reject };
    }));
    return {
        resolve: (value) => act(async () => settle.resolve(value)),
        reject: (error) => act(async () => settle.reject(error)),
    };
}

// Focuses the button and sends with Enter twice, the second time while it waits
async function sendTwice(user, button) {
    button.focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');
}

// It waits aria-disabled, never disabled, so the browser does not take the focus away
function expectWaiting(button) {
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    expect(button).toHaveFocus();
}

beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    getVehicleBrands.mockImplementation(answerBrands);
});

describe('Vehicle forms (#412)', () => {
    test('"Registrar vehículo" keeps the focus while it waits, and then the error gets it (#390)', async () => {
        // Arrange
        const answer = answerLater(createVehicle);
        const user = userEvent.setup({ delay: null });
        render(<MemoryRouter initialEntries={['/vehicles/new']}>
            <Routes>
                <Route path="/vehicles/new" element={<RegisterVehicle />} />
            </Routes>
        </MemoryRouter>);
        await chooseType('car');
        const values = { plate: 'ABC123', brand: 'Mazda', model: '3', color: 'Rojo' };
        for (const [id, value] of Object.entries(values)) fireEvent.change(document.getElementById(id), { target: { value } });
        const button = screen.getByRole('button', { name: 'Registrar vehículo' });

        // Act
        await sendTwice(user, button);

        // Assert
        expect(createVehicle).toHaveBeenCalledTimes(1);
        expectWaiting(button);

        // Act
        await answer.reject(apiError(500, 'INTERNAL_ERROR'));

        // Assert
        expect(await screen.findByRole('alert')).toHaveFocus();
        expect(button).not.toHaveAttribute('aria-disabled');
    });

    test('"Guardar cambios" of a vehicle keeps the focus while it waits', async () => {
        // Arrange
        getVehicle.mockResolvedValue({ data: { vehicle: { id: 'veh-1', plate: 'ABC123', vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo', visualDescription: '' } } });
        const answer = answerLater(updateVehicle);
        const user = userEvent.setup({ delay: null });
        render(<MemoryRouter initialEntries={['/vehicles/veh-1/edit']}>
            <Routes>
                <Route path="/vehicles/:id/edit" element={<EditVehicle />} />
            </Routes>
        </MemoryRouter>);
        const button = await screen.findByRole('button', { name: 'Guardar cambios' });

        // Act
        await sendTwice(user, button);

        // Assert
        expect(updateVehicle).toHaveBeenCalledTimes(1);
        expectWaiting(button);

        // Act
        await answer.reject(apiError(500, 'INTERNAL_ERROR'));

        // Assert
        expect(await screen.findByRole('alert')).toHaveFocus();
    });
});

describe('Zone forms (#412)', () => {
    test('"Guardar zona" keeps the focus while it waits', async () => {
        // Arrange
        const answer = answerLater(createZone);
        const user = userEvent.setup({ delay: null });
        render(<MemoryRouter initialEntries={['/admin/zones/new']}>
            <Routes>
                <Route path="/admin/zones/new" element={<CreateZone />} />
            </Routes>
        </MemoryRouter>);
        await user.click(screen.getByLabelText(/Nombre de la zona/));
        await user.paste('Centro');
        await user.click(screen.getByLabelText(/Dirección/));
        await user.paste('Calle 1 # 2-3');
        fireEvent.change(screen.getByLabelText(/^Latitud/), { target: { value: '4.81' } });
        fireEvent.change(screen.getByLabelText(/^Longitud/), { target: { value: '-75.69' } });
        await user.click(screen.getByRole('radio', { name: /Abierta 24 horas/ }));
        await user.click(screen.getByRole('checkbox', { name: 'Carro' }));
        await user.type(screen.getByLabelText(/^Cupos de carros/), '20');
        await user.type(screen.getByLabelText(/^Tarifa por hora de carros/), '3000');
        const button = screen.getByRole('button', { name: 'Guardar zona' });

        // Act
        await sendTwice(user, button);

        // Assert
        expect(createZone).toHaveBeenCalledTimes(1);
        expectWaiting(button);

        // Act
        await answer.reject(apiError(500, 'INTERNAL_ERROR'));

        // Assert: the error of the zone form gets the focus (HU-20)
        expect(await screen.findByText('Ocurrió un error inesperado. Intenta de nuevo')).toHaveFocus();
    });

    test('"Guardar cambios" of a zone keeps the focus, and the status button does nothing while it saves', async () => {
        // Arrange
        const zone = {
            id: 'zone-1',
            name: 'Centro',
            address: 'Calle 1 # 2-3',
            latitude: '4.8100000',
            longitude: '-75.6900000',
            isActive: true,
            open24h: true,
            schedule: [],
            totalSlots: 30,
            availableSlots: 30,
            vehicleTypes: [{ vehicleType: 'car', totalSlots: 30, availableSlots: 30, hourlyRate: 2000 }],
        };
        getZone.mockResolvedValue({ data: { zone } });
        getAllZones.mockResolvedValue({ data: { zones: [{ ...zone, activeReservations: 0, vehicleTypes: [{ vehicleType: 'car', totalSlots: 30, availableSlots: 30, hourlyRate: 2000, isAccepting: true, spotsInUse: 0, openReservations: 0 }] }] } });
        answerLater(updateZone);
        const user = userEvent.setup({ delay: null });
        render(<MemoryRouter initialEntries={['/admin/zones/zone-1/edit']}>
            <Routes>
                <Route path="/admin/zones/:id/edit" element={<EditZone />} />
            </Routes>
        </MemoryRouter>);
        const button = await screen.findByRole('button', { name: 'Guardar cambios' });

        // Act
        await sendTwice(user, button);

        // Assert
        expect(updateZone).toHaveBeenCalledTimes(1);
        expectWaiting(button);

        // Act: the status button while the form is saved
        const status = screen.getByRole('button', { name: 'Desactivar zona' });
        await user.click(status);

        // Assert
        expect(status).toHaveAttribute('aria-disabled', 'true');
        expect(status).not.toBeDisabled();
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
});

describe('"Reservar cupo" (#412)', () => {
    test('keeps the focus while it waits and after an error of the API', async () => {
        // Arrange: a zone open 24 hours, from 10 to 12 tomorrow
        getZone.mockResolvedValue({ data: { zone: {
            id: 'z1',
            name: 'Centro',
            address: 'Calle 1',
            totalSlots: 10,
            availableSlots: 10,
            vehicleTypes: [{ vehicleType: 'car', totalSlots: 10, availableSlots: 10, hourlyRate: 2000 }],
            isActive: true,
            open24h: true,
            schedule: [],
        } } });
        getVehicles.mockResolvedValue({ data: { vehicles: [{ id: 'v1', plate: 'ABC123', vehicleType: 'car', brand: 'Kia', model: 'Rio', color: 'Rojo', isDefault: true }] } });
        hasPendingBalance.mockResolvedValue(false);
        const answer = answerLater(createReservation);
        const user = userEvent.setup({ delay: null });
        render(<MemoryRouter initialEntries={['/reserve/z1']}>
            <Routes>
                <Route path="/reserve/:zoneId" element={<ReserveSpot />} />
            </Routes>
        </MemoryRouter>);
        await screen.findByRole('heading', { name: 'Reservar cupo' });
        const tomorrowAt = (hours) => {
            const date = new Date(Date.now() + 24 * HOUR);
            date.setHours(hours, 0, 0, 0);
            return date;
        };
        const pad = (n) => String(n).padStart(2, '0');
        const type = (prefix, date) => {
            fireEvent.change(document.getElementById(`${prefix}Date`), { target: { value: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` } });
            fireEvent.change(document.getElementById(`${prefix}Time`), { target: { value: `${pad(date.getHours())}:00` } });
        };
        type('start', tomorrowAt(10));
        type('end', tomorrowAt(12));
        const button = screen.getByRole('button', { name: 'Reservar cupo' });

        // Act
        await sendTwice(user, button);

        // Assert
        expect(createReservation).toHaveBeenCalledTimes(1);
        expectWaiting(button);

        // Act
        await answer.reject(apiError(409, 'NO_SPOTS_AVAILABLE'));

        // Assert
        expect(button).toHaveFocus();
        expect(button).not.toHaveAttribute('aria-disabled');
    });
});

describe('"Mi perfil" (#412)', () => {
    test('"Guardar cambios" keeps the focus after a successful save, and sends nothing without changes', async () => {
        // Arrange
        const laura = { id: 'user-laura', fullName: 'Laura Gómez', email: 'laura@correo.test', phone: '3001234567', role: 'user' };
        localStorage.setItem('token', 'test-token');
        localStorage.setItem('user', JSON.stringify(laura));
        getProfile.mockResolvedValue({ data: { user: laura } });
        const answer = answerLater(updateProfile);
        const user = userEvent.setup({ delay: null });
        render(<MemoryRouter initialEntries={['/profile']}><AuthProvider><Profile /></AuthProvider></MemoryRouter>);
        const name = await screen.findByLabelText(/Nombre completo/);
        await user.clear(name);
        await user.type(name, 'Laura Gómez Ruiz');
        const button = screen.getByRole('button', { name: 'Guardar cambios' });

        // Act
        await sendTwice(user, button);

        // Assert
        expect(updateProfile).toHaveBeenCalledTimes(1);
        expectWaiting(button);

        // Act
        await answer.resolve({ data: { user: { ...laura, fullName: 'Laura Gómez Ruiz' } } });

        // Assert: nothing left to save, and the button still has the focus
        expect(screen.getByText('Perfil actualizado correctamente.')).toBeInTheDocument();
        expect(button).toHaveAttribute('aria-disabled', 'true');
        expect(button).not.toBeDisabled();
        expect(button).toHaveFocus();

        // Act: Enter without changes
        await user.keyboard('{Enter}');

        // Assert: nothing is sent, and the message of the save stays
        expect(updateProfile).toHaveBeenCalledTimes(1);
        expect(screen.getByText('Perfil actualizado correctamente.')).toBeInTheDocument();
    });
});

describe('A new confirmation link (#412)', () => {
    test('"Enviar nuevo enlace" keeps the focus while it waits, and the message gets it', async () => {
        // Arrange
        const answer = answerLater(resendVerification);
        const user = userEvent.setup({ delay: null });
        render(<MemoryRouter><ResendVerification /></MemoryRouter>);
        await user.click(document.getElementById('email'));
        await user.paste('laura@correo.test');
        const button = screen.getByRole('button', { name: 'Enviar nuevo enlace' });

        // Act
        await sendTwice(user, button);

        // Assert
        expect(resendVerification).toHaveBeenCalledTimes(1);
        expectWaiting(button);

        // Act: the form is replaced by the message
        await answer.resolve({ data: {} });

        // Assert
        expect(screen.getByRole('status')).toHaveFocus();
    });

    test('"Reenviar correo" keeps the focus while it waits and after the answer', async () => {
        // Arrange
        const answer = answerLater(resendVerification);
        const user = userEvent.setup({ delay: null });
        render(<ResendEmailButton email="laura@correo.test" />);
        const button = screen.getByRole('button', { name: 'Reenviar correo' });

        // Act
        await sendTwice(user, button);

        // Assert: the name changes while it waits
        expect(resendVerification).toHaveBeenCalledTimes(1);
        expectWaiting(screen.getByRole('button', { name: 'Enviando...' }));

        // Act
        await answer.reject(apiError(429, 'TOO_MANY_REQUESTS'));

        // Assert
        expect(button).toHaveFocus();
        expect(button).not.toHaveAttribute('aria-disabled');
    });
});

describe('"Marcar como predeterminado" (#412)', () => {
    const RIO = { id: 7, plate: 'ABC123', brand: 'Kia', model: 'Rio', color: 'Rojo', vehicleType: 'car', isDefault: true };
    const LOGAN = { id: 8, plate: 'XYZ987', brand: 'Renault', model: 'Logan', color: 'Blanco', vehicleType: 'car', isDefault: false };

    async function markLogan(user) {
        render(<MemoryRouter initialEntries={['/vehicles']}><VehicleList /></MemoryRouter>);
        const button = await screen.findByRole('button', { name: /^Marcar como predeterminado: .*XYZ987/i });
        await sendTwice(user, button);
        return button;
    }

    test('keeps the focus while it waits, and then the badge of the new default vehicle gets it', async () => {
        // Arrange
        getVehicles
            .mockResolvedValueOnce({ data: { vehicles: [RIO, LOGAN] } })
            .mockResolvedValue({ data: { vehicles: [{ ...LOGAN, isDefault: true }, { ...RIO, isDefault: false }] } });
        const answer = answerLater(setDefaultVehicle);
        const user = userEvent.setup({ delay: null });

        // Act
        const button = await markLogan(user);

        // Assert
        expect(button).toHaveTextContent('Marcando…');
        expect(button).toHaveAccessibleName('Marcando…: Renault Logan, placa XYZ987');
        expect(setDefaultVehicle).toHaveBeenCalledTimes(1);
        expectWaiting(button);

        // Act
        await answer.resolve({ data: {} });

        // Assert
        const badge = document.getElementById('default-badge-8');
        expect(badge).toHaveTextContent('Predeterminado');
        expect(badge).toHaveFocus();
    });

    test('the heading gets the focus when the vehicle is no longer in the list', async () => {
        // Arrange
        getVehicles
            .mockResolvedValueOnce({ data: { vehicles: [RIO, LOGAN] } })
            .mockResolvedValue({ data: { vehicles: [RIO] } });
        const answer = answerLater(setDefaultVehicle);
        const user = userEvent.setup({ delay: null });
        await markLogan(user);

        // Act
        await answer.resolve({ data: {} });

        // Assert
        expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    });

    test('when the list fails to load, the heading gets the focus, and the badge does not take it later', async () => {
        // Arrange: the list fails after the change, and loads again with "Reintentar"
        getVehicles
            .mockResolvedValueOnce({ data: { vehicles: [RIO, LOGAN] } })
            .mockRejectedValueOnce(apiError(500, 'INTERNAL_ERROR'))
            .mockResolvedValue({ data: { vehicles: [{ ...LOGAN, isDefault: true }, { ...RIO, isDefault: false }] } });
        const answer = answerLater(setDefaultVehicle);
        const user = userEvent.setup({ delay: null });
        await markLogan(user);

        // Act
        await answer.resolve({ data: {} });

        // Assert
        const retry = await screen.findByRole('button', { name: /Reintentar/ });
        expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();

        // Act
        await user.click(retry);

        // Assert
        await screen.findByRole('button', { name: /^Marcar como predeterminado: .*ABC123/i });
        expect(document.getElementById('default-badge-8')).not.toHaveFocus();
    });
});
