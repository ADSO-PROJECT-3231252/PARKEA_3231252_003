import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ReservationConfirmation from '../src/pages/ReservationConfirmation';
import { getReservation } from '../src/services/reservationService';

// The screen does not call the real API
jest.mock('../src/services/reservationService', () => ({ getReservation: jest.fn(), cancelReservation: jest.fn() }));

// #347: at 00:00 the reservation screen hides "Ir al pago" and "Cancelar
// reserva". "Now" is Monday 2026-11-16 at 8:00 a. m. in Colombia (UTC-5).
const NOW = new Date('2026-11-16T08:00:00-05:00').getTime();
const MINUTE = 60 * 1000;
const at = (ms) => new Date(NOW + ms).toISOString();
const ID = 'aaaaaaaa-1111-4111-8111-111111111111';

// A reservation as GET /reservations/:id sends it: Pending, from 10:00 a. m.
// to 12:00 p. m., made at 7:55 a. m., so its 15 minutes to pay end at 8:10 a. m.
const reservation = (values = {}) => ({
    id: ID,
    status: 'Pending',
    spotNumber: 4,
    startTime: at(2 * 60 * MINUTE),
    endTime: at(4 * 60 * MINUTE),
    durationHours: 2,
    holdExpiresAt: at(10 * MINUTE),
    openEnded: false,
    latestEndTime: at(4 * 60 * MINUTE),
    openStay: null,
    zone: { id: 'zone-1', name: 'Centro', address: 'Calle 1 # 2-3', hourlyRate: '2000.00', latitude: 4.81, longitude: -75.69 },
    vehicle: { id: 'vehicle-1', plate: 'ABC123', brand: 'Mazda', model: '2', color: 'Gris' },
    paymentSummary: {
        zoneName: 'Centro',
        spotNumber: 4,
        hourlyRate: 2000,
        durationHours: 2,
        estimatedTotal: 4000,
        paidTotal: 0,
        extensions: 0,
    },
    ...values,
});

const answer = (values) => getReservation.mockResolvedValue({ data: { reservation: reservation(values) } });

const renderScreen = () => render(
    <MemoryRouter initialEntries={[`/reservations/${ID}`]}>
        <Routes>
            <Route path="/reservations/:id" element={<ReservationConfirmation />} />
        </Routes>
    </MemoryRouter>,
);

const payLink = () => screen.queryByRole('link', { name: 'Ir al pago' });
const cancelButton = () => screen.queryByRole('button', { name: 'Cancelar reserva' });

// Moves the clock, runs the timers that were due and lets the answers they
// asked for arrive
const wait = (ms) => act(async () => {
    jest.advanceTimersByTime(ms);
});

beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    getReservation.mockReset();
});

afterEach(() => {
    jest.useRealTimers();
});

