import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
    AlertCircle,
    AlertTriangle,
    ArrowLeft,
    CalendarCheck,
    CheckCircle2,
    Clock,
    DollarSign,
    MapPin,
    Pencil,
    Phone,
    Power,
    PowerOff,
    RefreshCw,
    SquareParking,
} from 'lucide-react';
import { getAllZones, toggleZone } from '../services/zoneService';
import { getParkingSummary } from '../services/myParkingService';
import { loadErrorText, loadFailure, translateError } from '../utils/errorMessages';
import { COLOMBIA_TIME_ZONE, formatCurrency, formatPhone, formatTime, keepTogether, phoneHref } from '../utils/format';
import { getZoneAvailability, getZoneToggleDialog, getZoneToggleSuccess } from '../utils/zones';
import { todayHoursLabel } from '../utils/zoneHours';
import { vehicleTypeLabel } from '../utils/vehicleTypes';
import { MY_PARKING_PATH } from '../utils/sessionKind';
import {
    AVAILABILITY_BAR,
    AVAILABILITY_TEXT,
    countOf,
    keepShownState,
    reservationsTodayText,
    takenPercent,
    typesOf,
    zoneEditPath,
} from '../utils/myParking';
import ZoneStatusBadge from '../components/ZoneStatusBadge';
import VehicleTypeIcon from '../components/VehicleTypeIcon';
import ConfirmDialog from '../components/ConfirmDialog';
import TodayReservations from '../components/TodayReservations';
import ZonePhotoPanel from '../components/ZonePhotoPanel';
import MyParkingReviews from '../components/MyParkingReviews';
import MyParkingAdmins from '../components/MyParkingAdmins';

const PAGE_CLASS = 'mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6';

const BUTTON = 'flex items-center justify-center gap-2 rounded-md border bg-white px-4 py-2 text-label transition-colors aria-disabled:cursor-wait aria-disabled:opacity-60';

// The answers of the list of zones and of the summary, as the page uses
// them. The list says the zone is theirs and brings its address, hours and
// phone; if only the list fails, the page opens with the summary, which has
// the name and the state. HU-32 AC-08: a zone of someone else is not found.
function pageDataOf(all, summary, id) {
    if (summary.status === 'rejected') {
        if (summary.reason.response?.data?.code === 'ZONE_NOT_FOUND') return { notFound: true };
        return { failure: loadFailure(summary.reason) };
    }
    const zones = all.status === 'fulfilled' ? all.value.data.zones : null;
    const listed = zones?.find((z) => z.id === id);
    if (zones && !listed) return { notFound: true };
    return {
        data: {
            zone: listed ?? summary.value.data.zone,
            summary: summary.value.data,
            zoneCount: zones ? zones.length : null,
        },
    };
}

