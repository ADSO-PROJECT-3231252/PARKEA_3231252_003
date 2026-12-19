import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Car, DollarSign, MapPin, RefreshCw, Users } from 'lucide-react';
import {
    getDashboardMetrics,
    getReservationsByZone,
    getZoneOccupancy,
    getPaymentsStatus,
    getRecentPayments,
    getDashboardAlerts,
} from '../services/adminService';
import { formatCurrency, formatDate, formatTime } from '../utils/format';
import { getZoneAvailability } from '../utils/zones';
import { VEHICLE_TYPES, vehicleTypeLabel, vehicleTypePlural } from '../utils/vehicleTypes';
import VehicleTypeIcon from '../components/VehicleTypeIcon';
import { PAYMENT_STATUS_LABELS } from '../utils/paymentStatus';
import { wholePercentages } from '../utils/percentages';
import { ZONE_AXIS_WIDTH, ZONE_TOOLTIP_STYLE, zoneChartHeight, zoneTooltipPosition } from '../utils/zoneChart';
import MetricCard from '../components/MetricCard';
import ZoneAxisTick from '../components/ZoneAxisTick';
import { loadErrorText, loadFailure } from '../utils/errorMessages';
import { useMotionStopped } from '../hooks/useMotionStopped';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
} from 'recharts';

// AC-15: the panel asks again every 5 seconds while it stays open
const REFRESH_MS = 5000;

const RANGE_OPTIONS = [
    { value: 'today', label: 'Hoy' },
    { value: 'week', label: 'Últimos 7 días' },
    { value: 'month', label: 'Últimos 30 días' },
];

// AC-04: the revenue tile must make clear which range it totals, so it shows
// the name of the selected range under the amount, like the range buttons.
const rangeLabel = (range) => RANGE_OPTIONS.find((opt) => opt.value === range).label;

// AC-06: semantic colours + a text label on every segment, never colour alone.
// The labels count payments, so they are plural; each row of "Pagos recientes"
// is one payment and says it in singular (PAYMENT_STATUS_LABELS, #309).
// #377: no payment is ever saved as Cancelled (a cancelled reservation marks
// what was paid as Refunded), so its bar was always 0 and is not shown. The
// API still sends it, because the database keeps the value of the SRS.
const PAYMENT_STATUS_META = {
    Paid: { label: 'Pagados', color: 'var(--color-parkea-600)' },
    Pending: { label: 'Pendientes', color: 'var(--color-warning)' },
    Refunded: { label: 'Reembolsados', color: 'var(--color-info)' },
};
const PAYMENT_STATUS_BARS = Object.keys(PAYMENT_STATUS_META);

const PAYMENT_METHOD_LABEL = {
    card: 'Tarjeta',
    pse: 'PSE',
};

const OCCUPANCY_BAR_COLOR = {
    full: 'bg-danger',
    almost: 'bg-warning',
    available: 'bg-parkea-600',
};

const OCCUPANCY_BADGE_CLASS = {
    full: 'border-danger text-danger bg-danger-soft',
    almost: 'border-warning text-warning bg-warning-soft',
    available: 'border-parkea-600 text-parkea-600 bg-parkea-50',
};

// HU-31 AC-14: the state of a type, as a word next to its count (never color alone)
const OCCUPANCY_TEXT_CLASS = {
    full: 'text-danger',
    almost: 'text-warning',
    available: 'text-parkea-600',
};

// HU-31 AC-14: one alert for each type of a zone with no spot free. Without
// its type (an alert of before HU-31), the sentence of the whole zone.
const fullZoneText = (alert) => (alert.vehicleType
    ? `La zona "${alert.zoneName}" no tiene cupos libres para ${vehicleTypePlural(alert.vehicleType)}.`
    : `La zona "${alert.zoneName}" ha alcanzado su capacidad máxima.`);