describe('The reservation screen when the 15 minutes to pay end (#347)', () => {
    test('"Ir al pago" and "Cancelar reserva" are shown while they last and disappear at 00:00', async () => {
        // Arrange
        answer();
        renderScreen();
        expect(await screen.findByRole('link', { name: 'Ir al pago' })).toBeInTheDocument();
        expect(cancelButton()).toBeInTheDocument();

        // Act: one second before the end, they are still there
        await wait(10 * MINUTE - 1000);
        expect(payLink()).toBeInTheDocument();
        expect(cancelButton()).toBeInTheDocument();
        expect(screen.getByText('Pendiente de pago')).toBeInTheDocument();
        expect(screen.getByText('Total a pagar')).toBeInTheDocument();

        // Act: the counter reaches 00:00
        await wait(1000);

        // Assert
        expect(screen.getByText('Tiempo agotado')).toBeInTheDocument();
        expect(payLink()).not.toBeInTheDocument();
        expect(cancelButton()).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Ver mis reservas' })).toBeInTheDocument();
        // It already shows as expired, like in "Mis reservas"
        expect(screen.getByText('Expirada')).toBeInTheDocument();
        expect(screen.queryByText('Pendiente de pago')).not.toBeInTheDocument();
        expect(screen.getByText('Total de la reserva')).toBeInTheDocument();
        expect(screen.queryByText('Total a pagar')).not.toBeInTheDocument();
    });

    test('an open stay waiting for payment shows like an expired one at 00:00', async () => {
        // Arrange: no exit time, the first hour to pay, at the latest until midnight
        answer({ endTime: null, openEnded: true, latestEndTime: at(16 * 60 * MINUTE) });
        renderScreen();
        expect(await screen.findByText('Primera hora a pagar')).toBeInTheDocument();
        expect(screen.getAllByText('Tiempo indefinido')).toHaveLength(2);
        expect(screen.getByText(/^Termina a más tardar/)).toBeInTheDocument();
        expect(screen.getByText(/^Se cobra/)).toBeInTheDocument();

        // Act: the counter reaches 00:00
        await wait(10 * MINUTE);

        // Assert: like a reservation the job already marked Expired
        expect(screen.getByText('Expirada')).toBeInTheDocument();
        expect(screen.getByText('Total de la reserva')).toBeInTheDocument();
        expect(screen.queryByText('Primera hora a pagar')).not.toBeInTheDocument();
        expect(screen.queryAllByText('Tiempo indefinido')).toHaveLength(0);
        expect(screen.queryByText(/^Termina a más tardar/)).not.toBeInTheDocument();
        expect(screen.queryByText(/^Se cobra/)).not.toBeInTheDocument();
    });

    test('while the job has not marked it Expired, the buttons stay hidden', async () => {
        // Arrange: the backend keeps answering Pending for a while
        answer({ holdExpiresAt: at(-MINUTE) });
        renderScreen();
        expect(await screen.findByText('Tiempo agotado')).toBeInTheDocument();

        // Act: the screen asks again every few seconds
        await wait(12 * 1000);

        // Assert
        expect(getReservation.mock.calls.length).toBeGreaterThan(1);
        expect(payLink()).not.toBeInTheDocument();
        expect(cancelButton()).not.toBeInTheDocument();
    });

    test('once the job marks it Expired, the screen shows it, still without the buttons', async () => {
        // Arrange
        answer({ holdExpiresAt: at(-MINUTE) });
        renderScreen();
        expect(await screen.findByText('Tiempo agotado')).toBeInTheDocument();

        // Act
        answer({ status: 'Expired', holdExpiresAt: at(-MINUTE) });
        await wait(6 * 1000);

        // Assert
        expect(await screen.findByText('Expirada')).toBeInTheDocument();
        expect(payLink()).not.toBeInTheDocument();
        expect(cancelButton()).not.toBeInTheDocument();
    });
});

describe('Keyboard focus when the reservation countdown ends (#361)', () => {
    test.each([
        ['link', 'Ir al pago'],
        ['button', 'Cancelar reserva'],
    ])('focuses the expired status when the focused %s "%s" disappears', async (role, name) => {
        // Arrange
        answer();
        renderScreen();
        const action = await screen.findByRole(role, { name });
        await wait(10 * MINUTE - 1000);
        action.focus();
        expect(action).toHaveFocus();

        // Act
        await wait(1000);

        // Assert
        expect(action).not.toBeInTheDocument();
        expect(screen.getByText('Expirada')).toHaveFocus();
    });
});

test('focuses the expired status after closing a cancellation dialog opened before expiry (#361)', async () => {
    // Arrange
    answer();
    renderScreen();
    const opener = await screen.findByRole('button', { name: 'Cancelar reserva' });
    opener.focus();
    await act(async () => { opener.click(); });
    const keep = screen.getByRole('button', { name: 'Conservar reserva' });
    expect(keep).toHaveFocus();

    // Act
    await wait(10 * MINUTE);
    expect(opener).not.toBeInTheDocument();
    expect(keep).toHaveFocus();
    await act(async () => { keep.click(); });

    // Assert
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByText('Expirada')).toHaveFocus();
});

