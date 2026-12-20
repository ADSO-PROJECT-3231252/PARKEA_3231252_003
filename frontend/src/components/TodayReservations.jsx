import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CalendarClock, Phone, PhoneOff, RefreshCw, Search, SearchX, UserRound, X } from 'lucide-react';
import { getTodaysReservations } from '../services/myParkingService';
import { loadErrorText, loadFailure } from '../utils/errorMessages';
import { spotLabel } from '../utils/vehicleTypes';
import { formatPhone, phoneHref } from '../utils/format';
import {
    SEARCH_MAX_LENGTH,
    countOf,
    reservationHours,
    reservationState,
    searchResultText,
    vehicleIdOf,
} from '../utils/myParking';
import VehicleTypeIcon from './VehicleTypeIcon';

// AC-04: the search is asked to the API when the person stops typing
export const SEARCH_DELAY_MS = 300;

// AC-03: a reservation in its spot now, or one that arrives later today
const STATE_CLASS = {
    inProgress: { badge: 'bg-parkea-50 text-parkea-700', dot: 'bg-parkea-600' },
    upcoming: { badge: 'bg-info-soft text-info', dot: 'bg-info' },
};

function StateBadge({ reservation }) {
    const { key, text } = reservationState(reservation);
    return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-caption font-medium ${STATE_CLASS[key].badge}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${STATE_CLASS[key].dot}`} aria-hidden="true" />
            {text}
        </span>
    );
}

// AC-03: the phone of the client, as a link to call it. A phone that is not
// of 10 digits (saved before #312) shows as it is, without a link (HU-33).
function ClientPhone({ client }) {
    if (!client.phone) {
        return (
            <p className="mt-0.5 flex items-center gap-1.5 text-caption text-neutral-600">
                <PhoneOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Sin teléfono registrado
            </p>
        );
    }
    const href = phoneHref(client.phone);
    const text = <span className="whitespace-nowrap tabular-nums">{formatPhone(client.phone)}</span>;
    if (!href) {
        return (
            <p className="mt-0.5 flex items-center gap-1.5 text-label font-medium text-neutral-900">
                <Phone className="h-3.5 w-3.5 shrink-0 text-neutral-600" aria-hidden="true" />
                <span className="sr-only">Teléfono: </span>
                {text}
            </p>
        );
    }
    return (
        <a
            href={href}
            aria-label={`Llamar a ${client.name} al ${formatPhone(client.phone)}`}
            className="mt-0.5 inline-flex items-center gap-1.5 rounded-sm text-label font-medium text-parkea-700 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600"
        >
            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {text}
        </a>
    );
}

// AC-03: one reservation of today. The hours and its state, the vehicle
// with its spot, and the client with the phone to call them. AC-05: never
// the document or the email, which the API does not send.
function ReservationItem({ reservation }) {
    const { vehicle, spot, client } = reservation;
    const id = vehicleIdOf(vehicle);
    return (
        <li className="grid grid-cols-1 gap-x-6 gap-y-3 px-5 py-4 sm:grid-cols-2 sm:px-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] xl:items-center">
            <div className="min-w-0">
                <StateBadge reservation={reservation} />
                <p className="mt-1.5 text-label font-medium text-neutral-900">
                    <span className="sr-only">Horario: </span>
                    {reservationHours(reservation)}
                </p>
            </div>

            <div className="min-w-0">
                <p className="flex flex-wrap items-baseline gap-x-2 text-neutral-900">
                    <span className="sr-only">Vehículo: </span>
                    {id.label && <span className="text-body font-medium">{id.label}</span>}
                    <span className={id.mono ? 'font-mono text-subtitle tracking-wide wrap-anywhere' : 'text-body text-neutral-600'}>{id.id}</span>
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 text-caption text-neutral-600">
                    <VehicleTypeIcon type={spot?.vehicleType ?? vehicle?.vehicleType} className="h-3.5 w-3.5 shrink-0 text-parkea-600" />
                    {spotLabel(spot?.number, spot?.vehicleType)}
                </p>
            </div>

            <div className="min-w-0 sm:col-span-2 xl:col-span-1">
                <p className="flex items-center gap-1.5 text-body text-neutral-900">
                    <UserRound className="h-4 w-4 shrink-0 text-neutral-600" aria-hidden="true" />
                    <span className="sr-only">Cliente: </span>
                    <span className="wrap-anywhere">{client.name}</span>
                </p>
                <ClientPhone client={client} />
            </div>
        </li>
    );
}

function EmptyList({ icon: Icon, title, children }) {
    return (
        <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-neutral-100 text-neutral-600" aria-hidden="true">
                <Icon className="h-5 w-5" />
            </span>
            <p className="text-body font-medium text-neutral-900">{title}</p>
            <p className="max-w-sm text-caption text-neutral-600">{children}</p>
        </div>
    );
}

// HU-34 AC-03 / AC-04: "Reservas de hoy" of a zone, with the search by plate
// or by the serial of a bicycle. The API searches (it cleans the spaces and
// the hyphens). refreshKey grows when the page asks to read it again.
// The answer of a search that is no longer the last one is cancelled.
export default function TodayReservations({ zoneId, refreshKey = 0, className = '' }) {
    const [search, setSearch] = useState('');
    // The search sent, a moment after the person stops typing
    const [term, setTerm] = useState('');
    const [attempt, setAttempt] = useState(0);
    // The last answer and what it was asked with, so the list on screen
    // stays while a new one is read
    const [result, setResult] = useState({ key: null, term: '', reservations: [], failure: null });
    const searchRef = useRef(null);

    const requestKey = JSON.stringify([zoneId, term.trim(), refreshKey, attempt]);
    const loading = result.key !== requestKey;

    useEffect(() => {
        const timer = setTimeout(() => setTerm(search), SEARCH_DELAY_MS);
        return () => clearTimeout(timer);
    }, [search]);

    useEffect(() => {
        const controller = new AbortController();
        getTodaysReservations(zoneId, term, { signal: controller.signal })
            .then(({ data }) => {
                if (!controller.signal.aborted) setResult({ key: requestKey, term, reservations: data.reservations, failure: null });
            })
            .catch((err) => {
                if (controller.signal.aborted) return;
                setResult({ key: requestKey, term, reservations: [], failure: loadFailure(err) });
            });
        return () => controller.abort();
    }, [zoneId, term, requestKey]);

    const clearSearch = () => {
        setSearch('');
        setTerm('');
        searchRef.current?.focus();
    };

    const first = result.key === null;
    const { reservations, failure } = result;
    const searched = result.term.trim();

    let list;
    if (first) {
        list = (
            <p role="status" aria-live="polite" className="px-6 py-12 text-center text-body text-neutral-600">
                Cargando las reservas de hoy…
            </p>
        );
    } else if (failure) {
        list = (
            <div role="alert" className="motion-safe:animate-fade-in flex flex-col items-center gap-3 px-6 py-10 text-center">
                <p className="flex items-center gap-2 text-body text-danger">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {loadErrorText('No pudimos cargar las reservas de hoy.', failure)}
                </p>
                {/* #412: aria-disabled while it reads again, so it keeps the focus */}
                <button
                    type="button"
                    onClick={() => !loading && setAttempt((n) => n + 1)}
                    aria-disabled={loading || undefined}
                    className="flex items-center gap-1.5 rounded-md border border-danger px-3 py-1.5 text-label text-danger transition-colors hover:bg-danger-soft aria-disabled:cursor-wait aria-disabled:opacity-60"
                >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    {loading ? 'Reintentando…' : 'Reintentar'}
                </button>
            </div>
        );
    } else if (reservations.length === 0) {
        list = searched ? (
            <EmptyList icon={SearchX} title="No encontramos esa placa o serial">
                Ninguna reserva de hoy tiene <span className="font-mono">{searched}</span>. Revisa lo que escribiste o busca solo una parte.
            </EmptyList>
        ) : (
            <EmptyList icon={CalendarClock} title="No hay reservas para el resto de hoy">
                Aquí aparecen las reservas pagadas que están en curso o que llegan más tarde hoy.
            </EmptyList>
        );
    } else {
        list = (
            <ul aria-label="Reservas de hoy" className="divide-y divide-neutral-200">
                {reservations.map((reservation) => (
                    <ReservationItem key={reservation.id} reservation={reservation} />
                ))}
            </ul>
        );
    }

    return (
        <section aria-labelledby="today-reservations-title" className={`min-w-0 rounded-lg border border-neutral-200 bg-white ${className}`}>
            <div className="flex flex-col gap-4 border-b border-neutral-200 p-5 sm:px-6 md:flex-row md:items-end md:justify-between">
                <div className="min-w-0">
                    <h2 id="today-reservations-title" className="text-title font-display uppercase text-neutral-900">
                        Reservas de hoy
                    </h2>
                    <p className="mt-1 text-caption text-neutral-600">
                        Las pagadas que están en curso o que llegan más tarde hoy, de la más temprana a la más tarde.
                    </p>
                </div>
                <div className="w-full md:max-w-xs">
                    <label htmlFor="reservation-search" className="block text-label text-neutral-900">
                        Buscar por placa o serial
                    </label>
                    <div className="relative mt-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-600" aria-hidden="true" />
                        <input
                            ref={searchRef}
                            id="reservation-search"
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            maxLength={SEARCH_MAX_LENGTH}
                            placeholder="Ej. GHT 421"
                            autoComplete="off"
                            autoCapitalize="characters"
                            spellCheck={false}
                            className="w-full rounded-md border border-neutral-200 bg-white py-2.5 pl-9 pr-9 text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={clearSearch}
                                aria-label="Limpiar búsqueda"
                                className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-neutral-600 hover:text-neutral-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600"
                            >
                                <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* AC-04: what the search found, for a screen reader, and how
                many reservations the list has */}
            <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-neutral-100 bg-neutral-50 px-5 py-2 text-caption text-neutral-600 sm:px-6">
                <span>
                    {!first && !failure && (searched
                        ? countOf(reservations.length, 'resultado', 'resultados')
                        : countOf(reservations.length, 'reserva', 'reservas'))}
                </span>
                <span role="status" aria-live="polite">
                    {loading && !first && !failure ? (term.trim() === searched ? 'Actualizando…' : 'Buscando…') : ''}
                    <span className="sr-only">{!loading && !failure ? searchResultText(searched, reservations.length) : ''}</span>
                </span>
            </div>

            {list}
        </section>
    );
}