// HU-31 AC-14: under the bar of a zone, each of its types with its occupied
// spots and its state: "Moto  10 de 10  Llena"
function OccupancyByType({ vehicleTypes = [] }) {
    const types = VEHICLE_TYPES.map((type) => vehicleTypes.find((t) => t.vehicleType === type)).filter(Boolean);
    if (types.length === 0) return null;
    return (
        <ul
            aria-label="Ocupación por tipo de vehículo"
            className="mt-2 grid grid-cols-[auto_auto_1fr] gap-x-3 gap-y-1 text-caption text-neutral-600"
        >
            {types.map(({ vehicleType, totalSlots, occupiedSlots }) => {
                const state = getZoneAvailability(totalSlots - occupiedSlots, totalSlots);
                return (
                    <li key={vehicleType} className="col-span-3 grid grid-cols-subgrid items-center">
                        <span className="flex items-center gap-1.5 text-neutral-900">
                            <VehicleTypeIcon type={vehicleType} className="h-3.5 w-3.5 shrink-0 text-parkea-600" />
                            {vehicleTypeLabel(vehicleType)}
                            <span className="sr-only">: </span>
                        </span>
                        <span className="whitespace-nowrap text-right">
                            <span className="font-mono tabular-nums">{occupiedSlots}</span> de{' '}
                            <span className="font-mono tabular-nums">{totalSlots}</span>
                            <span className="sr-only"> ocupados, </span>
                        </span>
                        <span className={`font-medium ${OCCUPANCY_TEXT_CLASS[state.state]}`}>{state.text}</span>
                    </li>
                );
            })}
        </ul>
    );
}

function SectionLoading() {
    return (
        <p role="status" aria-live="polite" className="py-8 text-center text-body text-neutral-600">
            Cargando…
        </p>
    );
}

function SectionError({ failure, onRetry }) {
    return (
        <div role="alert" className="flex flex-col items-center gap-2 py-8 text-center">
            <p className="text-body text-danger">{loadErrorText('No pudimos cargar esta información.', failure, null)}</p>
            <button
                type="button"
                onClick={onRetry}
                className="flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
            >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Reintentar
            </button>
        </div>
    );
}

function SectionEmpty({ message }) {
    return <p className="py-8 text-center text-body text-neutral-600">{message}</p>;
}