describe('Keyboard focus when a paid stay reaches its exit time on the reservation screen (#361)', () => {
    // Paid, from 7:00 a. m. to 8:10 a. m.: "Ampliar estadía" disappears at 8:10
    const endingStay = {
        status: 'Active',
        holdExpiresAt: null,
        startTime: at(-60 * MINUTE),
        endTime: at(10 * MINUTE),
        paymentSummary: { ...reservation().paymentSummary, paidTotal: 4000 },
    };

    test('focuses the reservation status when the focused "Ampliar estadía" disappears', async () => {
        // Arrange
        answer(endingStay);
        renderScreen();
        const action = await screen.findByRole('button', { name: 'Ampliar estadía' });
        action.focus();
        expect(action).toHaveFocus();

        // Act
        await wait(10 * MINUTE + 1000);

        // Assert
        expect(action).not.toBeInTheDocument();
        expect(screen.getByText('Activa')).toHaveFocus();
    });

    test('focuses the reservation status when the extend dialog closes after the exit time', async () => {
        // Arrange: the dialog opens before the exit time
        answer(endingStay);
        renderScreen();
        const opener = await screen.findByRole('button', { name: 'Ampliar estadía' });
        opener.focus();
        await act(async () => { opener.click(); });
        expect(screen.getByRole('button', { name: 'Volver' })).toHaveFocus();

        // Act: the exit time passes while it is open, and then Escape
        await wait(10 * MINUTE + 1000);
        expect(opener).not.toBeInTheDocument();
        await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });

        // Assert
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(screen.getByText('Activa')).toHaveFocus();
    });
});

// HU-31 AC-03: the spots are numbered per type, so a spot is always shown
// with its type, as GET /reservations/:id sends it (spotVehicleType)
describe('The spot of the reservation (HU-31 AC-03)', () => {
    test('is shown with its type, in the reservation and in its payment summary', async () => {
        // Arrange
        answer({ spotVehicleType: 'motorcycle' });

        // Act
        renderScreen();

        // Assert
        expect(await screen.findAllByText('4 · Moto')).toHaveLength(2);
        expect(screen.getAllByText('Cupo asignado')).toHaveLength(2);
    });

    test('without its type, only its number', async () => {
        // Arrange
        answer({ spotVehicleType: null });

        // Act
        renderScreen();

        // Assert
        expect(await screen.findAllByText('4')).toHaveLength(2);
        expect(screen.queryByText(/4 · /)).not.toBeInTheDocument();
    });
});

describe('Actions on the reservation confirmation screen (#382)', () => {
    test('a paid reservation can be cancelled before its entry time', async () => {
        // Arrange: the entry is two hours after the fixed clock
        answer({
            status: 'Active',
            holdExpiresAt: null,
            paymentSummary: { ...reservation().paymentSummary, paidTotal: 4000 },
        });

        // Act
        renderScreen();

        // Assert
        expect(await screen.findByRole('button', { name: 'Cancelar reserva' })).toBeEnabled();
        expect(payLink()).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Terminar estadía' })).not.toBeInTheDocument();
    });

    test('a running open stay can be finished and can no longer be cancelled', async () => {
        // Arrange: the user entered half an hour ago and paid the first hour
        answer({
            status: 'Active',
            openEnded: true,
            holdExpiresAt: null,
            startTime: at(-30 * MINUTE),
            endTime: null,
            durationHours: null,
            paymentSummary: { ...reservation().paymentSummary, paidTotal: 2000 },
        });

        // Act
        renderScreen();

        // Assert
        expect(await screen.findByRole('button', { name: 'Terminar estadía' })).toBeEnabled();
        expect(cancelButton()).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Ampliar estadía' })).not.toBeInTheDocument();
    });

    test('a finished reservation without a balance offers navigation and no payment or stay actions', async () => {
        // Arrange
        answer({
            status: 'Finished',
            holdExpiresAt: null,
            startTime: at(-180 * MINUTE),
            endTime: at(-60 * MINUTE),
            paymentSummary: { ...reservation().paymentSummary, paidTotal: 4000 },
        });

        // Act
        renderScreen();

        // Assert
        expect(await screen.findByText('Finalizada')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Ver mis reservas' })).toHaveAttribute('href', '/reservations');
        expect(screen.getByRole('link', { name: 'Hacer otra reserva' })).toHaveAttribute('href', '/zones');
        expect(payLink()).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /Pagar saldo/ })).not.toBeInTheDocument();
        expect(cancelButton()).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Terminar estadía' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Ampliar estadía' })).not.toBeInTheDocument();
    });
});

