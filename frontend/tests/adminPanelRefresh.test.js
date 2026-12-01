import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdminPanel from '../src/pages/AdminPanel';
import {
    getDashboardMetrics,
    getReservationsByZone,
    getZoneOccupancy,
    getPaymentsStatus,
    getRecentPayments,
    getDashboardAlerts,
} from '../src/services/adminService';

// #377: the panel asks again every 5 seconds (AC-15), but not while its tab is
// hidden, not while a request of before has not answered, and the answer of a
// range that is no longer selected never replaces the one on the screen.

// The panel does not call the real API
jest.mock('../src/services/adminService', () => ({
    getDashboardMetrics: jest.fn(),
    getReservationsByZone: jest.fn(),
    getZoneOccupancy: jest.fn(),
    getPaymentsStatus: jest.fn(),
    getRecentPayments: jest.fn(),
    getDashboardAlerts: jest.fn(),
}));

// jsdom has no layout: the chart gets a size so Recharts draws it
jest.mock('recharts', () => {
    const actual = jest.requireActual('recharts');
    const { cloneElement } = jest.requireActual('react');
    return {
        ...actual,
        ResponsiveContainer: ({ children }) => cloneElement(children, { width: 640, height: 260 }),
    };
});

const SERVICES = [
    getDashboardMetrics,
    getReservationsByZone,
    getZoneOccupancy,
    getPaymentsStatus,
    getRecentPayments,
    getDashboardAlerts,
];

const metricsOf = (activeReservations) => ({
    data: { metrics: { activeReservations, revenue: 4000, activeZones: 2, registeredUsers: 3 } },
});
const paymentsOf = (Paid) => ({ data: { paymentStatus: { Paid, Pending: 0, Cancelled: 0, Refunded: 0 } } });

function answer() {
    getDashboardMetrics.mockResolvedValue(metricsOf(1));
    getReservationsByZone.mockResolvedValue({ data: { reservationsByZone: [] } });
    getZoneOccupancy.mockResolvedValue({ data: { occupancy: [] } });
    getPaymentsStatus.mockResolvedValue(paymentsOf(1));
    getRecentPayments.mockResolvedValue({ data: { recentPayments: [] } });
    getDashboardAlerts.mockResolvedValue({ data: { alerts: [] } });
}

// An answer that arrives only when the test says so
function later() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

// How many times each service was asked: one round is 6 requests
const calls = () => SERVICES.map((service) => service.mock.calls.length);
const rounds = (count) => SERVICES.map(() => count);

// Lets the answers that already arrived reach the screen
const settle = () => act(async () => {});

// Moves the clock and runs the refreshes of that time
const wait = (ms) => act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
});

// jsdom always says the tab is visible, so the tests set it
let visibility = 'visible';
function showTab(state) {
    visibility = state;
    act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
    });
}

// The number of a metric tile, found by its label
const metricValue = (label) => screen.getByText(label).nextElementSibling.textContent;
// The count of the bar "Pagados" of "Estado de pagos"
const paidCount = () => screen.getByText('Pagados').nextElementSibling.textContent;