export default function AdminPanel() {
    const [range, setRange] = useState('today');
    // #431: the bars of the chart do not grow when the animations must stop
    const motionStopped = useMotionStopped();

    const [metrics, setMetrics] = useState(null);
    const [metricsLoading, setMetricsLoading] = useState(true);
    const [metricsError, setMetricsError] = useState(false);

    const [reservationsByZone, setReservationsByZone] = useState(null);
    // #309: the width of the chart decides where its tooltip goes
    const [zoneChartWidth, setZoneChartWidth] = useState(0);
    const [reservationsByZoneLoading, setReservationsByZoneLoading] = useState(true);
    const [reservationsByZoneError, setReservationsByZoneError] = useState(false);

    const [paymentsStatus, setPaymentsStatus] = useState(null);
    const [paymentsStatusLoading, setPaymentsStatusLoading] = useState(true);
    const [paymentsStatusError, setPaymentsStatusError] = useState(false);

    const [occupancy, setOccupancy] = useState(null);
    const [occupancyLoading, setOccupancyLoading] = useState(true);
    const [occupancyError, setOccupancyError] = useState(false);

    const [recentPayments, setRecentPayments] = useState(null);
    const [recentPaymentsLoading, setRecentPaymentsLoading] = useState(true);
    const [recentPaymentsError, setRecentPaymentsError] = useState(false);

    const [alerts, setAlerts] = useState([]);

    // #377: the number of the last request of each section, and how many
    // requests have not answered yet. Refs, because they change on every
    // request and nothing on the screen shows them.
    const lastRequest = useRef({});
    const pendingRequests = useRef(0);

    // #377: settles `section` with the answer of `request` only while it is
    // the last request of that section. The answer of a range that is no
    // longer selected, or an older one that arrives after a newer one, is
    // dropped, so it never replaces the numbers of the range on the screen.
    const ask = useCallback((section, request, { onData, onError, onDone = () => {} }) => {
        const id = (lastRequest.current[section] ?? 0) + 1;
        lastRequest.current[section] = id;
        const isLatest = () => lastRequest.current[section] === id;
        pendingRequests.current += 1;
        request
            .then((res) => { if (isLatest()) onData(res); })
            .catch((err) => { if (isLatest()) onError(err); })
            .finally(() => {
                pendingRequests.current -= 1;
                if (isLatest()) onDone();
            });
    }, []);

    // AC-03: the range selector must refresh every metric/chart tied to a
    // period. Occupancy, recent payments and alerts are real-time/point-in-time
    // views (see AC-07/08/09), so they're loaded once and don't depend on range.
    // Each loader only settles state from its own response (never resets
    // loading/error up front) so it can run directly from an effect; the
    // "Reintentar" buttons reset that section's state themselves before
    // calling the loader again — same split used in Zones.jsx.
    const loadMetrics = useCallback(() => {
        ask('metrics', getDashboardMetrics(range), {
            onData: (res) => { setMetrics(res.data.metrics); setMetricsError(false); },
            onError: (err) => setMetricsError(loadFailure(err)),
            onDone: () => setMetricsLoading(false),
        });
    }, [range, ask]);

    const loadReservationsByZone = useCallback(() => {
        ask('reservationsByZone', getReservationsByZone(range), {
            onData: (res) => { setReservationsByZone(res.data.reservationsByZone); setReservationsByZoneError(false); },
            onError: (err) => setReservationsByZoneError(loadFailure(err)),
            onDone: () => setReservationsByZoneLoading(false),
        });
    }, [range, ask]);

    const loadPaymentsStatus = useCallback(() => {
        ask('paymentsStatus', getPaymentsStatus(range), {
            onData: (res) => { setPaymentsStatus(res.data.paymentStatus); setPaymentsStatusError(false); },
            onError: (err) => setPaymentsStatusError(loadFailure(err)),
            onDone: () => setPaymentsStatusLoading(false),
        });
    }, [range, ask]);

    const loadOccupancy = useCallback(() => {
        ask('occupancy', getZoneOccupancy(), {
            onData: (res) => { setOccupancy(res.data.occupancy); setOccupancyError(false); },
            onError: (err) => setOccupancyError(loadFailure(err)),
            onDone: () => setOccupancyLoading(false),
        });
    }, [ask]);

    const loadRecentPayments = useCallback(() => {
        ask('recentPayments', getRecentPayments(), {
            onData: (res) => { setRecentPayments(res.data.recentPayments); setRecentPaymentsError(false); },
            onError: (err) => setRecentPaymentsError(loadFailure(err)),
            onDone: () => setRecentPaymentsLoading(false),
        });
    }, [ask]);

    // AC-09: alerts are best-effort context, not a section on its own — a
    // failure here shouldn't block the rest of the dashboard or show an error.
    // Only the full-zone alerts are shown: the panel only knows how to write
    // that sentence, with the zone name the backend sends (#313).
    const loadAlerts = useCallback(() => {
        ask('alerts', getDashboardAlerts(), {
            onData: (res) => setAlerts(res.data.alerts.filter((alert) => alert.type === 'zone_full')),
            onError: () => setAlerts([]),
        });
    }, [ask]);

    useEffect(() => {
        loadMetrics();
        loadReservationsByZone();
        loadPaymentsStatus();
    }, [loadMetrics, loadReservationsByZone, loadPaymentsStatus]);

    useEffect(() => {
        loadOccupancy();
        loadRecentPayments();
        loadAlerts();
    }, [loadOccupancy, loadRecentPayments, loadAlerts]);

    // Auto-refresh every 5s while the panel stays open, so new reservations,
    // payments and alerts show up without the admin having to do anything.
    // The loaders never flip loading back to true on their own (see above),
    // so this swaps in fresh data quietly, with no flicker or loading reset.
    // #377: a round is skipped while the tab is hidden (nobody sees it, and
    // each round costs the API 6 requests) and while a request of before has
    // not answered (a slow API would get more and more of them). When the tab
    // is shown again, the panel asks at once instead of waiting 5 seconds.
    useEffect(() => {
        const refresh = () => {
            if (document.visibilityState === 'hidden' || pendingRequests.current > 0) return;
            loadMetrics();
            loadReservationsByZone();
            loadPaymentsStatus();
            loadOccupancy();
            loadRecentPayments();
            loadAlerts();
        };
        const refreshWhenShown = () => {
            if (document.visibilityState === 'visible') refresh();
        };
        const interval = setInterval(refresh, REFRESH_MS);
        document.addEventListener('visibilitychange', refreshWhenShown);
        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', refreshWhenShown);
        };
    }, [
        loadMetrics,
        loadReservationsByZone,
        loadPaymentsStatus,
        loadOccupancy,
        loadRecentPayments,
        loadAlerts,
    ]);

    // #377: while the numbers of a new range are on their way, the sections
    // of the range show that they are loading, so the numbers (or the error)
    // of the range before are never shown under the name of the new one. The
    // loaders of the new range settle them; an answer of the range before is
    // dropped (ask).
    const changeRange = (value) => {
        if (value === range) return;
        setMetricsLoading(true);
        setMetricsError(false);
        setReservationsByZoneLoading(true);
        setReservationsByZoneError(false);
        setPaymentsStatusLoading(true);
        setPaymentsStatusError(false);
        setRange(value);
    };

    // #377: the bars count only the three statuses they show, and their
    // percentages always add up to 100
    const paymentCounts = PAYMENT_STATUS_BARS.map((key) => paymentsStatus?.[key] || 0);
    const paymentPercentages = wholePercentages(paymentCounts);

    const handleRetryMetrics = () => {
        setMetricsLoading(true);
        setMetricsError(false);
        loadMetrics();
    };

    const handleRetryReservationsByZone = () => {
        setReservationsByZoneLoading(true);
        setReservationsByZoneError(false);
        loadReservationsByZone();
    };

    const handleRetryPaymentsStatus = () => {
        setPaymentsStatusLoading(true);
        setPaymentsStatusError(false);
        loadPaymentsStatus();
    };

    const handleRetryOccupancy = () => {
        setOccupancyLoading(true);
        setOccupancyError(false);
        loadOccupancy();
    };

    const handleRetryRecentPayments = () => {
        setRecentPaymentsLoading(true);
        setRecentPaymentsError(false);
        loadRecentPayments();
    };

    return (
        <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
            <title>Panel administrativo | PARKEA</title>
            <h1 className="sr-only">Panel administrativo</h1>
            {alerts.length > 0 && (
                <div className="mb-6 flex flex-col gap-2">
                    {alerts.map((alert, index) => (
                        <div
                            // HU-31: a zone can have one alert for each type
                            key={`${alert.type}-${alert.zoneId ?? index}-${alert.vehicleType ?? ''}`}
                            role="alert"
                            className="motion-safe:animate-fade-in flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning bg-warning-soft px-5 py-4"
                        >
                            <div className="flex min-w-0 items-center gap-3"><AlertTriangle
                                className="h-5 w-5 shrink-0 text-warning"
                                aria-hidden="true"
                            />
                                <p className="break-words text-body text-neutral-900">
                                    {fullZoneText(alert)}
                                </p>
                            </div>
                            <Link
                                to="/admin/zones"
                                className="inline-flex min-h-6 shrink-0 items-center text-label text-warning underline hover:text-neutral-900"
                            >
                                Ver zonas
                            </Link>
                        </div>
                    ))}
                </div>
            )}

            <div className="mb-6 flex justify-end">
                <div
                    role="group"
                    aria-label="Rango de tiempo del panel"
                    className="inline-flex rounded-md border border-neutral-200 bg-white p-1"
                >
                    {RANGE_OPTIONS.map((opt) => (
                        <button
                            key={opt.value}
                            type="button"
                            aria-pressed={range === opt.value}
                            onClick={() => changeRange(opt.value)}
                            className={`rounded px-2 py-1.5 text-label transition-colors sm:px-3 ${range === opt.value
                                ? 'bg-parkea-600 text-white'
                                : 'text-neutral-600 hover:text-parkea-600'
                                }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            </div>

            {metricsError ? (
                <SectionError failure={metricsError} onRetry={handleRetryMetrics} />
            ) : metricsLoading ? (
                <SectionLoading />
            ) : (
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                    <MetricCard
                        icon={Car}
                        label="Reservas activas"
                        value={metrics.activeReservations}
                        // #377: the reservations used in the range, not only the
                        // ones running now (HU-22 AC-03 and AC-04)
                        sublabel={rangeLabel(range)}
                    />
                    <MetricCard
                        icon={DollarSign}
                        label="Ingresos"
                        value={formatCurrency(metrics.revenue)}
                        sublabel={rangeLabel(range)}
                    />
                    <MetricCard
                        icon={MapPin}
                        label="Zonas activas"
                        value={metrics.activeZones}
                        sublabel="En operación"
                    />
                    <MetricCard
                        icon={Users}
                        label="Usuarios registrados"
                        value={metrics.registeredUsers}
                        sublabel="Total en el sistema"
                    />
                </div>
            )}

            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
                <section className="rounded-lg border border-neutral-200 bg-white p-5">
                    <h2 className="mb-4 text-title font-display uppercase text-neutral-900">
                        Reservas por zona
                    </h2>
                    {reservationsByZoneError ? (
                        <SectionError failure={reservationsByZoneError} onRetry={handleRetryReservationsByZone} />
                    ) : reservationsByZoneLoading ? (
                        <SectionLoading />
                    ) : reservationsByZone.every((zone) => zone.reservationCount === 0) ? (
                        // AC-10: the backend lists every active zone, even with 0 reservations,
                        // so "no data" means every count is 0, not an empty list.
                        <SectionEmpty message="No hay reservas en este rango." />
                    ) : (
                        <>
                            {/* #309: one row per zone, so the names never overlap */}
                            <div style={{ width: '100%', height: zoneChartHeight(reservationsByZone.length) }}>
                                <ResponsiveContainer onResize={(width) => setZoneChartWidth(width)}>
                                    <BarChart
                                        data={reservationsByZone}
                                        layout="vertical"
                                        margin={{ left: 8, right: 16 }}
                                    >
                                        <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                                        <XAxis type="number" allowDecimals={false} />
                                        {/* #309: each name on one line; one that does not fit is cut
                                            with "…", and the tooltip of its bar has it complete */}
                                        <YAxis
                                            type="category"
                                            dataKey="zoneName"
                                            width={ZONE_AXIS_WIDTH}
                                            tick={<ZoneAxisTick />}
                                        />
                                        <Tooltip
                                            formatter={(value) => [value, 'Reservas']}
                                            contentStyle={ZONE_TOOLTIP_STYLE}
                                            position={zoneTooltipPosition(zoneChartWidth)}
                                        />
                                        <Bar
                                            dataKey="reservationCount"
                                            fill="var(--color-parkea-600)"
                                            radius={[0, 4, 4, 0]}
                                            isAnimationActive={!motionStopped}
                                        />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                            {/* AC-13: accessible text alternative for the chart above. The
                                div hides it: a table ignores the 1 px width of sr-only and,
                                with long zone names, made the page scroll sideways. */}
                            <div className="sr-only">
                                <table>
                                    <caption>Reservas por zona en el rango seleccionado</caption>
                                    <thead>
                                        <tr>
                                            <th scope="col">Zona</th>
                                            <th scope="col">Reservas</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {reservationsByZone.map((zona) => (
                                            <tr key={zona.zoneId}>
                                                <td>{zona.zoneName}</td>
                                                <td>{zona.reservationCount}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </section>

                <section className="rounded-lg border border-neutral-200 bg-white p-5">
                    <h2 className="mb-4 text-title font-display uppercase text-neutral-900">
                        Estado de pagos
                    </h2>
                    {paymentsStatusError ? (
                        <SectionError failure={paymentsStatusError} onRetry={handleRetryPaymentsStatus} />
                    ) : paymentsStatusLoading ? (
                        <SectionLoading />
                    ) : paymentCounts.every((count) => count === 0) ? (
                        <SectionEmpty message="No hay pagos en este rango." />
                    ) : (
                        <ul className="space-y-3">
                            {PAYMENT_STATUS_BARS.map((key, index) => {
                                const meta = PAYMENT_STATUS_META[key];
                                const count = paymentCounts[index];
                                const pct = paymentPercentages[index];
                                // #377: at 320 px the name, the count and the percentage
                                // left no room for the bar, so on a phone the bar goes
                                // under them, as wide as the box
                                return (
                                    <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                                        <span
                                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                                            style={{ backgroundColor: meta.color }}
                                            aria-hidden="true"
                                        />
                                        <span className="min-w-0 flex-1 text-label text-neutral-900 sm:w-24 sm:flex-none">{meta.label}</span>
                                        <span className="w-8 shrink-0 text-label text-neutral-600">{count}</span>
                                        <div className="order-last h-2 w-full overflow-hidden rounded-full bg-neutral-100 sm:order-none sm:w-auto sm:flex-1">
                                            <div
                                                className="h-full rounded-full"
                                                style={{ width: `${pct}%`, backgroundColor: meta.color }}
                                            />
                                        </div>
                                        <span className="w-10 shrink-0 text-right text-label text-neutral-600">{pct}%</span>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
                <section className="rounded-lg border border-neutral-200 bg-white p-5">
                    <h2 className="mb-4 text-title font-display uppercase text-neutral-900">
                        Ocupación por zona
                    </h2>
                    {occupancyError ? (
                        <SectionError failure={occupancyError} onRetry={handleRetryOccupancy} />
                    ) : occupancyLoading ? (
                        <SectionLoading />
                    ) : occupancy.length === 0 ? (
                        <SectionEmpty message="No hay zonas activas." />
                    ) : (
                        <ul className="space-y-4">
                            {occupancy.map((zona) => {
                                const available = zona.totalSlots - zona.occupiedSlots;
                                const availability = getZoneAvailability(available, zona.totalSlots);
                                const pct = zona.totalSlots > 0
                                    ? Math.round((zona.occupiedSlots / zona.totalSlots) * 100)
                                    : 0;
                                return (
                                    <li key={zona.zoneId}>
                                        {/* #309: a long name goes on to the next line instead of being cut */}
                                        <div className="mb-1 flex items-start justify-between gap-2">
                                            <span className="min-w-0 break-words text-label text-neutral-900">
                                                {zona.zoneName}
                                            </span>
                                            <span
                                                className={`shrink-0 rounded-full border px-2.5 py-0.5 text-caption ${OCCUPANCY_BADGE_CLASS[availability.state]}`}
                                            >
                                                {availability.text}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-100">
                                                <div
                                                    className={`h-full rounded-full ${OCCUPANCY_BAR_COLOR[availability.state]}`}
                                                    style={{ width: `${pct}%` }}
                                                />
                                            </div>
                                            <span className="shrink-0 text-caption text-neutral-600">
                                                {zona.occupiedSlots} de {zona.totalSlots}
                                            </span>
                                        </div>
                                        <OccupancyByType vehicleTypes={zona.vehicleTypes} />
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>

                <section className="rounded-lg border border-neutral-200 bg-white p-5">
                    <h2 className="mb-4 text-title font-display uppercase text-neutral-900">
                        Pagos recientes
                    </h2>
                    {recentPaymentsError ? (
                        <SectionError failure={recentPaymentsError} onRetry={handleRetryRecentPayments} />
                    ) : recentPaymentsLoading ? (
                        <SectionLoading />
                    ) : recentPayments.length === 0 ? (
                        <SectionEmpty message="No hay pagos registrados." />
                    ) : (
                        <div
                            className="overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600"
                            tabIndex={0}
                            role="region"
                            aria-label="Pagos recientes"
                        >
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="border-b border-neutral-200 text-caption text-neutral-600">
                                        <th scope="col" className="py-2 pr-3 font-normal">Usuario</th>
                                        <th scope="col" className="py-2 pr-3 font-normal">Zona</th>
                                        <th scope="col" className="py-2 pr-3 font-normal">Monto</th>
                                        <th scope="col" className="py-2 pr-3 font-normal">Fecha</th>
                                        <th scope="col" className="py-2 pr-3 font-normal">Método</th>
                                        <th scope="col" className="py-2 font-normal">Estado</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {recentPayments.map((pago) => (
                                        <tr key={pago.id} className="border-b border-neutral-100 last:border-0">
                                            <td className="py-2.5 pr-3 text-label text-neutral-900">
                                                {pago.reservation?.user?.fullName ?? '—'}
                                            </td>
                                            <td className="py-2.5 pr-3 text-label text-neutral-900">
                                                {pago.reservation?.zone?.name ?? '—'}
                                            </td>
                                            <td className="py-2.5 pr-3 text-label text-neutral-900">
                                                {formatCurrency(pago.amount)}
                                            </td>
                                            <td className="whitespace-nowrap py-2.5 pr-3 text-label text-neutral-900">
                                                {pago.paidAt
                                                    ? `${formatDate(pago.paidAt)} ${formatTime(pago.paidAt)}`
                                                    : '—'}
                                            </td>
                                            <td className="py-2.5 pr-3 text-label text-neutral-900">
                                                {PAYMENT_METHOD_LABEL[pago.paymentMethod] ?? '—'}
                                            </td>
                                            <td className="py-2.5">
                                                <span
                                                    className="rounded-full border px-2.5 py-0.5 text-caption"
                                                    style={{
                                                        borderColor: PAYMENT_STATUS_META[pago.paymentStatus]?.color,
                                                        color: PAYMENT_STATUS_META[pago.paymentStatus]?.color,
                                                    }}
                                                >
                                                    {PAYMENT_STATUS_LABELS[pago.paymentStatus] ?? pago.paymentStatus}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}