// #428: a bicycle has no plate, so the confirmation says "Sin placa" where
// the plate goes, with its brand, model and color
describe('The vehicle of the confirmation (#428)', () => {
    test('a bicycle says "Sin placa" with its brand, model and color', async () => {
        // Arrange
        answer({ vehicle: { id: 'vehicle-2', plate: null, vehicleType: 'bicycle', frameSerial: null, brand: 'GW', model: 'Zeus', color: 'Negro' } });

        // Act
        renderScreen();

        // Assert
        expect(await screen.findByText('Sin placa - GW Zeus - Negro')).toBeInTheDocument();
        expect(screen.queryByText(/null/)).toBeNull();
    });

    test('the vehicle shows the icon of its type: the bicycle one for a bicycle', async () => {
        // Arrange
        answer({ vehicle: { id: 'vehicle-2', plate: null, vehicleType: 'bicycle', frameSerial: null, brand: 'GW', model: 'Zeus', color: 'Negro' } });

        // Act
        renderScreen();
        const text = await screen.findByText('Sin placa - GW Zeus - Negro');

        // Assert
        const icon = text.closest('.flex.items-start').querySelector('svg');
        expect(icon).toHaveClass('lucide-bike');
        expect(icon).toHaveAttribute('aria-hidden', 'true');
    });

    test('a car keeps its plate', async () => {
        // Arrange
        answer();

        // Act
        renderScreen();

        // Assert
        expect(await screen.findByText('ABC123 - Mazda 2 - Gris')).toBeInTheDocument();
    });
});

// #465: with a bigger text, the panel does not split the brand or the model
// of the vehicle with a hyphen
describe('The vehicle of the confirmation with a bigger text (#465)', () => {
    test('the line of the vehicle keeps its words whole', async () => {
        // Arrange
        answer({ vehicle: { id: 'vehicle-2', plate: null, vehicleType: 'bicycle', frameSerial: null, brand: 'GW', model: 'Zeus', color: 'Negro' } });

        // Act
        renderScreen();

        // Assert
        const vehicle = await screen.findByText('Sin placa - GW Zeus - Negro');
        expect(vehicle).toHaveAttribute('data-whole-words');
        expect(document.querySelectorAll('[data-whole-words]')).toHaveLength(1);
    });
});

// #465: with a bigger text, the boxes of the confirmation stay inside the card
describe('The boxes of the confirmation with a bigger text (#465)', () => {
    test('the spot and the small buttons are never wider than the card, and the total goes under its label when they do not fit', async () => {
        // Arrange
        answer();

        // Act
        renderScreen();

        // Assert
        // #551: the spot is in a column of the box, which it never goes out of
        const spot = (await screen.findAllByText('Cupo asignado'))[0].closest('.flex');
        expect(spot).toHaveClass('flex', 'min-w-0');
        expect(screen.getByRole('link', { name: /Ver en el mapa/ })).toHaveClass('max-w-full', 'shrink-0');
        expect(screen.getByRole('button', { name: /Copiar/ })).toHaveClass('max-w-full', 'shrink-0');
        const total = screen.getByText('Total a pagar').parentElement;
        expect(total).toHaveTextContent(/^Total a pagar\$\s4\.000$/);
        expect(total).toHaveClass('flex-col', 'sm:flex-row', 'sm:flex-wrap', 'sm:gap-x-3');
        expect(total).not.toHaveClass('sm:gap-3');
        // and an amount wider than the box breaks inside instead of going out
        expect(total.lastElementChild).toHaveTextContent(/^\$\s4\.000$/);
        expect(total.lastElementChild).toHaveClass('min-w-0', 'wrap-anywhere');
        expect(total.lastElementChild).not.toHaveClass('whitespace-nowrap');
    });
});

