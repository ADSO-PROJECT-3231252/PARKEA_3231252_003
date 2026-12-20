import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import {
    MapPin,
    Banknote,
    Users,
    Calendar,
    Clock,
    Car,
    ChevronDown,
    Map,
    ArrowLeft,
    CalendarCheck,
    AlertCircle,
    RefreshCw,
    Info,
    Phone,
} from 'lucide-react';
import { getZone } from '../services/zoneService';
import { getVehicles } from '../services/vehicleService';
import { createReservation, hasPendingBalance } from '../services/reservationService';
import { useSpotsForHours } from '../hooks/useSpotsForHours';
import SpotsForHours from '../components/SpotsForHours';
import ZonePhoto from '../components/ZonePhoto';
import { zonePhotoUrl } from '../utils/zonePhoto';
import ZoneRating from '../components/ZoneRating';
import ZoneReviews from '../components/ZoneReviews';
import useZoneReviews from '../hooks/useZoneReviews';
import { formatCurrency, formatDuration, formatPhone, phoneHref } from '../utils/format';
import { acceptedTypesOf, getZoneAvailability, joinTypes, zoneTypeOf } from '../utils/zones';
import { VEHICLE_TYPES, vehicleTypeLabel, vehicleTypePlural } from '../utils/vehicleTypes';
// #428: "Sin placa" for a bicycle
import { plateText } from '../utils/vehicleIdentity';
import VehicleTypeIcon from '../components/VehicleTypeIcon';
import { REQUIRED_MESSAGE } from '../utils/validators';
import { loadErrorText, loadFailure, MAX_ACTIVE_VEHICLES, translateError } from '../utils/errorMessages';
import {
    closingOf,
    colombiaTime,
    dayHoursLine,
    entryProblem,
    exitProblem,
    formatHour,
    groupedWeekHours,
    highlightedDay,
    hoursErrorMessage,
    hoursSentence,
    lastEntry,
    openingOfDay,
} from '../utils/zoneHours';

// Same palette used by Zones.jsx's ZoneCard badge, reused here so the
// availability badge looks identical across both screens.
const BADGE_CLASSES = {
    full: 'bg-danger-soft text-danger',
    almost: 'bg-warning-soft text-warning',
    available: 'bg-parkea-50 text-parkea-600',
    inactive: 'bg-danger-soft text-danger',
};

const MAX_ADVANCE_HOURS = 48; // AC-19
const MIN_DURATION_MINUTES = 30; // AC-07
const MAX_DURATION_MINUTES = 24 * 60; // AC-07

function combineDateTime(date, time) {
    if (!date || !time) return null;
    const d = new Date(`${date}T${time}`);
    return Number.isNaN(d.getTime()) ? null : d;
}

// HU-29: the hours of the day picked in a date field (null for a zone open
// 24 hours, a closed day or no date yet), for the limits of the time fields
function hoursOfDate(zone, date) {
    if (!zone || zone.open24h || !date) return null;
    const noon = combineDateTime(date, '12:00');
    return noon ? openingOfDay(zone, noon).hours : null;
}