// AC-02: each vehicle type of the zone with its free spots now. A spot is
// not available with a vehicle in it, or with a reservation (paid or waiting
// for its payment) that starts in the next 40 minutes (the shortest stay of 30
// and the 10 kept between two stays) or that ended less than 10 minutes ago
// (#373), so it is not called "occupied".
function SpotsByType({ spots }) {
    const types = typesOf(spots.vehicleTypes);
    return (
        <section aria-labelledby="spots-title" className="min-w-0 rounded-lg border border-neutral-200 bg-white p-5 sm:p-6">
            <h2 id="spots-title" className="text-title font-display uppercase text-neutral-900">Cupos por tipo</h2>
            <p className="mt-1 text-caption text-neutral-600">
                Un cupo no disponible tiene un vehículo parqueado, o una reserva (pagada o por pagar) que empieza en menos
                de 40 minutos o que terminó hace menos de 10.
            </p>
            {types.length === 0 ? (
                <p className="mt-4 text-body text-neutral-600">Esta zona no tiene tipos de vehículo.</p>
            ) : (
                <ul className="mt-5 space-y-5">
                    {types.map((type) => {
                        const accepting = type.isAccepting !== false;
                        const { state, text } = getZoneAvailability(type.availableSlots, type.totalSlots);
                        return (
                            <li key={type.vehicleType}>
                                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                                    <span className="flex items-center gap-2 text-body font-medium text-neutral-900">
                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-parkea-50 text-parkea-600" aria-hidden="true">
                                            <VehicleTypeIcon type={type.vehicleType} className="h-4 w-4" />
                                        </span>
                                        {vehicleTypeLabel(type.vehicleType)}
                                        <span className="sr-only">:</span>
                                    </span>
                                    {accepting ? (
                                        <span className={`text-label font-medium ${AVAILABILITY_TEXT[state]}`}>{text}</span>
                                    ) : (
                                        <span className="text-caption text-neutral-600">No recibe reservas nuevas</span>
                                    )}
                                </div>
                                <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-100" aria-hidden="true">
                                    <div
                                        className={`h-full rounded-full ${accepting ? AVAILABILITY_BAR[state] : 'bg-neutral-400'}`}
                                        style={{ width: `${takenPercent(type.availableSlots, type.totalSlots)}%` }}
                                    />
                                </div>
                                <p className="mt-1.5 text-caption text-neutral-600">
                                    <span className="font-mono tabular-nums text-neutral-900">{type.availableSlots}</span>{' '}
                                    {type.availableSlots === 1 ? 'libre' : 'libres'} de{' '}
                                    <span className="font-mono tabular-nums">{type.totalSlots}</span> ·{' '}
                                    <span className="font-mono tabular-nums">{type.occupiedSlots}</span> no{' '}
                                    {type.occupiedSlots === 1 ? 'disponible' : 'disponibles'}
                                </p>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}

// AC-01 / AC-02: the address, the hours of today and the phone of the
// parking lot, under the name of the zone
function ZoneFacts({ zone }) {
    const facts = [];
    if (zone.address) {
        facts.push(
            <li key="address" className="flex items-start gap-1.5 wrap-anywhere">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span><span className="sr-only">Dirección: </span>{zone.address}</span>
            </li>,
        );
    }
    if (typeof zone.open24h === 'boolean') {
        facts.push(
            <li key="hours" className="flex items-start gap-1.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{todayHoursLabel(zone)}</span>
            </li>,
        );
    }
    if ('contactPhone' in zone) {
        facts.push(
            <li key="phone" className="flex items-start gap-1.5">
                <Phone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {/* HU-33: a phone that is not of 10 digits shows as it is, without a link */}
                {zone.contactPhone ? (
                    <span>
                        Teléfono del parqueadero:{' '}
                        {phoneHref(zone.contactPhone) ? (
                            <a
                                href={phoneHref(zone.contactPhone)}
                                className="whitespace-nowrap font-medium tabular-nums text-parkea-700 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600"
                            >
                                {formatPhone(zone.contactPhone)}
                            </a>
                        ) : (
                            <span className="whitespace-nowrap font-medium tabular-nums text-neutral-900">{formatPhone(zone.contactPhone)}</span>
                        )}
                    </span>
                ) : (
                    <span>Sin teléfono del parqueadero</span>
                )}
            </li>,
        );
    }
    if (facts.length === 0) return null;
    return <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-1.5 text-body text-neutral-600">{facts}</ul>;
}

// AC-02: one number of the summary of today. The icon goes next to the name,
// so the number has the whole width of the card and does not break with a
// bigger text (#431), as "$ 48.750" did next to the icon at 320 px.
function SummaryCard({ icon: Icon, label, value, detail }) {
    return (
        <div className="min-w-0 rounded-lg border border-neutral-200 bg-white p-5">
            <p className="flex items-center gap-3 text-label text-neutral-600">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-parkea-50 text-parkea-600" aria-hidden="true">
                    <Icon className="h-5 w-5" />
                </span>
                {label}
            </p>
            <p className="mt-3 text-title font-display tabular-nums text-neutral-900">{value}</p>
            <p className="mt-1 text-caption text-neutral-600">{detail}</p>
        </div>
    );
}

function Notice({ tone, icon: Icon, children, ...props }) {
    const colors = {
        success: 'border-parkea-200 bg-parkea-50 text-parkea-700',
        warning: 'border-warning/30 bg-warning-soft text-warning',
        danger: 'border-danger/30 bg-danger-soft text-danger',
    };
    return (
        <p {...props} className={`motion-safe:animate-fade-in flex items-start gap-2 rounded-lg border px-4 py-3 text-label ${colors[tone]}`}>
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{children}</span>
        </p>
    );
}

// HU-35 AC-05 (#489): when the photo was saved or removed while the list of
// zones was read, the list is older than the photo shown, so the zone keeps
// the version shown (null when it was removed)
const keepShownPhoto = (changed, zone, shownZone) => (
    changed && shownZone ? { ...zone, photoVersion: shownZone.photoVersion } : zone
);

// HU-34: the page of one zone in "Mi parqueadero": its summary of today
// (AC-02), "Reservas de hoy" with the search (AC-03, AC-04), the edit form
// (AC-06) and turning it on or off with the dialog of "Gestión de zonas"
// (AC-07).
export default function MyParkingZone() {
    const { id } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState(null); // null | 'not_found' | a failure of loadFailure
    const [refreshing, setRefreshing] = useState(false);
    const [refreshFailure, setRefreshFailure] = useState(null);
    const [updatedAt, setUpdatedAt] = useState(null);
    const [refreshKey, setRefreshKey] = useState(0);

    // HU-21 AC-08: the zone just saved in the edit form
    const [message, setMessage] = useState(() => {
        const saved = location.state?.zoneUpdated;
        if (!saved) return '';
        return `Los cambios de la zona ${saved.name} se guardaron.` + (saved.rateChanged ? ' La nueva tarifa aplica solo a las reservas nuevas.' : '');
    });

    // AC-07: activate or deactivate, with the dialog of HU-19 (#503: the
    // reservations are read when the button is pressed)
    const [dialogOpen, setDialogOpen] = useState(false);
    const [checking, setChecking] = useState(false);
    const [toggling, setToggling] = useState(false);
    const [toggleError, setToggleError] = useState('');
    const [activeReservations, setActiveReservations] = useState(null);
    const [countFailure, setCountFailure] = useState(null);

    // HU-35 AC-05 (#489): each photo saved or removed counts here. A list of
    // zones asked before it keeps the photo shown now, also when it is none
    const photoChanges = useRef(0);
    // #549: each time the state shown changes on this page counts here: when
    // the zone is turned on or off, and when the dialog finds that someone
    // else changed it. An "Actualizar" asked before keeps the state shown now
    const stateChanges = useRef(0);

    const fetchPage = useCallback((isRefresh = false) => {
        const asked = photoChanges.current;
        const askedState = stateChanges.current;
        Promise.allSettled([getAllZones(), getParkingSummary(id)])
            .then(([all, summary]) => {
                const result = pageDataOf(all, summary, id);
                if (result.notFound) {
                    setFetchError('not_found');
                } else if (result.failure) {
                    if (isRefresh) setRefreshFailure(result.failure);
                    else setFetchError(result.failure);
                } else {
                    const changed = asked !== photoChanges.current;
                    const stateChanged = askedState !== stateChanges.current;
                    setData((prev) => {
                        const next = keepShownState(stateChanged, result.data, prev);
                        return { ...next, zone: keepShownPhoto(changed, next.zone, prev?.zone) };
                    });
                    setFetchError(null);
                    setRefreshFailure(null);
                    setUpdatedAt(new Date());
                }
            })
            .finally(() => {
                setLoading(false);
                setRefreshing(false);
            });
    }, [id]);

    useEffect(() => {
        fetchPage();
    }, [fetchPage]);

    // The state of the redirect is cleared, so a reload does not show the
    // message again
    useEffect(() => {
        if (location.state?.zoneUpdated) navigate(location.pathname, { replace: true, state: null });
    }, [location, navigate]);

    const handleRetry = () => {
        setLoading(true);
        setFetchError(null);
        fetchPage();
    };

    // The summary and "Reservas de hoy" are read again, for the people who
    // arrived or reserved since the page opened
    const handleRefresh = () => {
        if (refreshing) return;
        setRefreshing(true);
        setRefreshFailure(null);
        setRefreshKey((key) => key + 1);
        fetchPage(true);
    };

    const zoneId = data?.zone.id;
    const openDialog = async () => {
        // #412: aria-disabled while the reservations are read, so the click still arrives here
        if (checking || toggling) return;
        setToggleError('');
        setMessage('');
        setChecking(true);
        let current = null;
        let failure = null;
        const asked = photoChanges.current;
        try {
            const { data: list } = await getAllZones();
            current = list.zones.find((z) => z.id === zoneId) ?? null;
        } catch (err) {
            failure = loadFailure(err);
        }
        const changed = asked !== photoChanges.current;
        // #549: the dialog reads the state again. If someone else changed it,
        // an "Actualizar" asked before does not bring back the one from before
        if (current && current.isActive !== data.zone.isActive) stateChanges.current += 1;
        if (current) setData((prev) => ({ ...prev, zone: keepShownPhoto(changed, { ...prev.zone, ...current }, prev.zone) }));
        setActiveReservations(current ? Number(current.activeReservations) || 0 : null);
        setCountFailure(failure);
        setChecking(false);
        setDialogOpen(true);
    };

    const closeDialog = useCallback(() => {
        setDialogOpen(false);
        setToggleError('');
    }, []);

    // HU-35 AC-05: the new photo shows at once
    const handlePhotoVersion = (photoVersion) => {
        photoChanges.current += 1;
        setData((prev) => ({ ...prev, zone: { ...prev.zone, photoVersion } }));
    };

    const handleConfirmToggle = async () => {
        setToggling(true);
        setToggleError('');
        try {
            const { data: answer } = await toggleZone(zoneId, !data.zone.isActive);
            const isActive = answer.zone.isActive;
            stateChanges.current += 1;
            setData((prev) => ({
                ...prev,
                zone: { ...prev.zone, isActive },
                summary: { ...prev.summary, zone: { ...prev.summary.zone, isActive } },
            }));
            setMessage(getZoneToggleSuccess(answer.zone));
            setDialogOpen(false);
        } catch (err) {
            setToggleError(translateError(err.response?.data?.code));
        } finally {
            setToggling(false);
        }
    };

    if (loading || fetchError) {
        const notFound = fetchError === 'not_found';
        return (
            <div className={PAGE_CLASS}>
                <title>Mi parqueadero | PARKEA</title>
                <h1 className="text-title font-display uppercase text-neutral-900">Mi parqueadero</h1>
                {loading ? (
                    <p role="status" aria-live="polite" className="mt-6 rounded-lg border border-neutral-200 bg-white p-6 text-body text-neutral-600">
                        Cargando la zona…
                    </p>
                ) : (
                    <div role="alert" className="motion-safe:animate-fade-in mt-6 flex flex-col items-start gap-3 rounded-lg border border-neutral-200 bg-white p-6">
                        <p className="flex items-center gap-2 text-body text-danger">
                            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {notFound
                                ? 'No encontramos esta zona entre las tuyas. Puede que el enlace esté incompleto o que ya no la administres.'
                                : loadErrorText('No pudimos cargar la zona.', fetchError)}
                        </p>
                        <div className="flex flex-wrap gap-3">
                            {!notFound && (
                                <button
                                    type="button"
                                    onClick={handleRetry}
                                    className="flex items-center gap-1.5 rounded-md border border-danger px-3 py-1.5 text-label text-danger transition-colors hover:bg-danger-soft"
                                >
                                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                                    Reintentar
                                </button>
                            )}
                            <Link
                                to={MY_PARKING_PATH}
                                className="flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                            >
                                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                                Volver a Mi parqueadero
                            </Link>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    const { zone, summary, zoneCount } = data;
    const { spots, reservationsToday, incomeToday } = summary;

    // HU-19 AC-08: the warning counts reservations. #503: without the
    // count, deactivating also says why it is missing
    const dialog = getZoneToggleDialog({ ...zone, activeReservations });
    if (countFailure && zone.isActive) {
        dialog.message += ` ${loadErrorText('No pudimos consultar el número de reservas.', countFailure, null)}`;
    }

    return (
        <div className={PAGE_CLASS}>
            <title>{`${zone.name} | Mi parqueadero | PARKEA`}</title>

            {/* With one zone, "Mi parqueadero" opens it directly, so there is nothing to go back to */}
            {zoneCount !== 1 && (
                <Link
                    to={MY_PARKING_PATH}
                    className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-label text-parkea-700 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600"
                >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Mis zonas
                </Link>
            )}

            <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                    {/* On a phone the name and its data take the whole width */}
                    <span
                        className={`hidden h-12 w-12 shrink-0 items-center justify-center rounded-full sm:flex ${zone.isActive ? 'bg-parkea-50 text-parkea-600' : 'bg-danger-soft text-danger'}`}
                        aria-hidden="true"
                    >
                        <SquareParking className="h-6 w-6" />
                    </span>
                    <div className="min-w-0">
                        {zoneCount === 1 && (
                            <p className="text-caption font-medium uppercase tracking-wide text-parkea-700">Mi parqueadero</p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <h1 className="text-title font-display uppercase text-neutral-900 wrap-anywhere">{zone.name}</h1>
                            <ZoneStatusBadge isActive={zone.isActive} />
                        </div>
                        <ZoneFacts zone={zone} />
                    </div>
                </div>

                <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center xl:justify-end">
                    <button
                        type="button"
                        onClick={handleRefresh}
                        aria-disabled={refreshing || undefined}
                        className={`${BUTTON} border-neutral-200 text-neutral-900 hover:border-parkea-600 hover:text-parkea-600`}
                    >
                        <RefreshCw className={`h-4 w-4 ${refreshing ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
                        {refreshing ? 'Actualizando…' : 'Actualizar'}
                    </button>
                    <Link to={zoneEditPath(zone.id)} className={`${BUTTON} border-parkea-600 text-parkea-600 hover:bg-parkea-50`}>
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        Editar zona
                    </Link>
                    <button
                        type="button"
                        onClick={openDialog}
                        aria-disabled={checking || undefined}
                        className={`${BUTTON} ${zone.isActive ? 'border-danger text-danger hover:bg-danger-soft' : 'border-parkea-600 text-parkea-600 hover:bg-parkea-50'}`}
                    >
                        {zone.isActive ? <PowerOff className="h-4 w-4" aria-hidden="true" /> : <Power className="h-4 w-4" aria-hidden="true" />}
                        {zone.isActive ? 'Desactivar zona' : 'Activar zona'}
                    </button>
                </div>
            </div>

            <div className="mt-5 space-y-3">
                <div role="status" aria-live="polite">
                    {message && (
                        <Notice tone="success" icon={CheckCircle2}>{message}</Notice>
                    )}
                </div>
                {!zone.isActive && (
                    <Notice tone="warning" icon={AlertTriangle}>
                        Esta zona está inactiva: no aparece en la lista pública ni recibe reservas nuevas. Las reservas que ya
                        tiene siguen válidas hasta que terminen.
                    </Notice>
                )}
                {refreshFailure && (
                    <Notice tone="danger" icon={AlertCircle} role="alert">
                        {loadErrorText('No pudimos actualizar los datos.', refreshFailure)}
                    </Notice>
                )}
            </div>

            {/* AC-02: the summary of today */}
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
                <SummaryCard
                    icon={SquareParking}
                    label="Cupos libres ahora"
                    value={`${spots.availableSlots} de ${spots.totalSlots}`}
                    detail={`${countOf(spots.occupiedSlots, 'cupo no disponible', 'cupos no disponibles')} en este momento`}
                />
                <SummaryCard
                    icon={CalendarCheck}
                    label="Reservas de hoy"
                    value={reservationsToday.total}
                    detail={reservationsTodayText(reservationsToday)}
                />
                <SummaryCard
                    icon={DollarSign}
                    label="Ingresos de hoy"
                    value={formatCurrency(incomeToday)}
                    detail="De pagos simulados: no son cobros reales"
                />
            </div>
            {updatedAt && (
                <p className="mt-2 text-caption text-neutral-600">
                    Actualizado a las {keepTogether(formatTime(updatedAt, COLOMBIA_TIME_ZONE))}
                </p>
            )}

            {/* On a phone the photo goes last, after the reservations of the
                day; on a wide screen, under the spots */}
            <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
                <SpotsByType spots={spots} />
                <TodayReservations zoneId={zone.id} refreshKey={refreshKey} className="lg:col-start-2 lg:row-span-2 lg:row-start-1" />
                {/* HU-35 AC-01: only when the list of zones said the
                    version of its photo; without the list it is unknown */}
                {'photoVersion' in zone && (
                    <ZonePhotoPanel zone={zone} onPhotoVersion={handlePhotoVersion} className="lg:col-start-1 lg:row-start-2" />
                )}
            </div>

            {/* HU-36 AC-06 (#491): the reviews of the zone, at the whole width */}
            <div className="mt-6">
                <MyParkingReviews zoneId={zone.id} />
            </div>

            {/* HU-38 (#494): who administers the zone, and invite someone */}
            <div className="mt-6">
                <MyParkingAdmins zoneId={zone.id} />
            </div>

            <ConfirmDialog
                open={dialogOpen}
                variant={dialog.variant}
                title={dialog.title}
                message={dialog.message}
                confirmLabel={dialog.confirmLabel}
                cancelLabel="Cancelar"
                confirming={toggling}
                error={toggleError}
                onConfirm={handleConfirmToggle}
                onCancel={closeDialog}
            />
        </div>
    );
}