// #551: "Cupo asignado" starts where "Salida" starts, with its icon at the
// top, and the state never leaves the card
describe('The rows of "Detalles de la reserva" (#551)', () => {
    // The block of a datum of the box (its icon and its texts) by its label
    const block = (label) => screen.getAllByText(label)[0].closest('.flex');
    const rows = () => document.querySelector('[data-reservation-rows]');

    test('the zone and the spot, and the entry and the exit, share the two columns of the box from 27rem', async () => {
        // Act
        answer();
        renderScreen();
        await screen.findAllByText('Cupo asignado');

        // Assert: the columns are chosen by the width of the box
        expect(rows().closest('.rounded-lg')).toHaveClass('@container');
        expect(rows()).toHaveClass('grid', 'grid-cols-1', 'gap-x-6', '@min-[27rem]:grid-cols-[minmax(0,1fr)_fit-content(50%)]');
        // "Cupo asignado" and "Salida" are the second column of their rows,
        // which take the columns of the box (subgrid)
        for (const [left, right] of [['Zona', 'Cupo asignado'], ['Entrada', 'Salida']]) {
            const row = block(right).parentElement;
            expect(row.parentElement).toBe(rows());
            expect(row).toHaveClass('col-span-full', 'grid', 'grid-cols-subgrid', 'items-start', 'gap-y-3');
            expect([...row.children]).toEqual([block(left), block(right)]);
        }
        // the code, the vehicle and the duration take the whole row
        expect([...rows().children]).toHaveLength(5);
        for (const row of rows().children) expect(row).toHaveClass('col-span-full');
    });

    test('the icon of "Cupo asignado" is at the top, as the one of "Salida"', async () => {
        // Act
        answer({ spotVehicleType: 'truck' });
        renderScreen();
        await screen.findAllByText('4 · Vehículo pesado');

        // Assert
        for (const label of ['Cupo asignado', 'Salida']) {
            expect(block(label)).toHaveClass('flex', 'min-w-0', 'items-start', 'gap-3');
            expect(block(label)).not.toHaveClass('items-center', 'shrink-0');
        }
        // a long spot breaks between its words inside its column
        expect(screen.getAllByText('4 · Vehículo pesado')[0]).toHaveClass('break-words');
    });

    test('the latest end of an open stay wraps inside the column of the exit', async () => {
        // Act
        answer({ endTime: null, openEnded: true, durationHours: null });
        renderScreen();

        // Assert
        expect(await screen.findByText('Sin hora de salida')).toBeInTheDocument();
        expect(screen.getByText(/^Termina a más tardar el/)).toHaveClass('break-words');
        expect(block('Salida')).toHaveClass('flex', 'min-w-0', 'items-start');
        expect(block('Salida').parentElement).toHaveClass('grid-cols-subgrid');
    });

    test('the state wraps inside the card instead of being cut', async () => {
        // Act
        answer();
        renderScreen();
        await screen.findAllByText('Cupo asignado');

        // Assert
        const state = screen.getAllByText('Pendiente de pago').find((element) => element.getAttribute('tabindex') === '-1');
        expect(state).toHaveClass('flex', 'max-w-full', 'items-center');
        expect(state).not.toHaveClass('shrink-0');
        expect(state.querySelector('svg')).toHaveClass('shrink-0');
    });
});

describe('Keyboard focus when an open stay ends automatically (#505)', () => {
    const stay = {
        status: 'Active',
        openEnded: true,
        holdExpiresAt: null,
        startTime: at(-30 * MINUTE),
        latestEndTime: at(MINUTE),
        endTime: null,
        durationHours: null,
        paymentSummary: { ...reservation().paymentSummary, paidTotal: 2000 },
    };

    const finishAutomatically = async () => {
        answer({
            ...stay,
            status: 'Finished',
            endTime: stay.latestEndTime,
            openStay: { usedMinutes: 31, chargedHours: 1, total: 2000, paid: 2000, balance: 0 },
        });
        await wait(MINUTE);
    };

    test('focuses the status when the focused finish button disappears', async () => {
        // Arrange
        answer(stay);
        renderScreen();
        const button = await screen.findByRole('button', { name: 'Terminar estadía' });
        button.focus();
        expect(button).toHaveFocus();

        // Act
        await finishAutomatically();

        // Assert
        expect(button).not.toBeInTheDocument();
        expect(screen.getByText('Finalizada')).toHaveFocus();
    });

    test('focuses the status when the finish dialog closes after its opener disappears', async () => {
        // Arrange
        answer(stay);
        renderScreen();
        const opener = await screen.findByRole('button', { name: 'Terminar estadía' });
        opener.focus();
        fireEvent.click(opener);
        const keep = screen.getByRole('button', { name: 'Seguir en mi cupo' });
        expect(keep).toHaveFocus();

        // Act
        await finishAutomatically();
        expect(opener).not.toBeInTheDocument();
        expect(keep).toHaveFocus();
        fireEvent.keyDown(document, { key: 'Escape' });

        // Assert
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(screen.getByText('Finalizada')).toHaveFocus();
    });
});
