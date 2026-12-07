import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PayReservation from '../src/pages/PayReservation';
import { getReservation } from '../src/services/reservationService';
import { payReservation } from '../src/services/paymentService';

// The screen does not call the real API
jest.mock('../src/services/reservationService', () => ({ getReservation: jest.fn(), extendStay: jest.fn() }));
jest.mock('../src/services/paymentService', () => ({ payReservation: jest.fn(), payBalance: jest.fn() }));

// HU-31 AC-03: the spots are numbered per type, so the payment shows the spot
// with its type, as GET /reservations/:id sends it (spotVehicleType). A
// Pending reservation of tomorrow, with its 15 minutes to pay.
const ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const HOUR = 60 * 60 * 1000;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const reservation = (values) => ({
    id: ID,
    status: 'Pending',
    spotNumber: 3,
    startTime: at(24 * HOUR),
    endTime: at(26 * HOUR),
    durationHours: 2,
    holdExpiresAt: at(HOUR / 4),
    openEnded: false,
    latestEndTime: null,
    zone: { id: 'zone-1', name: 'Centro', address: 'Calle 1 # 2-3' },
    vehicle: { id: 'vehicle-1', plate: 'ABC12D', brand: 'Yamaha', model: 'FZ', color: 'Negro' },
    paymentSummary: { zoneName: 'Centro', spotNumber: 3, hourlyRate: 1500, durationHours: 2, estimatedTotal: 3000, paidTotal: 0, extensions: 0 },
    ...values,
});

function renderPayment(values) {
    getReservation.mockResolvedValue({ data: { reservation: reservation(values) } });
    render(
        <MemoryRouter initialEntries={[`/reservations/${ID}/payment`]}>
            <Routes>
                <Route path="/reservations/:id/payment" element={<PayReservation />} />
            </Routes>
        </MemoryRouter>,
    );
}

// The value of a line of the summary, by its name
const valueOf = async (label) => (await screen.findByText(label)).nextElementSibling;

beforeEach(() => getReservation.mockReset());

describe('The spot on the payment screen (HU-31 AC-03)', () => {
    test('is shown with its type', async () => {
        // Act
        renderPayment({ spotVehicleType: 'motorcycle' });

        // Assert
        expect(await valueOf('Cupo asignado')).toHaveTextContent(/^3 · Moto$/);
    });

    test('without its type, only its number', async () => {
        // Act
        renderPayment({ spotVehicleType: null });

        // Assert
        expect(await valueOf('Cupo asignado')).toHaveTextContent(/^3$/);
    });
});

describe('Paying a pending reservation (#382)', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-11-20T15:00:00Z'));
        payReservation.mockReset();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('four digits alone are insufficient to submit a card payment', async () => {
        // Arrange
        renderPayment({});
        const number = await screen.findByLabelText(/Número de tarjeta/i);
        const button = screen.getByRole('button', { name: /Confirmar pago/i });

        // Act
        fireEvent.change(number, { target: { value: '4242' } });
        fireEvent.click(button);

        // Assert
        expect(screen.getByText('Ingresa un número de tarjeta de 13 a 19 dígitos.')).toBeInTheDocument();
        expect(number).toHaveFocus();
        expect(payReservation).not.toHaveBeenCalled();
    });

    test('the declined test card sends only its last four digits and shows the rejection', async () => {
        // Arrange
        payReservation.mockRejectedValueOnce({
            response: { status: 402, data: { code: 'PAYMENT_DECLINED' } },
        });
        renderPayment({});
        const number = await screen.findByLabelText(/Número de tarjeta/i);
        const button = screen.getByRole('button', { name: /Confirmar pago/i });

        // Act
        fireEvent.change(number, { target: { value: '4000 0000 0000 0002' } });
        fireEvent.click(button);
        await act(async () => {
            await jest.advanceTimersByTimeAsync(3000);
        });

        // Assert
        expect(payReservation).toHaveBeenCalledWith(ID, {
            paymentMethod: 'card',
            cardLastFour: '0002',
        });
        expect(screen.getByText('Pago rechazado. Intenta con otro método de pago')).toBeInTheDocument();
        expect(button).not.toHaveAttribute('aria-disabled');
    });

    test('the payment button becomes disabled when the hold ends, and keeps the focus (#412)', async () => {
        // Arrange
        renderPayment({ holdExpiresAt: at(10_000) });
        const button = await screen.findByRole('button', { name: /Confirmar pago/i });
        expect(button).not.toHaveAttribute('aria-disabled');
        button.focus();

        // Act
        await act(async () => {
            await jest.advanceTimersByTimeAsync(10_000);
        });

        // Assert: aria-disabled and not disabled, because the browser takes the
        // focus away from a disabled button
        expect(button).toHaveAttribute('aria-disabled', 'true');
        expect(button).not.toBeDisabled();
        expect(button).toHaveFocus();
        expect(screen.getByText('Esta reserva expiró porque no se pagó a tiempo. Realiza una nueva reserva')).toBeInTheDocument();
        fireEvent.submit(button.closest('form'));
        expect(payReservation).not.toHaveBeenCalled();
    });
});

// #428: a bicycle has no plate. The line of the vehicle says "Sin placa" in
// normal text, while a plate stays in the font of the plates.
describe('The vehicle on the payment screen (#428)', () => {
    test('a bicycle says "Sin placa" in normal text, with its brand, model and color', async () => {
        // Act
        renderPayment({ vehicle: { id: 'vehicle-2', plate: null, vehicleType: 'bicycle', frameSerial: 'WTU123-X', brand: 'GW', model: 'Zeus', color: 'Negro' } });

        // Assert
        const value = await valueOf('Vehículo');
        expect(value).toHaveTextContent(/^Sin placa - GW Zeus - Negro$/);
        expect(screen.getByText('Sin placa')).toHaveClass('font-sans');
    });

    test('a plate stays in the font of the plates', async () => {
        // Act
        renderPayment({});

        // Assert
        expect(await valueOf('Vehículo')).toHaveTextContent(/^ABC12D - Yamaha FZ - Negro$/);
        expect(screen.getByText('ABC12D')).toHaveClass('font-mono');
    });
});

// #465: with a bigger text, the panel does not split the brand or the model
// of the vehicle with a hyphen
describe('The vehicle on the payment screen with a bigger text (#465)', () => {
    test('the line of the vehicle keeps its words whole', async () => {
        // Act
        renderPayment({});

        // Assert
        const words = (await valueOf('Vehículo')).querySelector('[data-whole-words]');
        expect(words).toHaveTextContent(/^ABC12D - Yamaha FZ - Negro$/);
        expect(document.querySelectorAll('[data-whole-words]')).toHaveLength(1);
    });

    test('a long total goes under its label instead of out of its box', async () => {
        // Act
        renderPayment({});

        // Assert
        const total = (await screen.findByText('Total a pagar')).parentElement;
        expect(total).toHaveClass('flex', 'flex-wrap', 'justify-between', 'gap-x-3', 'gap-y-1');
        expect(total).not.toHaveClass('gap-3');
    });
});