// HU-29 AC-06 / #430: the hours of the week as a short list, each day next to
// its hours. The day of the entry (or today, with no entry date) goes on its
// own, highlighted, with its hours in a line under the title. The dot is only
// decoration: every item says its hours or "Cerrada" in words.
function ZoneHours({ zone, entry }) {
    const highlighted = highlightedDay(entry);
    return (
        <section aria-labelledby="zone-hours-title" className="mt-4 rounded-lg border border-neutral-200 bg-white p-5">
            <h2 id="zone-hours-title" className="flex items-center gap-2 text-label font-medium text-neutral-900">
                <Clock className="h-4 w-4 shrink-0 text-parkea-600" aria-hidden="true" />
                Horario de la zona
            </h2>
            {zone.open24h ? (
                <p className="mt-2 text-body text-neutral-700">Abierta 24 horas, todos los días.</p>
            ) : (
                <>
                    <p className="mt-1 text-body text-neutral-700">{dayHoursLine(zone, highlighted)}</p>
                    {/* On a phone the hours go under the day; from 640 px the three
                        columns (dot, days, hours) line up across the items */}
                    <ul className="mt-3 grid gap-y-1 sm:grid-cols-[auto_auto_minmax(0,1fr)]">
                        {groupedWeekHours(zone, highlighted.day).map((group) => (
                            <li
                                key={group.key}
                                className={`grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 rounded-md px-2 py-1.5 text-body sm:col-span-3 sm:grid-cols-subgrid ${group.highlighted ? 'bg-parkea-50' : ''}`}
                            >
                                {/* The dot stays in the middle of the first line, whatever the text size */}
                                <span aria-hidden="true" className="flex h-[1lh] items-center">
                                    <span className={`h-2.5 w-2.5 rounded-full border-2 ${group.open ? 'border-parkea-600 bg-parkea-600' : 'border-neutral-600'}`} />
                                </span>
                                <span className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${group.highlighted ? 'font-medium text-neutral-900' : 'text-neutral-700'}`}>
                                    {group.days}
                                    {group.highlighted &&
                                        (highlighted.today ? (
                                            <>
                                                <span className="sr-only">, </span>
                                                <span className="shrink-0 whitespace-nowrap rounded-full bg-parkea-600 px-2 py-0.5 text-caption font-medium text-white">
                                                    Hoy
                                                </span>
                                            </>
                                        ) : (
                                            <span className="sr-only">, día de la entrada</span>
                                        ))}
                                </span>
                                <span className="sr-only">, </span>
                                <span className={`col-start-2 sm:col-start-auto sm:ml-3 ${group.open ? 'text-neutral-900' : 'text-neutral-600'}`}>
                                    {group.text}
                                </span>
                            </li>
                        ))}
                    </ul>
                    <p className="mt-3 text-caption text-neutral-600">
                        Toda la reserva debe quedar dentro del horario de su día, con la entrada al menos 30 minutos antes del cierre.
                    </p>
                </>
            )}
        </section>
    );
}

// HU-31 AC-11: none of the vehicles of the user is of a type the zone
// accepts. It offers the zones for each type the user has (the list with that
// filter, AC-09) and registering a vehicle, which comes back here (#217).
// #500: with the most vehicles allowed, registering one would only end in the
// 409 after the whole form, so it says so and sends to "Mis vehículos"
// instead, as that screen does (#389).
function NoVehicleFits({ zone, acceptedTypes, ownTypes, atVehicleLimit, typeTurnedOff, vehicleAdded, turnedOffRef }) {
    // AC-12: the form disappeared because the type was turned off meanwhile,
    // so the focus goes to the message that says it
    useEffect(() => {
        if (typeTurnedOff) turnedOffRef.current?.focus();
    }, [typeTurnedOff, turnedOffRef]);

    return (
        <div className="mt-6 flex flex-col items-start gap-3 rounded-lg border border-neutral-200 bg-white p-5">
            {typeTurnedOff && (
                <p ref={turnedOffRef} tabIndex={-1} role="alert" className="flex items-center gap-2 text-body text-danger focus:outline-none">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Esta zona dejó de recibir {vehicleTypePlural(typeTurnedOff)}.
                </p>
            )}
            {vehicleAdded && (
                <p role="status" className="text-body text-parkea-700">
                    Vehículo registrado correctamente.
                </p>
            )}
            <p className="text-body text-neutral-700">
                {acceptedTypes.length > 0
                    ? `Esta zona recibe ${joinTypes(acceptedTypes)}, y ninguno de tus vehículos es de ${acceptedTypes.length === 1 ? 'ese tipo' : 'esos tipos'}.`
                    : 'Esta zona no está recibiendo reservas en este momento.'}
            </p>
            {atVehicleLimit && (
                <p id="reserve-vehicle-limit-notice" className="flex items-start gap-1.5 text-caption text-neutral-600">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Tienes el máximo de {MAX_ACTIVE_VEHICLES} vehículos. Elimina uno para registrar otro.
                </p>
            )}
            <div className="flex flex-wrap gap-3">
                {ownTypes.map((type) => (
                    <Link
                        key={type}
                        to={`/zones?type=${type}`}
                        className="press flex items-center gap-2 rounded-md bg-parkea-600 px-4 py-2 text-label text-white transition-colors hover:bg-parkea-700"
                    >
                        <Map className="h-4 w-4" aria-hidden="true" />
                        Ver zonas para {vehicleTypePlural(type)}
                    </Link>
                ))}
                {atVehicleLimit ? (
                    <Link
                        to="/vehicles"
                        aria-describedby="reserve-vehicle-limit-notice"
                        className="flex items-center gap-2 rounded-md border border-neutral-200 px-4 py-2 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                    >
                        <Car className="h-4 w-4" aria-hidden="true" />
                        Mis vehículos
                    </Link>
                ) : (
                    // #217: after saving the vehicle, the app comes back here
                    <Link
                        to="/vehicles/new"
                        state={{ returnTo: `/reserve/${zone.id}` }}
                        className="flex items-center gap-2 rounded-md border border-neutral-200 px-4 py-2 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                    >
                        <Car className="h-4 w-4" aria-hidden="true" />
                        Registrar un vehículo
                    </Link>
                )}
            </div>
        </div>
    );
}

export default function ReserveSpot() {
    const { zoneId } = useParams();
    const navigate = useNavigate();
    const location = useLocation();

    // #217: back from adding the first vehicle (HU-10 AC-07). The redirect
    // state is cleared so a page refresh doesn't show the message again.
    // HU-31 AC-11: also back from adding a vehicle that the zone accepts,
    // with its id, so it is the one chosen.
    const [returned] = useState(() => ({
        vehicleAdded: Boolean(location.state?.vehicleAdded),
        vehicleId: typeof location.state?.vehicleId === 'string' ? location.state.vehicleId : null,
    }));
    useEffect(() => {
        if (location.state?.vehicleAdded) navigate(location.pathname, { replace: true, state: null });
    }, [location, navigate]);

    const [zone, setZone] = useState(null);
    // HU-36 AC-05 (#491): the reviews of the zone, read on their own
    const reviews = useZoneReviews(zoneId);
    const reviewsHeadingRef = useRef(null);
    const [zoneLoading, setZoneLoading] = useState(true);
    const [zoneError, setZoneError] = useState(false);

    const [vehicles, setVehicles] = useState([]);
    const [vehiclesLoading, setVehiclesLoading] = useState(true);
    const [vehiclesError, setVehiclesError] = useState(false);

    const [form, setForm] = useState({
        // HU-31 AC-10: the vehicle the user picked; the one used is `chosen`
        vehicleId: returned.vehicleId ?? '',
        startDate: '',
        startTime: '',
        endDate: '',
        endTime: '',
        openEnded: false, // HU-27: no exit time
    });
    const [errors, setErrors] = useState({});
    const [serverErrorCode, setServerErrorCode] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [pendingBalance, setPendingBalance] = useState(false);

    useEffect(() => {
        let active = true;

        async function checkBalance() {
            try {
                const hasBalance = await hasPendingBalance();
                if (active) setPendingBalance(hasBalance);
            } catch {
                // The reservation endpoint still checks the balance on submit.
            }
        }

        checkBalance();
        return () => { active = false; };
    }, []);

    // HU-31 AC-12: the type of the vehicle that the zone stopped accepting
    // while the screen was open
    const [typeTurnedOff, setTypeTurnedOff] = useState(null);
    const turnedOffRef = useRef(null);

    // It returns the request, so the screen can act once the zone is read
    const fetchZone = useCallback(() => {
        return getZone(zoneId)
            .then(({ data }) => {
                setZone(data.zone);
                setZoneError(false);
            })
            .catch((err) => setZoneError(loadFailure(err)))
            .finally(() => setZoneLoading(false));
    }, [zoneId]);

    // HU-31 AC-12: the zone stopped taking `type` while the screen was open.
    // The vehicle field says so; once the zone is read again, another vehicle
    // that fits is chosen, or the screen says that none fits (AC-11).
    const typeWentOff = useCallback((type) => {
        setErrors((prev) => ({
            ...prev,
            vehicle: `Esta zona ya no recibe ${vehicleTypePlural(type)}. Revisa el vehículo elegido y la tarifa antes de reservar.`,
        }));
        setTypeTurnedOff(type);
    }, []);

    const fetchVehicleList = useCallback(() => {
        getVehicles()
            .then(({ data }) => {
                // AC-03: the list already comes with the default vehicle
                // first, so the first one that fits is chosen (HU-31 AC-10)
                setVehicles(data.vehicles);
                setVehiclesError(false);
            })
            .catch((err) => setVehiclesError(loadFailure(err)))
            .finally(() => setVehiclesLoading(false));
    }, []);

    useEffect(() => {
        fetchZone();
        fetchVehicleList();
    }, [fetchZone, fetchVehicleList]);

    // Same handleRetry pattern already used in VehicleList.jsx: the reset
    // (loading=true, error=false) lives here, in the click handler, never
    // synchronously inside the effect itself, which is what triggered the
    // "setState synchronously within an effect" warning.
    const handleRetryZone = () => {
        setZoneLoading(true);
        setZoneError(false);
        fetchZone();
    };

    const handleRetryVehicles = () => {
        setVehiclesLoading(true);
        setVehiclesError(false);
        fetchVehicleList();
    };

    const handleChange = (e) => {
        const { name, value, type, checked } = e.target;
        setForm((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
        // HU-27: without an exit time, its error no longer applies.
        if (name === 'openEnded' && checked) setErrors((prev) => ({ ...prev, end: undefined }));
        // Another vehicle takes the error of the one before away
        if (name === 'vehicleId') setErrors((prev) => ({ ...prev, vehicle: undefined }));
        // HU-29: a date or time that changes takes its old error away; the
        // hours of the zone are checked again below as it is typed
        const field = { startDate: 'start', startTime: 'start', endDate: 'end', endTime: 'end' }[name];
        if (field) setErrors((prev) => ({ ...prev, [field]: undefined }));
    };

    // HU-31 AC-10: only a vehicle of a type the zone accepts can be chosen.
    // The one picked, or else the first one that fits. Derived, so when the
    // zone is read again (AC-12) a vehicle that no longer fits is replaced.
    const fits = (vehicle) => Boolean(zoneTypeOf(zone, vehicle.vehicleType));
    const chosen = vehicles.find((v) => v.id === form.vehicleId && fits(v)) ?? vehicles.find(fits) ?? null;
    // Its type in the zone: its spots, free spots and rate
    const zoneType = chosen ? zoneTypeOf(zone, chosen.vehicleType) : null;

    const startDateTime = combineDateTime(form.startDate, form.startTime);
    const endDateTime = combineDateTime(form.endDate, form.endTime);

    // AC-09/AC-10: only compute duration/cost once both ends form a valid range
    // otherwise showing a number here would be meaningless.
    const hasValidRange = Boolean(startDateTime && endDateTime && endDateTime > startDateTime);
    let durationLabel = '';
    let hoursDecimal = 0;
    let hoursLabel = '';

    if (hasValidRange && zoneType) {
        durationLabel = formatDuration(startDateTime, endDateTime);
        const totalMinutes = Math.round((endDateTime - startDateTime) / 60000);
        hoursDecimal = totalMinutes / 60;
        hoursLabel = Number.isInteger(hoursDecimal)
            ? `${hoursDecimal} ${hoursDecimal === 1 ? 'hora' : 'horas'}`
            : durationLabel;
    }

    // HU-27 AC-03: an open stay shows its summary as soon as the entry is set;
    // only the first hour is paid to confirm it.
    const showSummary = Boolean(zoneType) && (form.openEnded ? Boolean(startDateTime) : hasValidRange);

    // HU-29 AC-03 / AC-06: the hours of the zone are checked as the dates are
    // typed, so the problem shows before sending. The exit is only checked
    // once the entry fits.
    const startHoursProblem = zone && startDateTime ? entryProblem(zone, startDateTime) : null;
    const endHoursProblem =
        zone && !form.openEnded && !startHoursProblem && hasValidRange ? exitProblem(zone, startDateTime, endDateTime) : null;
    // AC-04: an open stay ends at the closing time of its day at the latest
    const openStayClosing = zone && form.openEnded && startDateTime && !startHoursProblem ? closingOf(zone, startDateTime) : null;
    // How the open stay ends: in the summary, and at the end of the line
    // under "Tiempo indefinido"
    let openStayEnd = 'Hasta el cierre de la zona';
    let openStayHelpEnd = '. Termina a más tardar a la hora de cierre de la zona.';
    if (zone?.open24h) {
        openStayEnd = 'Máximo 24 horas';
        openStayHelpEnd = ' (máximo 24 horas).';
    } else if (openStayClosing) {
        const closing = formatHour(colombiaTime(openStayClosing));
        openStayEnd = `Hasta las ${closing} como máximo`;
        openStayHelpEnd = `. Termina a más tardar a las ${closing}, cuando cierra la zona.`;
    }
    // The limits of the time fields, for the browsers that show them
    const startDayHours = hoursOfDate(zone, form.startDate);
    const endDayHours = form.endDate === form.startDate ? startDayHours : null;
    // The hours of the day of the entry, under it, once it fits
    const startOpening = zone && !zone.open24h && startDateTime && !startHoursProblem ? openingOfDay(zone, startDateTime) : null;
    const startDayNote = startOpening ? hoursSentence({ day: startOpening.day, ...startOpening.hours }) : null;

    // #375: the free spots for the chosen hours, asked once they are valid as
    // they would be sent (the duration and the hours of the zone; the entry
    // in the past or too far ahead is checked when it asks, since it depends
    // on the time). It only informs: the API decides when the form is sent.
    let hoursToAsk = null;
    if (zone && startDateTime && !startHoursProblem) {
        const minutes = hasValidRange ? Math.round((endDateTime - startDateTime) / 60000) : 0;
        if (form.openEnded) {
            hoursToAsk = { startTime: startDateTime.toISOString(), openEnded: true };
        } else if (minutes >= MIN_DURATION_MINUTES && minutes <= MAX_DURATION_MINUTES && !endHoursProblem) {
            hoursToAsk = { startTime: startDateTime.toISOString(), endTime: endDateTime.toISOString() };
        }
    }
    // HU-31 AC-10: the free spots of the type of the chosen vehicle
    const spots = useSpotsForHours(zoneId, zoneType?.vehicleType ?? null, zone?.isActive === false ? null : hoursToAsk);

    // HU-31 AC-10: the rate of the type of the chosen vehicle. The answer for
    // the chosen hours has the rate the reservation would keep, also when it
    // changed after the zone was read
    const hourlyRate = spots.state === 'done' && spots.hourlyRate != null ? spots.hourlyRate : zoneType?.hourlyRate;
    const estimatedCost = hasValidRange && zoneType ? Math.round(hoursDecimal * Number(hourlyRate)) : 0;

    // HU-31 AC-12: the free spots answered that the type was turned off after
    // the page opened (before sending the reservation)
    const typeGoneForSpots = spots.state === 'error' && spots.code === 'VEHICLE_TYPE_NOT_ACCEPTED' ? (zoneType?.vehicleType ?? null) : null;
    useEffect(() => {
        if (!typeGoneForSpots) return;
        fetchZone().then(() => typeWentOff(typeGoneForSpots));
    }, [typeGoneForSpots, fetchZone, typeWentOff]);

    const validate = () => {
        const newErrors = {};
        const now = new Date();

        if (!chosen) {
            newErrors.vehicle = REQUIRED_MESSAGE;
        }

        if (!startDateTime) {
            newErrors.start = REQUIRED_MESSAGE;
        } else if (startDateTime <= now) {
            newErrors.start = translateError('START_TIME_IN_PAST');
        } else if (startDateTime - now > MAX_ADVANCE_HOURS * 60 * 60 * 1000) {
            newErrors.start = translateError('RESERVATION_TOO_FAR_AHEAD');
        } else if (startHoursProblem) {
            // HU-29 AC-03: a closed day or outside the hours of that day
            newErrors.start = startHoursProblem;
        }

        if (form.openEnded) {
            // HU-27 AC-02: no exit time to check
        } else if (!endDateTime) {
            newErrors.end = REQUIRED_MESSAGE;
        } else if (startDateTime && endDateTime <= startDateTime) {
            newErrors.end = translateError('END_BEFORE_START');
        } else if (startDateTime) {
            const totalMinutes = Math.round((endDateTime - startDateTime) / 60000);
            if (totalMinutes < MIN_DURATION_MINUTES || totalMinutes > MAX_DURATION_MINUTES) {
                newErrors.end = translateError('INVALID_DURATION');
            } else if (endHoursProblem) {
                // HU-29 AC-03: the exit after the closing time of that day
                newErrors.end = endHoursProblem;
            }
        }

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        // #412: the button is aria-disabled while it waits, so a second Enter or click still arrives here
        if (submitting || zone.isActive === false) return;
        setServerErrorCode('');
        if (!validate()) return;

        setSubmitting(true);
        try {
            const { data } = await createReservation({
                zoneId,
                vehicleId: chosen.id,
                startTime: startDateTime.toISOString(),
                // HU-27: an open stay is sent without an exit time
                ...(form.openEnded ? { openEnded: true } : { endTime: endDateTime.toISOString() }),
            });
            // AC-12: redirect to the confirmation screen (HU-15).
            navigate(`/reservations/${data.reservation.id}`);
        } catch (err) {
            const code = err.response?.data?.code;
            // AC-08/AC-14: these are only detectable server-side (need the vehicle's
            // other reservations, or a live lock on the zone's spots) the client
            // validation above can never catch them on its own.
            if (code === 'START_TIME_IN_PAST' || code === 'RESERVATION_TOO_FAR_AHEAD') {
                setErrors((prev) => ({ ...prev, start: translateError(code) }));
            } else if (code === 'END_BEFORE_START' || code === 'INVALID_DURATION') {
                setErrors((prev) => ({ ...prev, end: translateError(code) }));
            } else if (code === 'VEHICLE_RESERVATION_OVERLAP' || code === 'VEHICLE_NOT_FOUND') {
                setErrors((prev) => ({ ...prev, vehicle: translateError(code) }));
            } else if (code === 'VEHICLE_TYPE_NOT_ACCEPTED') {
                // HU-31 AC-12: the type was turned off meanwhile
                typeWentOff(chosen.vehicleType);
                fetchZone();
            } else if (code === 'OUTSIDE_ZONE_HOURS' || code === 'ZONE_CLOSED_THAT_DAY') {
                // HU-29 AC-03: the hours may have changed since the page opened;
                // the message shows the hours of that day
                setErrors((prev) => ({
                    ...prev,
                    start: hoursErrorMessage(code, err.response.data.hours) ?? translateError(code),
                }));
            } else if (code === 'ZONE_INACTIVE') {
                setZone((prev) => ({ ...prev, isActive: false }));
                fetchZone();
            } else {
                // #375: the room was taken meanwhile, so the line under the
                // hours asks again
                if (code === 'NO_SPOTS_AVAILABLE') spots.refresh();
                // NO_SPOTS_AVAILABLE (AC-14), ZONE_NOT_FOUND,
                // MISSING_REQUIRED_FIELDS, PENDING_BALANCE (HU-27 AC-11),
                // TOO_MANY_PENDING_RESERVATIONS (#299), or any other error shown in the banner.
                setServerErrorCode(code ?? 'NO_RESPONSE');
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleBack = () => navigate('/zones'); // AC-11: explicit route, not navigate(-1)

    if (zoneLoading || vehiclesLoading) {
        return (
            <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
                <title>Reservar cupo | PARKEA</title>
                <p role="status" aria-live="polite" className="text-body text-neutral-600">
                    Cargando…
                </p>
            </div>
        );
    }

    if (zoneError || !zone) {
        return (
            <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
                <title>Reservar cupo | PARKEA</title>
                <h1 className="text-title font-display uppercase text-neutral-900">Reservar cupo</h1>
                <div role="alert" className="motion-safe:animate-fade-in mt-6 flex flex-col items-start gap-3 rounded-lg border border-danger-soft bg-danger-soft p-5">
                    <p className="flex items-center gap-2 text-body text-danger">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {loadErrorText('No pudimos cargar esta zona.', zoneError, null)}
                    </p>
                    <div className="flex gap-3">
                        <button
                            type="button"
                            onClick={handleRetryZone}
                            className="flex items-center gap-1.5 rounded-md border border-danger px-3 py-1.5 text-label text-danger transition-colors hover:bg-white"
                        >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            Reintentar
                        </button>
                        <Link
                            to="/zones"
                            className="rounded-md border border-neutral-200 px-3 py-1.5 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                        >
                            Volver a zonas
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    // HU-31 AC-10: the spots now of the type of the chosen vehicle (of the
    // whole zone while there is none, when the vehicles could not be loaded)
    const spotsNow = zoneType ?? zone;
    const availability = getZoneAvailability(spotsNow.availableSlots, spotsNow.totalSlots, zone.isActive);
    const typePlural = zoneType ? vehicleTypePlural(zoneType.vehicleType) : null;
    const acceptedTypes = acceptedTypesOf(zone);

    // AC-01: the zone, read-only. #491: also on the screens without a form
    // (no vehicles, or none the zone accepts), so its reviews help to decide
    const zoneCard = (
        <div className="mt-6 flex flex-col gap-4 rounded-lg border border-neutral-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className={`flex min-w-0 gap-3 ${zonePhotoUrl(zone) ? 'flex-col min-[480px]:flex-row min-[480px]:items-start' : 'items-start'}`}>
                {/* HU-35 AC-03: the small version of its photo, which opens
                    large, instead of the icon */}
                <ZonePhoto
                    zone={zone}
                    className="aspect-[4/3] w-full max-w-60 shrink-0 min-[480px]:w-32"
                    fallback={
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-parkea-50 text-parkea-600">
                            <MapPin className="h-5 w-5" aria-hidden="true" />
                        </span>
                    }
                />
                <div className="min-w-0">
                    <h2 className="break-words text-subtitle-sm font-display uppercase text-neutral-900">{zone.name}</h2>
                    {zone.address && <p className="break-words text-body text-neutral-600">{zone.address}</p>}
                    {/* HU-36 (#491): the average of its visible reviews */}
                    <ZoneRating zone={zone} />
                    {/* HU-33 AC-09: the public phone of the parking lot, never
                        the personal phone of its owner */}
                    {zone.contactPhone && (
                        <p className="flex items-start gap-1.5 text-body text-neutral-600">
                            {/* The icon is centered on the first line, and the text
                                wraps beside it, also with a bigger text (#465) */}
                            <span className="flex h-[1.6em] shrink-0 items-center">
                                <Phone className="h-4 w-4 text-neutral-500" aria-hidden="true" />
                            </span>
                            <span className="min-w-0">
                                Teléfono del parqueadero:{' '}
                                {phoneHref(zone.contactPhone) ? (
                                    <a
                                        href={phoneHref(zone.contactPhone)}
                                        className="rounded-sm font-medium text-parkea-700 underline hover:text-parkea-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600 focus-visible:ring-offset-2"
                                    >
                                        {formatPhone(zone.contactPhone)}
                                    </a>
                                ) : (
                                    formatPhone(zone.contactPhone)
                                )}
                            </span>
                        </p>
                    )}
                    {/* HU-31: the types it accepts, so a vehicle that is not
                        in the list makes sense */}
                    {acceptedTypes.length > 0 && (
                        <p className="text-body text-neutral-600">Recibe {joinTypes(acceptedTypes)}.</p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2.5 py-1 text-label font-medium ${BADGE_CLASSES[availability.state]}`}>
                            {availability.text}
                        </span>
                        {zone.isActive !== false && (
                            <span className="flex flex-wrap items-center gap-1 text-body text-neutral-600">
                                <Users className="h-3.5 w-3.5 shrink-0 text-neutral-500" aria-hidden="true" />
                                <span className="font-mono tabular-nums">{spotsNow.availableSlots}</span>
                                <span>de</span>
                                <span className="font-mono tabular-nums">{spotsNow.totalSlots}</span>
                                <span>{typePlural ? `cupos de ${typePlural} libres ahora` : 'cupos libres ahora'}</span>
                            </span>
                        )}
                    </div>
                    {/* #373: the count is the room now; other hours may have room */}
                    {availability.state === 'full' && (
                        <p className="mt-1.5 text-caption text-neutral-600">
                            {typePlural
                                ? `No hay cupos de ${typePlural} en este momento, pero puedes reservar para otro horario.`
                                : 'No hay cupos en este momento, pero puedes reservar para otro horario.'}
                        </p>
                    )}
                </div>
            </div>

            {/* HU-31 AC-10: the rate of the type of the chosen vehicle */}
            {zoneType && (
                <div className="flex shrink-0 items-center gap-3 sm:border-l sm:border-neutral-200 sm:pl-6">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-parkea-50 text-parkea-600">
                        <Banknote className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                        <p className="text-caption text-neutral-600">Tarifa por hora de {typePlural}</p>
                        <p className="font-mono text-subtitle-sm text-neutral-900">{formatCurrency(hourlyRate)}</p>
                    </div>
                </div>
            )}
        </div>
    );

    // HU-36 AC-05 (#491): the reviews of the zone, under the form. A failed
    // load does not stop the reservation.
    const reviewsSection = (
        <div className="mt-6">
            <ZoneReviews reviews={reviews} headingRef={reviewsHeadingRef} />
        </div>
    );

    // AC-04: no vehicles at all block the flow entirely, don't render the form.
    if (!vehiclesError && vehicles.length === 0) {
        return (
            <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
                <title>Reservar cupo | PARKEA</title>
                <h1 className="text-title font-display uppercase text-neutral-900">Reservar cupo</h1>
                {/* #491: the zone and its reviews also help to decide here */}
                {zoneCard}
                <div className="mt-6 flex flex-col items-start gap-3 rounded-lg border border-neutral-200 bg-white p-5">
                    <p className="text-body text-neutral-600">
                        Necesitas registrar un vehículo antes de hacer una reserva.
                    </p>
                    {/* #217: after saving the vehicle, the app comes back here */}
                    <Link
                        to="/vehicles/new"
                        state={{ returnTo: `/reserve/${zoneId}` }}
                        className="press flex items-center gap-2 rounded-md bg-parkea-600 px-4 py-2 text-label text-white transition-colors hover:bg-parkea-700"
                    >
                        <Car className="h-4 w-4" aria-hidden="true" />
                        Registrar vehículo
                    </Link>
                </div>
                {reviewsSection}
            </div>
        );
    }

    // HU-31 AC-11: none of the vehicles is of a type the zone accepts, so
    // there is no form: the zones for those types, or another vehicle
    if (!vehiclesError && !chosen) {
        const ownTypes = VEHICLE_TYPES.filter((type) => vehicles.some((v) => v.vehicleType === type));
        return (
            <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
                <title>Reservar cupo | PARKEA</title>
                <h1 className="text-title font-display uppercase text-neutral-900">Reservar cupo</h1>
                {zoneCard}
                <NoVehicleFits
                    zone={zone}
                    acceptedTypes={acceptedTypes}
                    ownTypes={ownTypes}
                    atVehicleLimit={vehicles.length >= MAX_ACTIVE_VEHICLES}
                    typeTurnedOff={typeTurnedOff}
                    vehicleAdded={returned.vehicleAdded}
                    turnedOffRef={turnedOffRef}
                />
                {reviewsSection}
            </div>
        );
    }

    return (
        <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
            <title>Reservar cupo | PARKEA</title>
            <h1 className="text-title font-display uppercase text-neutral-900">Reservar cupo</h1>
            <p className="mt-1 text-body text-neutral-600">Completa la información para asegurar tu cupo de parqueo.</p>

            {/* AC-01: zone context, read-only */}
            {zoneCard}

            <ZoneHours zone={zone} entry={startDateTime ?? combineDateTime(form.startDate, '12:00')} />

            {zone.isActive === false && (
                <p id="zone-inactive-notice" role="alert" className="motion-safe:animate-fade-in mt-6 rounded-md bg-danger-soft px-3 py-2 text-body text-danger">
                    {translateError('ZONE_INACTIVE')}
                </p>
            )}

            {pendingBalance && serverErrorCode !== 'PENDING_BALANCE' && (
                <div role="alert" className="motion-safe:animate-fade-in mt-6 flex flex-col items-start gap-2 rounded-md bg-danger-soft px-3 py-2">
                    <p className="text-body text-danger">{translateError('PENDING_BALANCE')}</p>
                    <Link to="/reservations" className="rounded-md border border-danger px-3 py-1 text-caption text-danger transition-colors hover:bg-white">
                        Ver mis reservas
                    </Link>
                </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="mt-6 w-full rounded-lg border border-neutral-200 bg-white p-8">
                <h3 className="text-body font-medium text-neutral-900">Información de la reserva</h3>
                <div className="mt-4 border-t border-neutral-100" />

                <div className="mt-6 space-y-6">
                    {vehiclesError && (
                        <div role="alert" className="motion-safe:animate-fade-in flex items-center justify-between gap-3 rounded-md bg-danger-soft px-3 py-2">
                            <p className="text-caption text-danger">{loadErrorText('No pudimos cargar tus vehículos.', vehiclesError, null)}</p>
                            <button
                                type="button"
                                onClick={handleRetryVehicles}
                                className="flex items-center gap-1.5 rounded-md border border-danger px-2.5 py-1 text-caption text-danger transition-colors hover:bg-white"
                            >
                                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                Reintentar
                            </button>
                        </div>
                    )}

                    {/* AC-02/AC-03: vehicle selector */}
                    <div>
                        <label htmlFor="vehicleId" className="block text-label text-neutral-700">
                            Vehículo <span className="text-danger">*</span>
                        </label>
                        <div className="relative mt-1">
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-parkea-600">
                                <VehicleTypeIcon type={chosen?.vehicleType} className="h-4 w-4" />
                            </span>
                            <select
                                id="vehicleId"
                                name="vehicleId"
                                value={chosen?.id ?? ''}
                                onChange={handleChange}
                                aria-invalid={Boolean(errors.vehicle)}
                                aria-describedby={[errors.vehicle ? 'vehicleId-error' : null, zoneType ? 'vehicleId-rate' : null].filter(Boolean).join(' ') || undefined}
                                className={`w-full appearance-none rounded-md border bg-white py-2.5 pl-9 pr-9 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.vehicle ? 'border-danger' : 'border-neutral-200'
                                    }`}
                            >
                                {/* HU-31 AC-10: a vehicle of a type the zone does
                                    not accept is in the list, disabled, with why */}
                                {vehicles.map((v) => (
                                    <option key={v.id} value={v.id} disabled={!fits(v)}>
                                        {fits(v)
                                            ? `${plateText(v)} · ${vehicleTypeLabel(v.vehicleType)} · ${v.brand} ${v.model} · ${v.color}${v.isDefault ? ' (Predeterminado)' : ''}`
                                            : `${plateText(v)} · ${vehicleTypeLabel(v.vehicleType)} (esta zona no recibe ${vehicleTypePlural(v.vehicleType)})`}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" aria-hidden="true" />
                        </div>
                        {errors.vehicle ? (
                            <p id="vehicleId-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.vehicle}
                            </p>
                        ) : returned.vehicleAdded ? (
                            <p role="status" className="mt-1 text-caption text-parkea-700">
                                {!returned.vehicleId || chosen?.id === returned.vehicleId
                                    ? 'Vehículo registrado correctamente. Ya quedó seleccionado para tu reserva.'
                                    : 'Vehículo registrado correctamente, pero esta zona no recibe ese tipo de vehículo.'}
                            </p>
                        ) : null}
                        {/* HU-31 AC-10: the rate changes with the vehicle, and
                            a screen reader hears it */}
                        {zoneType && (
                            <p id="vehicleId-rate" aria-live="polite" className="mt-1 text-caption text-neutral-600">
                                Tarifa para {typePlural}: {formatCurrency(hourlyRate)} por hora.
                            </p>
                        )}
                    </div>

                    {/* AC-02/AC-05/AC-19: start date + time */}
                    <div>
                        <span className="block text-label text-neutral-700">
                            Fecha y hora de entrada <span className="text-danger">*</span>
                        </span>
                        <div className="mt-1 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="relative">
                                <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-parkea-600" aria-hidden="true" />
                                <label htmlFor="startDate" className="sr-only">
                                    Fecha de entrada
                                </label>
                                <input
                                    id="startDate"
                                    name="startDate"
                                    type="date"
                                    value={form.startDate}
                                    onChange={handleChange}
                                    aria-invalid={Boolean(errors.start || startHoursProblem)}
                                    aria-describedby={errors.start || startHoursProblem ? 'start-error' : startDayNote ? 'start-hint' : undefined}
                                    className={`w-full rounded-md border py-2.5 pl-9 pr-3 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.start ? 'border-danger' : 'border-neutral-200'
                                        }`}
                                />
                            </div>
                            <div className="relative">
                                <Clock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-parkea-600" aria-hidden="true" />
                                <label htmlFor="startTime" className="sr-only">
                                    Hora de entrada
                                </label>
                                <input
                                    id="startTime"
                                    name="startTime"
                                    type="time"
                                    value={form.startTime}
                                    onChange={handleChange}
                                    min={startDayHours?.opensAt}
                                    max={startDayHours ? lastEntry(startDayHours) : undefined}
                                    aria-invalid={Boolean(errors.start || startHoursProblem)}
                                    aria-describedby={errors.start || startHoursProblem ? 'start-error' : startDayNote ? 'start-hint' : undefined}
                                    className={`w-full rounded-md border py-2.5 pl-9 pr-3 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.start ? 'border-danger' : 'border-neutral-200'
                                        }`}
                                />
                            </div>
                        </div>
                        {errors.start || startHoursProblem ? (
                            <p id="start-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.start || startHoursProblem}
                            </p>
                        ) : (
                            <p id="start-hint" className="mt-1 text-caption text-neutral-600">
                                {startDayNote ?? 'Selecciona cuándo vas a ingresar al parqueadero.'}
                            </p>
                        )}
                    </div>

                    {/* HU-27 AC-01: a stay without an exit time */}
                    <div>
                        <label className="flex cursor-pointer items-start gap-2">
                            <input
                                type="checkbox"
                                name="openEnded"
                                checked={form.openEnded}
                                onChange={handleChange}
                                aria-describedby="openEnded-help"
                                className="h-6 w-6 shrink-0 accent-parkea-600"
                            />
                            <span className="text-label text-neutral-900">Tiempo indefinido</span>
                        </label>
                        <p id="openEnded-help" className="mt-1 pl-8 text-caption text-neutral-600">
                            Pagas la primera hora al confirmar y el resto cuando termines, por cada hora empezada
                            {openStayHelpEnd}
                        </p>
                    </div>

                    {/* AC-02/AC-06/AC-07: end date + time */}
                    {!form.openEnded && (
                        <div>
                            <span className="block text-label text-neutral-700">
                                Fecha y hora de salida <span className="text-danger">*</span>
                            </span>
                            <div className="mt-1 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div className="relative">
                                    <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-parkea-600" aria-hidden="true" />
                                    <label htmlFor="endDate" className="sr-only">
                                        Fecha de salida
                                    </label>
                                    <input
                                        id="endDate"
                                        name="endDate"
                                        type="date"
                                        value={form.endDate}
                                        onChange={handleChange}
                                        aria-invalid={Boolean(errors.end || endHoursProblem)}
                                        aria-describedby={errors.end || endHoursProblem ? 'end-error' : undefined}
                                        className={`w-full rounded-md border py-2.5 pl-9 pr-3 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.end ? 'border-danger' : 'border-neutral-200'
                                            }`}
                                    />
                                </div>
                                <div className="relative">
                                    <Clock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-parkea-600" aria-hidden="true" />
                                    <label htmlFor="endTime" className="sr-only">
                                        Hora de salida
                                    </label>
                                    <input
                                        id="endTime"
                                        name="endTime"
                                        type="time"
                                        value={form.endTime}
                                        onChange={handleChange}
                                        max={endDayHours?.closesAt}
                                        aria-invalid={Boolean(errors.end || endHoursProblem)}
                                        aria-describedby={errors.end || endHoursProblem ? 'end-error' : undefined}
                                        className={`w-full rounded-md border py-2.5 pl-9 pr-3 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.end ? 'border-danger' : 'border-neutral-200'
                                            }`}
                                    />
                                </div>
                            </div>
                            {errors.end || endHoursProblem ? (
                                <p id="end-error" role="alert" className="mt-1 text-caption text-danger">
                                    {errors.end || endHoursProblem}
                                </p>
                            ) : (
                                <p className="mt-1 text-caption text-neutral-600">Selecciona cuándo planeas salir del parqueadero.</p>
                            )}
                        </div>
                    )}

                    {/* #375: whether there is room for those hours, next to them */}
                    <SpotsForHours spots={spots} openEnded={form.openEnded} className="-mt-3" />

                    {/* AC-09/AC-10: real-time duration + cost, hidden until the range is valid */}
                    {showSummary && (
                        <div className="rounded-lg bg-parkea-50 p-5">
                            <h4 className="text-label font-medium uppercase text-parkea-700">Resumen de la reserva</h4>
                            <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex min-w-0 items-center gap-3">
                                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-parkea-600">
                                        <Clock className="h-4 w-4" aria-hidden="true" />
                                    </span>
                                    <div className="min-w-0">
                                        <p className="text-caption text-neutral-600">Duración</p>
                                        <p className="break-words text-body font-medium text-neutral-900">
                                            {form.openEnded ? 'Tiempo indefinido' : durationLabel}
                                        </p>
                                        {/* HU-29 AC-04: when an open stay ends at the latest */}
                                        {form.openEnded && <p className="text-caption text-neutral-600">{openStayEnd}</p>}
                                    </div>
                                </div>
                                <div className="flex min-w-0 items-center gap-3">
                                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-parkea-600">
                                        <Banknote className="h-4 w-4" aria-hidden="true" />
                                    </span>
                                    <div className="min-w-0">
                                        {form.openEnded ? (
                                            <>
                                                <p className="text-caption text-neutral-600">A pagar al confirmar</p>
                                                <p className="font-mono text-body font-medium text-neutral-900">{formatCurrency(hourlyRate)}</p>
                                                <p className="text-caption text-neutral-600">
                                                    (Primera hora. Luego {formatCurrency(hourlyRate)} por cada hora empezada)
                                                </p>
                                            </>
                                        ) : (
                                            <>
                                                <p className="text-caption text-neutral-600">Costo total estimado</p>
                                                <p className="font-mono text-body font-medium text-neutral-900">{formatCurrency(estimatedCost)}</p>
                                                <p className="text-caption text-neutral-600">
                                                    (Tarifa: {formatCurrency(hourlyRate)} x {hoursLabel})
                                                </p>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    <p className="flex items-center gap-1.5 text-caption text-neutral-600">
                        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        El costo final puede variar según el tiempo real de uso.
                    </p>

                    {serverErrorCode && (
                        <div role="alert" className="motion-safe:animate-fade-in flex flex-col items-center gap-2 rounded-md bg-danger-soft px-3 py-2 text-center">
                            <p className="text-caption text-danger">{translateError(serverErrorCode)}</p>
                            {/* HU-27 AC-11 and #299: the balance and the reservations waiting for payment are paid from the list of reservations */}
                            {(serverErrorCode === 'PENDING_BALANCE' || serverErrorCode === 'TOO_MANY_PENDING_RESERVATIONS') && (
                                <Link
                                    to="/reservations"
                                    className="rounded-md border border-danger px-3 py-1 text-caption text-danger transition-colors hover:bg-white"
                                >
                                    Ver mis reservas
                                </Link>
                            )}
                        </div>
                    )}
                </div>

                <div className="mt-8 flex flex-col-reverse gap-3 border-t border-neutral-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
                    <button
                        type="button"
                        onClick={handleBack}
                        className="flex items-center justify-center gap-1.5 rounded-md border border-neutral-200 px-5 py-2 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                    >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                        Volver a zonas
                    </button>
                    <button
                        type="submit"
                        aria-disabled={submitting || zone.isActive === false || undefined}
                        aria-describedby={zone.isActive === false ? 'zone-inactive-notice' : undefined}
                        className="press flex items-center justify-center gap-2 rounded-md bg-parkea-600 px-5 py-2 text-label text-white transition-colors hover:bg-parkea-700 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:bg-parkea-600"
                    >
                        <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                        {submitting ? 'Reservando…' : 'Reservar cupo'}
                    </button>
                </div>
            </form>

            {reviewsSection}
        </div>
    );
}