async function renderPanel() {
    const view = render(
        <MemoryRouter>
            <AdminPanel />
        </MemoryRouter>,
    );
    await screen.findByText('Reservas activas');
    await settle();
    return view;
}

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    visibility = 'visible';
    jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    answer();
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe('The refresh of the admin panel (#377)', () => {
    test('it asks again every 5 seconds while the tab is shown', async () => {
        // Arrange
        await renderPanel();
        expect(calls()).toEqual(rounds(1));

        // Act
        await wait(5000);

        // Assert
        expect(calls()).toEqual(rounds(2));
    });

    test('with the tab hidden for a minute it asks nothing', async () => {
        // Arrange
        await renderPanel();

        // Act
        showTab('hidden');
        await wait(60_000);

        // Assert
        expect(calls()).toEqual(rounds(1));
    });

    test('when the tab is shown again it asks at once, and then every 5 seconds', async () => {
        // Arrange
        await renderPanel();
        showTab('hidden');
        await wait(60_000);

        // Act
        showTab('visible');
        await settle();

        // Assert: without waiting the 5 seconds
        expect(calls()).toEqual(rounds(2));
        await wait(5000);
        expect(calls()).toEqual(rounds(3));
    });

    test('it skips the rounds while a request of before has not answered', async () => {
        // Arrange: the occupancy of the second round takes long
        await renderPanel();
        const slow = later();
        getZoneOccupancy.mockReturnValueOnce(slow.promise);
        await wait(5000);
        expect(calls()).toEqual(rounds(2));

        // Act
        await wait(15_000);

        // Assert: no round while it has not answered
        expect(calls()).toEqual(rounds(2));

        // Act: it answers, and the next round goes out
        await act(async () => {
            slow.resolve({ data: { occupancy: [] } });
        });
        await wait(5000);

        // Assert
        expect(calls()).toEqual(rounds(3));
    });

    test('the answers of a range left behind never replace the ones of the selected range', async () => {
        // Arrange: the answers of the last 7 days arrive after the ones of today
        await renderPanel();
        const weekMetrics = later();
        const weekPayments = later();
        const todayMetrics = later();
        const todayPayments = later();
        getDashboardMetrics.mockReturnValueOnce(weekMetrics.promise).mockReturnValueOnce(todayMetrics.promise);
        getPaymentsStatus.mockReturnValueOnce(weekPayments.promise).mockReturnValueOnce(todayPayments.promise);

        // Act: the admin goes to the last 7 days and back to today
        fireEvent.click(screen.getByRole('button', { name: 'Últimos 7 días' }));
        fireEvent.click(screen.getByRole('button', { name: 'Hoy' }));
        await act(async () => {
            todayMetrics.resolve(metricsOf(2));
            todayPayments.resolve(paymentsOf(2));
        });
        await act(async () => {
            weekMetrics.resolve(metricsOf(9));
            weekPayments.resolve(paymentsOf(9));
        });

        // Assert: the numbers of today stay
        expect(screen.getByRole('button', { name: 'Hoy' })).toHaveAttribute('aria-pressed', 'true');
        expect(metricValue('Reservas activas')).toBe('2');
        expect(paidCount()).toBe('2');
    });

    test('an error of a range left behind does not show over the selected range', async () => {
        // Arrange
        await renderPanel();
        const weekMetrics = later();
        getDashboardMetrics.mockReturnValueOnce(weekMetrics.promise).mockResolvedValueOnce(metricsOf(3));

        // Act
        fireEvent.click(screen.getByRole('button', { name: 'Últimos 7 días' }));
        fireEvent.click(screen.getByRole('button', { name: 'Hoy' }));
        await settle();
        await act(async () => {
            weekMetrics.resolve(Promise.reject(new Error('Network Error')));
        });

        // Assert
        expect(metricValue('Reservas activas')).toBe('3');
        expect(screen.queryByText('Reintentar')).not.toBeInTheDocument();
    });

    test('while the numbers of a new range are on their way, the ones of the range before are not shown', async () => {
        // Arrange: the answers of the last 7 days take long
        await renderPanel();
        expect(metricValue('Reservas activas')).toBe('1');
        const weekMetrics = later();
        const weekZones = later();
        const weekPayments = later();
        getDashboardMetrics.mockReturnValueOnce(weekMetrics.promise);
        getReservationsByZone.mockReturnValueOnce(weekZones.promise);
        getPaymentsStatus.mockReturnValueOnce(weekPayments.promise);

        // Act
        fireEvent.click(screen.getByRole('button', { name: 'Últimos 7 días' }));

        // Assert: the three sections of the range load, without the numbers of today
        expect(screen.getAllByText('Cargando…')).toHaveLength(3);
        expect(screen.queryByText('Reservas activas')).not.toBeInTheDocument();
        expect(screen.queryByText('Pagados')).not.toBeInTheDocument();

        // Act: they arrive
        await act(async () => {
            weekMetrics.resolve(metricsOf(3));
            weekZones.resolve({ data: { reservationsByZone: [] } });
            weekPayments.resolve(paymentsOf(3));
        });

        // Assert
        expect(screen.queryByText('Cargando…')).not.toBeInTheDocument();
        expect(metricValue('Reservas activas')).toBe('3');
        expect(screen.getByText('Reservas activas').parentElement).toHaveTextContent('Últimos 7 días');
        expect(paidCount()).toBe('3');
    });

    test('the errors of the range before are not shown while a new range loads', async () => {
        // Arrange: the three sections of today fail
        for (const service of [getDashboardMetrics, getReservationsByZone, getPaymentsStatus]) {
            service.mockRejectedValueOnce(new Error('Network Error'));
        }
        render(
            <MemoryRouter>
                <AdminPanel />
            </MemoryRouter>,
        );
        expect(await screen.findAllByText('Reintentar')).toHaveLength(3);
        const weekMetrics = later();
        const weekZones = later();
        const weekPayments = later();
        getDashboardMetrics.mockReturnValueOnce(weekMetrics.promise);
        getReservationsByZone.mockReturnValueOnce(weekZones.promise);
        getPaymentsStatus.mockReturnValueOnce(weekPayments.promise);

        // Act
        fireEvent.click(screen.getByRole('button', { name: 'Últimos 7 días' }));

        // Assert
        expect(screen.queryByText('Reintentar')).not.toBeInTheDocument();
        expect(screen.getAllByText('Cargando…')).toHaveLength(3);

        // Act
        await act(async () => {
            weekMetrics.resolve(metricsOf(4));
            weekZones.resolve({ data: { reservationsByZone: [] } });
            weekPayments.resolve(paymentsOf(4));
        });

        // Assert
        expect(metricValue('Reservas activas')).toBe('4');
        expect(paidCount()).toBe('4');
    });

    test('the range that is already selected does not load again', async () => {
        // Arrange
        await renderPanel();

        // Act
        fireEvent.click(screen.getByRole('button', { name: 'Hoy' }));

        // Assert
        expect(screen.queryByText('Cargando…')).not.toBeInTheDocument();
        expect(calls()).toEqual(rounds(1));
    });

    test('after leaving the panel it asks nothing more', async () => {
        // Arrange
        const view = await renderPanel();

        // Act: the admin goes to another screen, time passes and the tab is shown again
        view.unmount();
        await wait(10_000);
        showTab('hidden');
        showTab('visible');
        await settle();

        // Assert
        expect(calls()).toEqual(rounds(1));
    });
});
