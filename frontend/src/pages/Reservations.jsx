import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    CalendarDays,
    CreditCard,
    X,
    Eye,
    Info,
    Search,
    RefreshCw,
    AlertCircle,
    CheckCircle2,
    Flag,
    Wallet,
    ClockPlus,
    Star,
    Check,
} from 'lucide-react';
import { getReservations } from '../services/reservationService';
import CancelReservationDialog from '../components/CancelReservationDialog';
import FinishStayDialog from '../components/FinishStayDialog';
import ExtendStayDialog from '../components/ExtendStayDialog';
import RateReservationForm from '../components/RateReservationForm';
import usePendingFocus from '../hooks/usePendingFocus';
import { formatCurrency, formatDateTime, formatDuration, formatReservationCode as shortCode } from '../utils/format';
import { RESERVATION_STATUS, FALLBACK_STATUS, canCancelReservation, canPayReservation, shownStatus } from '../utils/reservationStatus';
import { canFinishStay, isRunningStay, pendingBalanceOf, stayEndSoFar } from '../utils/openStay';
import { paymentLabelOf } from '../utils/paymentStatus';
import { MAX_TIMER_MS, canExtendStay } from '../utils/extendStay';
import { spotLabel } from '../utils/vehicleTypes';
// #428: the plate, or "Sin placa" in normal text for a bicycle
import PlateText from '../components/PlateText';
import VehicleTypeIcon from '../components/VehicleTypeIcon';
import { loadErrorText, loadFailure } from '../utils/errorMessages';
// AC-10: paginated when there are more than 10 reservations. Filtering,
// pagination and ordering by start date, most recent first (AC-04), are all
// done by the backend: GET /reservations?status=&page=&limit=
const PAGE_SIZE = 10;
// AC-05: the AC lists six filters. The mockup omits "Expiradas", but it's
// kept here because the AC requires it.
const STATUS_FILTERS = [
    { value: 'All', label: 'Todas' },
    { value: 'Pending', label: 'Pendientes' },
    { value: 'Active', label: 'Activas' },
    { value: 'Finished', label: 'Finalizadas' },
    { value: 'Cancelled', label: 'Canceladas' },
    { value: 'Expired', label: 'Expiradas' },
];
function StatusBadge({ status }) {
    const { label = status, Icon, badge } = RESERVATION_STATUS[status] ?? FALLBACK_STATUS;
    return (
        <span
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5
py-1 text-caption font-medium ${badge}`}
        >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {label}
        </span>
    );
}
function VehicleInfo({ vehicle }) {
    // brand/model/color come from the backend's GET /reservations; rendered only
    // if present, so this screen doesn't break against a backend without them.
    const marcaModelo = vehicle?.brand && vehicle?.model ? `${vehicle.brand} ${vehicle.model}` : null;
    const details = [marcaModelo, vehicle?.color].filter(Boolean).join(' - ');
    return (
        <div className="flex items-start gap-2">
            {/* #428: the icon of its type, a bicycle or a motocarro too */}
            <VehicleTypeIcon type={vehicle?.vehicleType} className="mt-0.5 h-4 w-4 shrink-0 text-parkea-600" />
            <div className="min-w-0">
                <p className="text-label font-medium text-neutral-900"><PlateText vehicle={vehicle} /></p>
                {/* #465: min-w-22, so the column of the table is never narrower than
                    the longest word of the brand lists (Diamondback, 74 px): with
                    wrap-anywhere alone it was, and at 1024 px brands such as
                    International were split even with the normal size. A longer
                    word still breaks inside (#395). data-whole-words: the panel
                    does not split them with a hyphen */}
                {details && (
                    <p data-whole-words className="min-w-22 text-caption text-neutral-600 wrap-anywhere">
                        {details}
                    </p>
                )}
            </div>
        </div>
    );
}
function DateInfo({ reservation, now }) {
    const { startTime, endTime } = reservation;
    // HU-27: an open stay has no exit time until it ends.
    let duration = '—';
    if (endTime) {
        duration = formatDuration(startTime, endTime);
    } else if (isRunningStay(reservation, now)) {
        duration = `${formatDuration(startTime, stayEndSoFar(startTime, now, reservation.latestEndTime))} hasta ahora`;
    } else if (['Pending', 'Active'].includes(shownStatus(reservation, now))) {
        // #347: not for a Pending one whose 15 minutes to pay ended
        duration = 'Tiempo indefinido';
    }
    return (
        <div className="flex items-start gap-2">
            <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-neutral-600" aria-hidden="true" />
            <div>
                <p className="font-mono text-caption text-neutral-900">
                    <span className="sr-only">Inicio: </span>
                    {formatDateTime(startTime)}
                </p>
                {endTime ? (
                    <p className="font-mono text-caption text-neutral-900">
                        <span className="sr-only">Fin: </span>
                        {formatDateTime(endTime)}
                    </p>
                ) : (
                    <p className="text-caption text-neutral-900">Sin hora de salida</p>
                )}
                <p className="mt-0.5 text-caption text-neutral-600">{duration}</p>
            </div>
        </div>
    );
}
// AC-03: unpaid → estimated total; paid → amount paid. HU-27: a running open
// stay shows the amount so far, and one that ended with a balance, its total.
// `status`: the one shown, so a Pending reservation whose 15 minutes to pay
// ended is labeled like an expired one (#347).
function amountLabel(reservation, pendingBalance, status) {
    if (reservation.amountType === 'so_far') return 'Hasta ahora';
    if (pendingBalance > 0) return 'Total';
    if (reservation.openEnded && status === 'Pending') return 'Primera hora';
    return reservation.amountType === 'paid' ? 'Pagado' : 'Estimado';
}
function AmountInfo({ reservation, now }) {
    const { amount, appliedHourlyRate, extensions = 0 } = reservation;
    const pendingBalance = pendingBalanceOf(reservation);
    return (
        <div>
            <p className="text-caption text-neutral-600">{amountLabel(reservation, pendingBalance, shownStatus(reservation, now))}</p>
            <p className="font-mono text-body font-medium text-neutral-900">{formatCurrency(amount)}</p>
            {/* HU-28 AC-09: the amount paid includes the extensions */}
            {extensions > 0 && (
                <p className="text-caption text-neutral-600">
                    Incluye {extensions === 1 ? '1 ampliación' : `${extensions} ampliaciones`}
                </p>
            )}
            {pendingBalance > 0 && (
                <p className="text-caption font-medium text-warning">
                    Saldo pendiente: <span className="whitespace-nowrap font-mono">{formatCurrency(pendingBalance)}</span>
                </p>
            )}
            {appliedHourlyRate != null && (
                <p
                    className="font-mono text-caption
text-neutral-600"
                >
                    {formatCurrency(appliedHourlyRate)} / hora
                </p>
            )}
        </div>
    );
}
function StatusInfo({ reservation, now }) {
    // #347: from 00:00 a Pending reservation shows as expired
    const status = shownStatus(reservation, now);
    return (
        <div className="flex flex-col items-start gap-1 lg:items-center">
            <StatusBadge status={status} />
            {/* AC-02: payment status is required on every entry */}
            <p className="text-caption text-neutral-600">Pago: {paymentLabelOf({ ...reservation, status })}</p>
        </div>
    );
}
function Actions({ reservation, now, onViewDetails, onPay, onCancel, onFinish, onExtend, onRate, rateOpen = false, inline = false }) {
    const detailRef = useRef(null);
    const restoreFocusRef = useRef(false);

    // React detaches the ref before removing the button from the DOM.
    const trackExpiringAction = useCallback((button) => {
        if (!button) return;
        return () => {
            if (document.activeElement === button) {
                restoreFocusRef.current = true;
            }
        };
    }, []);

    useLayoutEffect(() => {
        if (restoreFocusRef.current) {
            restoreFocusRef.current = false;
            detailRef.current?.focus();
        }
    });

    const canPay = canPayReservation(reservation, now);
    const canCancel = canCancelReservation(reservation, now);
    const canFinish = canFinishStay(reservation, now);
    const canExtend = canExtendStay(reservation, now);
    const hasBalance = pendingBalanceOf(reservation) > 0;
    // HU-36 AC-01 (#491): a Finished reservation without a review. hasReview
    // is also true when the review was hidden, which is never said.
    const finished = reservation.status === 'Finished';
    const canRate = finished && reservation.hasReview === false;
    const rated = finished && reservation.hasReview === true;
    const ratePrefix = rateFormId(reservation.id, inline);
    // Used in aria-labels so a screen reader announces which reservation each
    // repeated action belongs to (AC-13, WCAG 2.1 AA).
    const which = `reserva ${shortCode(reservation.id)} en ${reservation.zone?.name ?? 'la zona'}`;
    const base = `flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-caption
font-medium transition-colors ${inline ? 'w-full md:w-auto md:px-5' : 'w-full'}`;
    // inline: buttons side by side (cards from 640px up); otherwise stacked
    // in a narrow column, which is what the table needs.
    const wrapper = inline
        ? 'flex w-full flex-col gap-2 md:flex-row md:flex-wrap'
        : 'flex w-full flex-col gap-1.5 sm:w-36';
    return (
        <div className={wrapper}>
            {/* AC-06: only Pending reservations can be paid (HU-17), while their
                15 minutes to pay last (#347). */}
            {canPay && (
                <button
                    type="button"
                    ref={trackExpiringAction}
                    onClick={() => onPay(reservation.id)}
                    aria-label={`Pagar la ${which}`}
                    className={`${base} border-parkea-600 text-parkea-600 hover:bg-parkea-50`}
                >
                    <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                    Pagar
                </button>
            )}
            {/* HU-27 AC-05: a running open stay */}
            {canFinish && (
                <button
                    type="button"
                    onClick={() => onFinish(reservation)}
                    aria-label={`Terminar estadía de la ${which}`}
                    className={`${base} border-parkea-600 text-parkea-600 hover:bg-parkea-50`}
                >
                    <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                    Terminar estadía
                </button>
            )}
            {/* HU-27 AC-07: what an open stay still owes after it ended */}
            {hasBalance && (
                <button
                    type="button"
                    onClick={() => onPay(reservation.id)}
                    aria-label={`Pagar saldo de la ${which}`}
                    className={`${base} border-parkea-600 text-parkea-600 hover:bg-parkea-50`}
                >
                    <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    Pagar saldo
                </button>
            )}
            {/* HU-28 AC-01: paid, with an exit time that has not been reached */}
            {canExtend && (
                <button
                    type="button"
                    ref={trackExpiringAction}
                    onClick={() => onExtend(reservation, detailRef.current)}
                    aria-label={`Ampliar estadía de la ${which}`}
                    className={`${base} border-parkea-600 text-parkea-600 hover:bg-parkea-50`}
                >
                    <ClockPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Ampliar estadía
                </button>
            )}
            {/* HU-16 AC-01: Pending reservations while their 15 minutes to pay last
                (#347), or Active (already paid) ones that have not started. */}
            {canCancel && (
                <button
                    type="button"
                    ref={trackExpiringAction}
                    onClick={() => onCancel(reservation, detailRef.current)}
                    aria-label={`Cancelar la ${which}`}
                    className={`${base} border-danger text-danger hover:bg-danger-soft`}
                >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Cancelar
                </button>
            )}
            {/* AC-07: every entry — including Pending, which the mockup omits — opens its confirmation (HU-15). */}
            <button
                type="button"
                ref={detailRef}
                onClick={() => onViewDetails(reservation.id)}
                aria-label={`Ver detalle de la ${which}`}
                className={`${base} border-parkea-600 text-parkea-600 hover:bg-parkea-50`}
            >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Ver detalle
            </button>
            {canRate && (
                <button
                    type="button"
                    id={`${ratePrefix}-button`}
                    onClick={() => onRate(reservation.id)}
                    aria-expanded={rateOpen}
                    aria-controls={rateOpen ? ratePrefix : undefined}
                    aria-label={`Calificar la ${which}`}
                    className={`${base} border-parkea-600 text-parkea-600 hover:bg-parkea-50 ${rateOpen ? 'bg-parkea-50' : ''}`}
                >
                    <Star className="h-3.5 w-3.5" aria-hidden="true" />
                    Calificar
                </button>
            )}
            {rated && (
                <p className="flex items-start gap-1.5 text-caption text-parkea-700">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Ya calificaste esta reserva.
                </p>
            )}
        </div>
    );
}

// #491: the table and the cards are both in the page, so each form has its own ids
const rateFormId = (id, inline) => `rate-${inline ? 'card' : 'row'}-${id}`;
function ZoneInfo({ reservation }) {
    return (
        <div>
            <p className="text-label font-medium text-neutral-900">{reservation.zone?.name}</p>
            {reservation.zone?.address && (
                <p
                    className="text-caption
text-neutral-600"
                >
                    {reservation.zone.address}
                </p>
            )}
            {/* HU-31 AC-03 */}
            <p className="text-caption text-neutral-600">{spotLabel(reservation.spotNumber, reservation.spotVehicleType)}</p>
        </div>
    );
}
function PageButton({ children, ...props }) {
    return (
        <button
            type="button"
            className="min-w-9 rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-caption
text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600
aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:border-neutral-200
aria-disabled:hover:text-neutral-900"
            {...props}
        >
            {children}
        </button>
    );
}
// Page numbers to show: all of them when there are few, otherwise the first,
// the last, and a window around the current one, with gaps as "…".
function pageItems(current, total) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const items = [1];
    const from = Math.max(2, current - 1);
    const to = Math.min(total - 1, current + 1);
    if (from > 2) items.push('…');
    for (let p = from; p <= to; p++) items.push(p);
    if (to < total - 1) items.push('…');
    items.push(total);
    return items;
}
export default function Reservations() {
    const navigate = useNavigate();
    const { search, hash } = useLocation();
    const requestedStatus = new URLSearchParams(search).get('status');
    const statusFilter = STATUS_FILTERS.find(({ value }) => value === requestedStatus)?.value ?? 'All';
    const [page, setPage] = useState(1);
    const [reservations, setReservations] = useState([]);
    const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    // Bumped by "Reintentar" to re-run the fetch with the same filter/page.
    const [reloadKey, setReloadKey] = useState(0);
    // #311: the list is replaced by a loading state, so after a page change the focus goes to the range text
    const rangeRef = useRef(null);
    const focusRangeAfterLoad = useRef(false);
    // Time of the last load, used to decide which reservations already started.
    // Set from the fetch callback, never during render.
    const [now, setNow] = useState(null);
    // HU-16: the reservation in the cancel dialog (null = closed). HU-27: the
    // stay in the finish dialog and when it was opened. The message shown
    // after either action (HU-16 AC-06, HU-27 AC-09).
    const [cancelTarget, setCancelTarget] = useState(null);
    // #361: the "Ver detalle" button of the reservation whose cancel or
    // extend dialog is open. The focus goes back there when the button that
    // opened the dialog disappeared meanwhile.
    const actionFallbackRef = useRef(null);
    const headingRef = useRef(null);
    const trackReservationRow = useCallback((row) => {
        if (!row) return;
        return () => {
            // Keep the keyboard position on the list when the focused row is removed.
            if (row.contains(document.activeElement)) headingRef.current?.focus();
        };
    }, []);
    const [finishTarget, setFinishTarget] = useState(null);
    // HU-28: the stay in the extend dialog and when it was opened.
    const [extendTarget, setExtendTarget] = useState(null);
    const [resultMessage, setResultMessage] = useState('');
    // #491: the same message can come twice in a row ("Publicamos tu
    // reseña…"), so each one is counted to move the focus to it again
    const [resultCount, setResultCount] = useState(0);
    const resultMessageRef = useRef(null);
    // HU-36 AC-01 (#491): the reservation with "Calificar" open (null = none),
    // and the focus that goes back to its button after "Cancelar"
    const [ratingId, setRatingId] = useState(null);
    const pendingFocusRef = usePendingFocus(resultMessageRef);
    // #307: the filter lives in the URL, so a link can change it too ("Mis
    // reservas" in the header shows all of them again). Like a click on a
    // filter, a new filter starts on its first page, shows the loading state
    // and drops the message of the last action.
    const [listedStatus, setListedStatus] = useState(statusFilter);
    if (listedStatus !== statusFilter) {
        setListedStatus(statusFilter);
        setPage(1);
        setLoading(true);
        setError(false);
        setResultMessage('');
    }
    useEffect(() => {
        // Guards against out-of-order responses: if the user switches filter or
        // page while a request is still in flight, the older response must not
        // overwrite the newer one.
        let active = true;
        getReservations({ status: statusFilter, page, limit: PAGE_SIZE })
            .then(({ data }) => {
                if (!active) return;
                const totalPages = Math.max(1, data.pagination?.totalPages ?? 1);
                // If the current page no longer exists (e.g. reservations changed
                // status since it was loaded), jump to the last one that does.
                if (page > totalPages) {
                    setPage(totalPages);
                    return;
                }
                setNow(Date.now());
                setReservations(data.reservations);
                setPagination({ total: data.pagination?.total ?? data.reservations.length, totalPages });
                setLoading(false);
            })
            .catch((err) => {
                if (!active) return;
                setError(loadFailure(err));
                setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [statusFilter, page, reloadKey]);
    // The list updates itself at the next moment a button on screen changes:
    // HU-28 AC-01, "Ampliar estadía" is offered until the exit time; #347,
    // "Pagar" and "Cancelar" are offered until the 15 minutes to pay end. A
    // timer cannot wait more than about 24 days, so a longer wait is done in
    // steps (each step updates `now`, which schedules the next one).
    const nextChangeMs = reservations
        .map((r) => {
            if (r.status === 'Active' && !r.openEnded && r.endTime) return new Date(r.endTime).getTime();
            if (r.status === 'Pending' && r.holdExpiresAt) return new Date(r.holdExpiresAt).getTime();
            return null;
        })
        .filter((ms) => ms !== null && now !== null && ms > now)
        .reduce((min, ms) => Math.min(min, ms), Infinity);
    useEffect(() => {
        if (nextChangeMs === Infinity) return;
        const delay = Math.max(0, nextChangeMs - Date.now());
        const timer = setTimeout(() => setNow(Date.now()), Math.min(delay + 100, MAX_TIMER_MS));
        return () => clearTimeout(timer);
    }, [nextChangeMs, now]);
    // Every change that triggers a new fetch shows the loading state first; it's
    // set here, in the event, rather than inside the effect.
    const startLoading = () => {
        setLoading(true);
        setError(false);
    };
    const handleFilterChange = (value) => {
        if (value === statusFilter) return;
        const params = new URLSearchParams(search);
        if (value === 'All') params.delete('status');
        else params.set('status', value);
        navigate({ search: params.toString(), hash }, { replace: true });
    };
    const goToPage = (target) => {
        focusRangeAfterLoad.current = true;
        setResultMessage('');
        startLoading();
        setPage(target);
    };
    const handleRetry = () => {
        startLoading();
        setReloadKey((k) => k + 1);
    };
    const handleViewDetails = (id) => navigate(`/reservations/${id}`);
    const handlePay = (id) => navigate(`/reservations/${id}/payment`);
    // HU-16
    const handleCancel = (reservation, detailButton) => {
        actionFallbackRef.current = detailButton;
        setCancelTarget(reservation);
    };
    const handleCancelClose = ({ stale }) => {
        setCancelTarget(null);
        // The reservation changed since the list was loaded (e.g. it started):
        // load it again so the list shows its current status.
        if (stale) setReloadKey((k) => k + 1);
    };
    const handleCancelled = (message) => {
        setCancelTarget(null);
        setResultMessage(message);
        // AC-07: reloaded without the loading state, so the list stays on screen
        // and the reservation shows up as "Cancelada".
        setReloadKey((k) => k + 1);
    };
    // HU-27: same as cancelling, the list is loaded again and the stay shows
    // up as "Finalizada".
    const handleFinish = (reservation) => setFinishTarget({ reservation, openedAt: Date.now() });
    const handleFinishClose = ({ stale }) => {
        setFinishTarget(null);
        if (stale) setReloadKey((k) => k + 1);
    };
    const handleFinished = (message) => {
        setFinishTarget(null);
        setResultMessage(message);
        setReloadKey((k) => k + 1);
    };
    // HU-28: a later exit time goes to the payment screen; switching to an
    // open stay reloads the list, where the stay shows without an exit time.
    const handleExtend = (reservation, detailButton) => {
        actionFallbackRef.current = detailButton;
        setExtendTarget({ reservation, openedAt: Date.now() });
    };
    const handleExtendClose = ({ stale }) => {
        setExtendTarget(null);
        if (stale) setReloadKey((k) => k + 1);
    };
    const handleExtended = (message) => {
        setExtendTarget(null);
        setResultMessage(message);
        setReloadKey((k) => k + 1);
    };
    // HU-36 (#491): "Calificar" opens its form, or closes it when it is open
    const handleRate = (id) => {
        setResultMessage('');
        setRatingId((open) => (open === id ? null : id));
    };
    // "Cancelar": the form closes and the focus goes back to "Calificar"
    const handleRateClose = (id, inline) => {
        setRatingId(null);
        pendingFocusRef.current = `${rateFormId(id, inline)}-button`;
    };
    const handleReviewPublished = () => {
        setRatingId(null);
        setResultMessage('Publicamos tu reseña. Gracias por contarnos cómo te fue.');
        setResultCount((count) => count + 1);
        setReloadKey((k) => k + 1);
    };
    // An answer that trying again cannot fix: the list is read again behind
    // the dialog, and when it closes the form closes too. Its button may be
    // gone, so the focus goes to the title (fallbackFocusRef).
    const handleReviewStale = () => setReloadKey((k) => k + 1);
    const handleReviewGone = () => setRatingId(null);
    const rateForm = (r, inline) => (
        <RateReservationForm
            reservation={r}
            idPrefix={rateFormId(r.id, inline)}
            label={`Calificar la reserva ${shortCode(r.id)} en ${r.zone?.name ?? 'la zona'}`}
            fallbackFocusRef={headingRef}
            onClose={() => handleRateClose(r.id, inline)}
            onPublished={handleReviewPublished}
            onStale={handleReviewStale}
            onGone={handleReviewGone}
        />
    );
    // The "Cancelar" or "Terminar estadía" button disappears after the
    // action, so the focus goes to the message, which also makes sure it is
    // read aloud.
    useEffect(() => {
        if (resultMessage) resultMessageRef.current?.focus();
    }, [resultMessage, resultCount]);
    const isFiltered = statusFilter !== 'All';
    const isEmpty = !loading && !error && reservations.length === 0;
    const showList = !loading && !error && reservations.length > 0;

    useEffect(() => {
        if (loading) return;
        if (showList && focusRangeAfterLoad.current) rangeRef.current?.focus();
        focusRangeAfterLoad.current = false;
    }, [loading, showList]);
    const firstShown = (page - 1) * PAGE_SIZE + 1;
    const lastShown = firstShown + reservations.length - 1;
    return (
        <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
            <title>Mis reservas | PARKEA</title>
            <h1 ref={headingRef} tabIndex={-1} className="font-display text-title uppercase text-neutral-900">Mis reservas</h1>
            <p className="mt-1 text-body text-neutral-600">
                Consulta el historial de tus reservas y su estado.
            </p>
            {/* AC-05: a dropdown while the screen is too narrow for the tabs… */}
            <div className="mt-6 md:hidden">
                <label htmlFor="status-filter" className="block text-label text-neutral-700">
                    Filtrar por estado
                </label>
                <select
                    id="status-filter"
                    value={statusFilter}
                    onChange={(e) => handleFilterChange(e.target.value)}
                    className="mt-1 w-full rounded-md border border-neutral-200 bg-white px-3 py-2
text-body text-neutral-900"
                >
                    {STATUS_FILTERS.map(({ value, label }) => (
                        <option key={value} value={value}>
                            {label}
                        </option>
                    ))}
                </select>
            </div>
            {/* …and the tabs once there's room for them. */}
            <div className="mt-6 hidden rounded-lg border border-neutral-200 bg-white px-4 md:block">
                <div
                    role="group"
                    aria-label="Filtrar reservas por estado"
                    className="flex flex-wrap gap-2"
                >
                    {STATUS_FILTERS.map(({ value, label }) => {
                        const selected = statusFilter === value;
                        return (
                            <button
                                key={value}
                                type="button"
                                onClick={() => handleFilterChange(value)}
                                aria-pressed={selected}
                                className={`border-b-2 px-4 py-4 text-label transition-colors ${
                                    selected
                                        ? 'border-parkea-600 font-medium text-parkea-600'
                                        : 'border-transparent text-neutral-600 hover:text-parkea-600'
                                }`}
                            >
                                {label}
                            </button>
                        );
                    })}
                </div>
            </div>
            {/* HU-16 AC-06 */}
            {resultMessage && (
                <p
                    ref={resultMessageRef}
                    tabIndex={-1}
                    role="status"
                    className="mt-4 flex items-start gap-2 rounded-md bg-parkea-50 px-3 py-2 text-caption
text-parkea-700 focus:outline-none"
                >
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {resultMessage}
                </p>
            )}
            <div className="mt-4">
                {loading && (
                    <p role="status" aria-live="polite" className="text-body text-neutral-600">
                        Cargando reservas…
                    </p>
                )}
                {/* AC-11 */}
                {!loading && error && (
                    <div
                        role="alert"
                        className="flex flex-col items-start gap-3 rounded-lg border
border-danger-soft bg-danger-soft p-5"
                    >
                        <p className="flex items-center gap-2 text-body text-danger">
                            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {loadErrorText('No pudimos cargar tu historial de reservas.', error)}
                        </p>
                        <button
                            type="button"
                            onClick={handleRetry}
                            className="flex items-center gap-1.5 rounded-md border border-danger px-3
py-1.5 text-label text-danger transition-colors hover:bg-white"
                        >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            Reintentar
                        </button>
                    </div>
                )}
                {/* AC-08: no reservations at all */}
                {isEmpty && !isFiltered && (
                    <div
                        className="flex flex-col items-start gap-3 rounded-lg border border-neutral-200
bg-white p-5"
                    >
                        <p className="text-body text-neutral-600">Aún no tienes reservas.</p>
                        <button
                            type="button"
                            onClick={() => navigate('/zones')}
                            className="flex items-center gap-2 rounded-md bg-parkea-600 px-4 py-2
text-label text-white transition-colors hover:bg-parkea-700"
                        >
                            <Search className="h-4 w-4" aria-hidden="true" />
                            Explorar zonas
                        </button>
                    </div>
                )}
                {/* AC-09: the active filter returned nothing */}
                {isEmpty && isFiltered && (
                    <div
                        className="flex flex-col items-start gap-3 rounded-lg border border-neutral-200
bg-white p-5"
                    >
                        <p className="text-body text-neutral-600">
                            No hay reservas que coincidan con este filtro.
                        </p>
                        <button
                            type="button"
                            onClick={() => handleFilterChange('All')}
                            className="rounded-md border border-neutral-200 px-4 py-2 text-label
text-neutral-900 transition-colors hover:border-parkea-600
hover:text-parkea-600"
                        >
                            Quitar filtro
                        </button>
                    </div>
                )}
                {showList && (
                    <>
                        {/* Desktop: table, as in the mockup */}
                        <div
                            className="hidden overflow-x-auto rounded-lg border border-neutral-200
bg-white lg:block"
                        >
                            <table className="w-full text-left">
                                <caption className="sr-only">Mis reservas</caption>
                                <thead className="bg-neutral-50 text-caption text-neutral-700">
                                    <tr>
                                        <th scope="col" className="px-5 py-3 font-medium">
                                            Código
                                        </th>
                                        <th scope="col" className="px-4 py-3 font-medium">
                                            Zona y cupo
                                        </th>
                                        <th scope="col" className="px-4 py-3 font-medium">
                                            Vehículo
                                        </th>
                                        <th scope="col" className="px-4 py-3 font-medium">
                                            Fecha y duración
                                        </th>
                                        <th scope="col" className="px-4 py-3 font-medium">
                                            Monto
                                        </th>
                                        <th
                                            scope="col"
                                            className="px-4 py-3 text-center font-medium"
                                        >
                                            Estado
                                        </th>
                                        <th scope="col" className="px-4 py-3 font-medium">
                                            Acciones
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {reservations.map((r) => (
                                        <Fragment key={r.id}>
                                        <tr
                                            ref={trackReservationRow}
                                            className={`border-t border-l-4 border-t-neutral-200
align-middle ${(RESERVATION_STATUS[shownStatus(r, now)] ?? FALLBACK_STATUS).border}`}
                                        >
                                            <td
                                                className="px-5 py-4 font-mono text-label
text-neutral-900"
                                            >
                                                {shortCode(r.id)}
                                            </td>
                                            <td className="px-4 py-4">
                                                <ZoneInfo reservation={r} />
                                            </td>
                                            <td className="px-4 py-4">
                                                <VehicleInfo vehicle={r.vehicle} />
                                            </td>
                                            <td className="px-4 py-4">
                                                <DateInfo reservation={r} now={now} />
                                            </td>
                                            <td className="px-4 py-4">
                                                <AmountInfo reservation={r} now={now} />
                                            </td>
                                            <td className="px-4 py-4">
                                                <StatusInfo reservation={r} now={now} />
                                            </td>
                                            <td className="px-4 py-4">
                                                <Actions
                                                    reservation={r}
                                                    now={now}
                                                    onViewDetails={handleViewDetails}
                                                    onPay={handlePay}
                                                    onCancel={handleCancel}
                                                    onFinish={handleFinish}
                                                    onExtend={handleExtend}
                                                    onRate={handleRate}
                                                    rateOpen={ratingId === r.id}
                                                />
                                            </td>
                                        </tr>
                                        {/* HU-36 AC-01 (#491): the form takes the 7 columns and keeps the color of the reservation */}
                                        {ratingId === r.id && (
                                            <tr className={`border-l-4 ${(RESERVATION_STATUS[shownStatus(r, now)] ?? FALLBACK_STATUS).border}`}>
                                                <td colSpan={7} className="px-5 pb-5">
                                                    <div className="rounded-lg border border-parkea-600 bg-white p-5">{rateForm(r, false)}</div>
                                                </td>
                                            </tr>
                                        )}
                                        </Fragment>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {/* Mobile / tablet: one card per reservation (AC-14) */}
                        <ul className="flex flex-col gap-3 lg:hidden">
                            {reservations.map((r) => (
                                <li
                                    key={r.id}
                                    ref={trackReservationRow}
                                    className={`rounded-lg border border-l-4 border-neutral-200 bg-white
p-4 ${(RESERVATION_STATUS[shownStatus(r, now)] ?? FALLBACK_STATUS).border}`}
                                >
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <p className="font-mono text-label text-neutral-900">
                                            <span className="sr-only">Código </span>
                                            {shortCode(r.id)}
                                        </p>
                                        <StatusInfo reservation={r} now={now} />
                                    </div>
                                    {/* #465: with the options of the accessibility panel,
                                        index.css gives these data wider columns
                                        (data-reservation-details) */}
                                    <div data-reservation-details className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-4">
                                        <ZoneInfo reservation={r} />
                                        <DateInfo reservation={r} now={now} />
                                        <VehicleInfo vehicle={r.vehicle} />
                                        <AmountInfo reservation={r} now={now} />
                                    </div>
                                    <div className="mt-4">
                                        <Actions
                                            reservation={r}
                                            now={now}
                                            onViewDetails={handleViewDetails}
                                            onPay={handlePay}
                                            onCancel={handleCancel}
                                            onFinish={handleFinish}
                                            onExtend={handleExtend}
                                            onRate={handleRate}
                                            rateOpen={ratingId === r.id}
                                            inline
                                        />
                                    </div>
                                    {/* HU-36 AC-01 (#491): the form inside the card */}
                                    {ratingId === r.id && (
                                        <div className="mt-4 border-t border-neutral-200 pt-4">{rateForm(r, true)}</div>
                                    )}
                                </li>
                            ))}
                        </ul>
                        <p className="mt-4 flex items-center gap-1.5 text-caption text-neutral-600">
                            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Los montos estimados pueden variar según el tiempo real de uso.
                        </p>
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                            <p ref={rangeRef} tabIndex={-1} className="text-caption text-neutral-600 focus:outline-none">
                                Mostrando {firstShown}–{lastShown} de {pagination.total} reservas
                            </p>
                            {/* AC-10 */}
                            {pagination.totalPages > 1 && (
                                <nav
                                    aria-label="Paginación de reservas"
                                    className="flex flex-wrap
items-center gap-1.5"
                                >
                                    <PageButton
                                        onClick={() => {
                                            if (page > 1) goToPage(page - 1);
                                        }}
                                        aria-disabled={page === 1 || undefined}
                                    >
                                        Anterior
                                    </PageButton>
                                    {pageItems(page, pagination.totalPages).map((item, i) =>
                                        item === '…' ? (
                                            <span
                                                key={`gap-${i}`}
                                                className="px-1 text-caption
text-neutral-600"
                                                aria-hidden="true"
                                            >
                                                …
                                            </span>
                                        ) : item === page ? (
                                            <span
                                                key={item}
                                                aria-current="page"
                                                className="min-w-9 rounded-md bg-parkea-600 px-3 py-1.5
text-center text-caption font-medium text-white"
                                            >
                                                {item}
                                            </span>
                                        ) : (
                                            <PageButton
                                                key={item}
                                                onClick={() => goToPage(item)}
                                                aria-label={`Página ${item}`}
                                            >
                                                {item}
                                            </PageButton>
                                        ),
                                    )}
                                    <PageButton
                                        onClick={() => {
                                            if (page < pagination.totalPages) goToPage(page + 1);
                                        }}
                                        aria-disabled={page === pagination.totalPages || undefined}
                                    >
                                        Siguiente
                                    </PageButton>
                                </nav>
                            )}
                        </div>
                    </>
                )}
            </div>
            <CancelReservationDialog
                fallbackFocusRef={actionFallbackRef}
                reservation={cancelTarget}
                onClose={handleCancelClose}
                onCancelled={handleCancelled}
            />
            {finishTarget && (
                <FinishStayDialog
                    reservation={finishTarget.reservation}
                    hourlyRate={finishTarget.reservation.appliedHourlyRate}
                    openedAt={finishTarget.openedAt}
                    onClose={handleFinishClose}
                    onFinished={handleFinished}
                />
            )}
            {extendTarget && (
                <ExtendStayDialog
                    fallbackFocusRef={actionFallbackRef}
                    reservation={extendTarget.reservation}
                    hourlyRate={extendTarget.reservation.appliedHourlyRate}
                    paid={extendTarget.reservation.amount}
                    openedAt={extendTarget.openedAt}
                    onClose={handleExtendClose}
                    onExtended={handleExtended}
                />
            )}
        </div>
    );
}
