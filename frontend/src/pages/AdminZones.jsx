import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
    Plus,
    Search,
    X,
    SquareParking,
    Pencil,
    AlertCircle,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    RefreshCw,
    Users,
} from 'lucide-react';
import { getAllZones, toggleZone } from '../services/zoneService';
import { loadErrorText, loadFailure, translateError } from '../utils/errorMessages';
import { formatCurrency } from '../utils/format';
import { normalizeText } from '../utils/normalizeText';
import { getZoneAvailability, getZoneToggleDialog, getZoneToggleSuccess } from '../utils/zones';
import { getPageWindow } from '../utils/adminUsersHelpers';
import { vehicleTypeLabel } from '../utils/vehicleTypes';
import ConfirmDialog from '../components/ConfirmDialog';
import ZoneAdminsDialog from '../components/ZoneAdminsDialog';
import ZoneStatusBadge from '../components/ZoneStatusBadge';
import VehicleTypeIcon from '../components/VehicleTypeIcon';

// AC-11: the list is paginated when there are more than 10 zones.
const PAGE_SIZE = 10;
const SUCCESS_MESSAGE_MS = 3000;

const AVAILABILITY_COLORS = {
    full: 'text-danger',
    almost: 'text-warning',
    available: 'text-parkea-600',
};

const percentOf = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0);

function Availability({ zone }) {
    const availability = getZoneAvailability(zone.availableSlots, zone.totalSlots);
    return (
        <span className="flex flex-col items-center">
            <span className={`font-mono text-body font-medium tabular-nums ${AVAILABILITY_COLORS[availability.state]}`}>
                {zone.availableSlots}
            </span>
            <span className="font-mono text-caption tabular-nums text-neutral-600">
                ({percentOf(zone.availableSlots, zone.totalSlots)}%)
            </span>
        </span>
    );
}

// HU-31 AC-07: the vehicle types of the zone, with their spots and rates. A
// type turned off keeps them, and says that it takes no new reservations.
// #465: in columns, as ZoneTypeSpots, so the spots and the rates line up
// whatever the name of the type (in a box of 56 px, "Vehículo pesado" went
// over its spots). In the table the column grows with them. In a card the
// three columns need 16.6rem with 496 cupos and the longest rate the form
// takes ($ 99.999.999/h), so below 17.5rem (as at 375 px) the rate goes under
// the name; with a bigger text, index.css does it below 32rem (data-type-*).
function ZoneTypes({ zone, inTable = false }) {
    const list = (
        <ul
            data-type-spots={inTable ? undefined : ''}
            className={`grid gap-x-3 gap-y-1 text-caption ${inTable ? 'grid-cols-[auto_auto_auto] justify-start' : 'grid-cols-[auto_1fr] @[17.5rem]:grid-cols-[auto_auto_auto] @[17.5rem]:justify-start'}`}
        >
            {(zone.vehicleTypes ?? []).map((type) => (
                <li
                    key={type.vehicleType}
                    className={`col-span-full grid grid-cols-subgrid items-center ${type.isAccepting === false ? 'text-neutral-600' : 'text-neutral-900'}`}
                >
                    <span className="flex items-center gap-1.5 font-medium">
                        <VehicleTypeIcon type={type.vehicleType} className="h-4 w-4 shrink-0 text-parkea-600" />
                        {vehicleTypeLabel(type.vehicleType)}
                        <span className="sr-only">, </span>
                    </span>
                    <span className="whitespace-nowrap text-right">
                        <span className="font-mono tabular-nums">{type.totalSlots}</span> {type.totalSlots === 1 ? 'cupo' : 'cupos'}
                        <span className="sr-only">, </span>
                    </span>
                    <span
                        data-type-rate={inTable ? undefined : ''}
                        className={`whitespace-nowrap font-mono ${inTable ? '' : 'col-span-2 pl-5 @[17.5rem]:col-span-1 @[17.5rem]:pl-0'}`}
                    >
                        {formatCurrency(type.hourlyRate)}/h
                    </span>
                    {type.isAccepting === false && <span className="col-span-full pl-5">No recibe reservas nuevas</span>}
                </li>
            ))}
        </ul>
    );
    return inTable ? list : <div className="@container">{list}</div>;
}

// AC-05: edit opens the edit form (HU-21). AC-06: activate or deactivate.
// #503: `checking` while the reservations of the zone are read again, before
// its dialog opens
function ZoneActions({ zone, onToggle, onAdmins, checking = false }) {
    return (
        <div className="flex flex-wrap items-center gap-3">
            {/* HU-38 (#494): who administers it, invite and remove */}
            <button
                type="button"
                onClick={() => onAdmins(zone)}
                aria-label={`Administradores de ${zone.name}`}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-parkea-600 bg-white px-2.5 py-1 text-caption text-parkea-600 transition-colors hover:bg-parkea-50"
            >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                Administradores
            </button>
            <Link
                to={`/admin/zones/${zone.id}/edit`}
                aria-label={`Editar ${zone.name}`}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-parkea-600 bg-white px-2.5 py-1 text-caption text-parkea-600 transition-colors hover:bg-parkea-50"
            >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Editar
            </Link>
            {/* AC-14: the "off" state uses neutral-500 so the switch keeps a 3:1
                contrast against the white background (WCAG 1.4.11). #503: while
                the reservations are read it is aria-disabled, so it keeps the
                focus (#412), and it keeps its colors, since the zone did not
                change. */}
            <button
                type="button"
                role="switch"
                aria-checked={zone.isActive}
                aria-label={`Zona activa: ${zone.name}`}
                aria-disabled={checking || undefined}
                onClick={() => onToggle(zone)}
                className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600 focus-visible:ring-offset-2 aria-disabled:cursor-wait ${zone.isActive ? 'border-parkea-600 bg-parkea-600' : 'border-neutral-500 bg-neutral-500'}`}
            >
                <span
                    className={`absolute left-0.5 top-0.5 size-4.5 rounded-full bg-white shadow-sm transition-transform ${zone.isActive ? 'translate-x-5' : 'translate-x-0'}`}
                    aria-hidden="true"
                />
            </button>
        </div>
    );
}

function ZoneName({ zone }) {
    return (
        <div className="flex min-w-0 items-center gap-3">
            <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${zone.isActive ? 'bg-parkea-50 text-parkea-600' : 'bg-danger-soft text-danger'}`}
                aria-hidden="true"
            >
                <SquareParking className="h-4 w-4" />
            </span>
            <span className="min-w-0 break-words text-body font-medium text-neutral-900">{zone.name}</span>
        </div>
    );
}

export default function AdminZones() {
    const location = useLocation();
    const navigate = useNavigate();
    const [zones, setZones] = useState([]);
    // HU-38 (#494): the zone whose "Administradores" is open
    const [adminsZone, setAdminsZone] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);

    // AC-03: search by name or address and filter by status
    const [search, setSearch] = useState('');
    // #311: the clear button disappears with the text, so the focus goes back to the search box
    const searchRef = useRef(null);
    const [status, setStatus] = useState('');
    const [page, setPage] = useState(1);

    // AC-08 / AC-10: confirmation dialog and outcome messages
    const [pendingZone, setPendingZone] = useState(null);
    const [confirming, setConfirming] = useState(false);
    const [actionError, setActionError] = useState('');
    const [successMessage, setSuccessMessage] = useState('');
    // #503: the zone whose reservations are read before its dialog opens, and
    // why that reading failed (#385), if it did
    const [checkingId, setCheckingId] = useState(null);
    const [countFailure, setCountFailure] = useState(null);
    const titleRef = useRef(null);
    const toggledRef = useRef(false);

    // HU-20 AC-09 / HU-21 AC-08: zone just created or edited in the form. The
    // ref keeps it until the list loads; the state keeps its row marked while
    // the admin stays here, since the row may be further down than the message.
    const savedRef = useRef(
        location.state?.zoneCreated
            ? { ...location.state.zoneCreated, created: true }
            : (location.state?.zoneUpdated ?? null),
    );
    const [savedZoneId, setSavedZoneId] = useState(null);

    const fetchZones = useCallback(() => {
        getAllZones()
            .then(({ data }) => {
                setZones(data.zones);
                setError(false);
                // The list is ordered by name, so the saved zone may be on
                // another page: the list opens on that page.
                const saved = savedRef.current;
                const index = saved ? data.zones.findIndex((z) => z.id === saved.id) : -1;
                if (index >= 0) {
                    setPage(Math.floor(index / PAGE_SIZE) + 1);
                    setSavedZoneId(saved.id);
                }
            })
            .catch((err) => setError(loadFailure(err)))
            .finally(() => {
                setLoading(false);
                // Set once the page is on screen, so the live region already
                // exists and screen readers announce it.
                const saved = savedRef.current;
                if (saved) {
                    savedRef.current = null;
                    if (saved.created) {
                        setSuccessMessage(`La zona ${saved.name} fue creada. Ya aparece en la lista pública y acepta reservas.`);
                    } else {
                        // HU-21 AC-05: a new rate only applies to new reservations
                        setSuccessMessage(
                            `Los cambios de la zona ${saved.name} se guardaron.` +
                                (saved.rateChanged ? ' La nueva tarifa aplica solo a las reservas nuevas.' : ''),
                        );
                    }
                }
            });
    }, []);

    useEffect(() => {
        fetchZones();
    }, [fetchZones]);

    // The redirect state is cleared so a page refresh doesn't show the
    // confirmation again.
    useEffect(() => {
        if (location.state?.zoneCreated || location.state?.zoneUpdated) navigate(location.pathname, { replace: true, state: null });
    }, [location, navigate]);

    useEffect(() => {
        if (!successMessage) return;
        const timer = setTimeout(() => setSuccessMessage(''), SUCCESS_MESSAGE_MS);
        return () => clearTimeout(timer);
    }, [successMessage]);

    // After a change, the dialog returns focus to the switch. If the status
    // filter now hides that zone, the switch is gone and focus would fall to
    // the page body, so it goes to the title instead. This runs after the
    // dialog's own cleanup, which is the one that restores focus.
    useEffect(() => {
        if (pendingZone || !toggledRef.current) return;
        toggledRef.current = false;
        if (document.activeElement === document.body) titleRef.current?.focus();
    }, [pendingZone]);

    // AC-12: retry after a failed load
    const handleRetry = () => {
        setLoading(true);
        setError(false);
        fetchZones();
    };

    const filteredZones = useMemo(() => {
        const term = normalizeText(search.trim());
        return zones.filter((zone) => {
            if (status === 'active' && !zone.isActive) return false;
            if (status === 'inactive' && zone.isActive) return false;
            if (!term) return true;
            return normalizeText(zone.name).includes(term) || normalizeText(zone.address).includes(term);
        });
    }, [zones, search, status]);

    const totalPages = Math.max(1, Math.ceil(filteredZones.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const pageZones = filteredZones.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
    const rangeStart = filteredZones.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
    const rangeEnd = Math.min(currentPage * PAGE_SIZE, filteredZones.length);
    const pageWindow = getPageWindow(currentPage, totalPages);

    // #331 (WCAG 2.1 SC 4.1.3): while there is a search or a status filter, a
    // hidden status message tells a screen reader how many zones were found.
    // The element is always in the page (empty without them), so the change is
    // announced.
    let searchStatus = '';
    if ((search.trim() || status) && !loading && !error) {
        searchStatus = filteredZones.length === 0
            ? 'No se encontraron zonas con esa búsqueda o estado.'
            : `${filteredZones.length} ${filteredZones.length === 1 ? 'zona encontrada' : 'zonas encontradas'}`;
    }

    const handleSearchChange = (value) => {
        setSearch(value);
        setPage(1);
    };

    const handleStatusChange = (value) => {
        setStatus(value);
        setPage(1);
    };

    // #503: the list is read again before the dialog opens, so it counts the
    // reservations of this moment and not the ones of when the page opened.
    // The zone in the table takes the new data too (another administrator may
    // have changed it). If the reading fails, the dialog has no number and
    // says why, and the zone can still be changed.
    const openToggle = async (zone) => {
        // #412: the switch is aria-disabled while it reads, so a second click still arrives here
        if (checkingId) return;
        setActionError('');
        setCheckingId(zone.id);
        let current = null;
        let failure = null;
        try {
            const { data } = await getAllZones();
            current = data.zones.find((z) => z.id === zone.id) ?? null;
        } catch (err) {
            failure = loadFailure(err);
        }
        if (current) setZones((prev) => prev.map((z) => (z.id === current.id ? { ...z, ...current } : z)));
        setCountFailure(failure);
        setPendingZone(current ? { ...zone, ...current } : { ...zone, activeReservations: null });
        setCheckingId(null);
    };

    const closeToggle = useCallback(() => {
        setPendingZone(null);
        setActionError('');
    }, []);

    const handleConfirmToggle = async () => {
        if (!pendingZone) return;
        setConfirming(true);
        setActionError('');
        try {
            const { data } = await toggleZone(pendingZone.id, !pendingZone.isActive);
            // Keep the table on screen: only the changed zone is replaced, and
            // activeReservations (not returned by the toggle) is kept.
            setZones((prev) => prev.map((z) => (z.id === data.zone.id ? { ...z, ...data.zone } : z)));
            setSuccessMessage(getZoneToggleSuccess(data.zone));
            toggledRef.current = true;
            setPendingZone(null);
        } catch (err) {
            setActionError(translateError(err.response?.data?.code));
        } finally {
            setConfirming(false);
        }
    };

    // AC-07 / AC-08: the dialog explains the effect; if the zone has Pending or
    // Active reservations it warns that they stay valid until they end.
    // #503: without the count, deactivating also says why it is missing
    const dialog = pendingZone ? getZoneToggleDialog(pendingZone) : null;
    if (dialog && countFailure && pendingZone.isActive) {
        dialog.message += ` ${loadErrorText('No pudimos consultar el número de reservas.', countFailure, null)}`;
    }

    const pageButton =
        'flex items-center gap-1 rounded-md border border-neutral-200 px-2 py-1 text-caption text-neutral-700 transition-colors hover:bg-neutral-50 ' +
        'aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent sm:px-2.5';

    return (
        <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
            <title>Gestión de zonas | PARKEA</title>
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h1 ref={titleRef} tabIndex={-1} className="text-title font-display uppercase text-neutral-900 focus:outline-none">
                        Gestión de zonas
                    </h1>
                    <p className="mt-1 text-body text-neutral-600">Administra las zonas de parqueo registradas en el sistema.</p>
                </div>
                {/* AC-04: opens the creation form (HU-20) */}
                <Link
                    to="/admin/zones/new"
                    className="press flex w-full items-center justify-center gap-2 rounded-md bg-parkea-600 px-5 py-2.5 text-label font-medium text-white transition-colors hover:bg-parkea-700 sm:w-auto"
                >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Crear zona
                </Link>
            </div>

            {/* AC-10: outcome of every action. The live region is always in the
                page so screen readers announce the new text. */}
            <div role="status" aria-live="polite">
                {successMessage && (
                    <p className="motion-safe:animate-fade-in mt-4 flex items-center gap-2 rounded-md bg-parkea-50 px-3 py-2 text-caption text-parkea-700">
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {successMessage}
                    </p>
                )}
            </div>

            {/* AC-03: search and status filter */}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full sm:max-w-md">
                    <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-600"
                        aria-hidden="true"
                    />
                    <input
                        ref={searchRef}
                        type="text"
                        value={search}
                        onChange={(e) => handleSearchChange(e.target.value)}
                        placeholder="Nombre o dirección…"
                        aria-label="Buscar zona por nombre o dirección"
                        className="w-full rounded-md border border-neutral-200 bg-white py-2.5 pl-9 pr-9 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600"
                    />
                    {search && (
                        <button
                            type="button"
                            onClick={() => {
                                handleSearchChange('');
                                searchRef.current?.focus();
                            }}
                            aria-label="Limpiar búsqueda"
                            className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-neutral-600 hover:text-neutral-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600"
                        >
                            <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                    )}
                </div>
                <select
                    value={status}
                    onChange={(e) => handleStatusChange(e.target.value)}
                    aria-label="Filtrar por estado"
                    className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2.5 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600 sm:w-56"
                >
                    <option value="">Todos los estados</option>
                    <option value="active">Activas</option>
                    <option value="inactive">Inactivas</option>
                </select>
            </div>

            {/* #331: announces the result of the search and the filter to screen readers */}
            <p role="status" className="sr-only">
                {searchStatus}
            </p>

            <div className="mt-6 rounded-lg border border-neutral-200 bg-white">
                {loading && (
                    <p role="status" aria-live="polite" className="p-6 text-body text-neutral-600">
                        Cargando zonas…
                    </p>
                )}

                {/* AC-12: clear error with a retry action */}
                {!loading && error && (
                    <div role="alert" className="motion-safe:animate-fade-in flex flex-col items-start gap-3 p-6">
                        <p className="flex items-center gap-2 text-body text-danger">
                            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {loadErrorText('No pudimos cargar las zonas.', error)}
                        </p>
                        <button
                            type="button"
                            onClick={handleRetry}
                            className="flex items-center gap-1.5 rounded-md border border-danger px-3 py-1.5 text-label text-danger transition-colors hover:bg-danger-soft"
                        >
                            <RefreshCw className="h-4 w-4" aria-hidden="true" />
                            Reintentar
                        </button>
                    </div>
                )}

                {!loading && !error && filteredZones.length === 0 && (
                    <p className="p-6 text-body text-neutral-600">
                        {zones.length === 0
                            ? 'Aún no hay zonas registradas. Usa "Crear zona" para agregar la primera.'
                            : 'No se encontraron zonas con esa búsqueda o estado.'}
                    </p>
                )}

                {!loading && !error && filteredZones.length > 0 && (
                    <>
                        {/* AC-01 / AC-02: table on computers */}
                        {/* #465: relative, so the texts for screen readers of the types
                            (sr-only, absolute) stay inside this box when the table
                            scrolls: past its edge they made the page scroll 4 px
                            sideways at 1024 px with a bigger text */}
                        <div className="relative hidden overflow-x-auto lg:block">
                            <table className="w-full border-collapse text-left">
                                <thead>
                                    <tr className="border-b border-neutral-200 bg-neutral-50 text-label text-neutral-900 xl:[&>th]:whitespace-nowrap">
                                        <th scope="col" className="px-4 py-3 font-medium">Nombre de la zona</th>
                                        <th scope="col" className="px-4 py-3 font-medium">Dirección</th>
                                        <th scope="col" className="px-4 py-3 text-center font-medium">Capacidad total</th>
                                        <th scope="col" className="px-4 py-3 text-center font-medium">Cupos disponibles</th>
                                        <th scope="col" className="px-4 py-3 font-medium">Tipos de vehículo</th>
                                        <th scope="col" className="px-4 py-3 font-medium">Estado</th>
                                        <th scope="col" className="px-4 py-3 font-medium">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {pageZones.map((zone) => (
                                        <tr
                                            key={zone.id}
                                            className={`border-b border-neutral-100 transition-colors last:border-0 ${zone.id === savedZoneId ? 'bg-parkea-50' : ''}`}
                                        >
                                            <td className="px-4 py-3">
                                                <ZoneName zone={zone} />
                                            </td>
                                            <td className="max-w-[260px] px-4 py-3 text-body text-neutral-600">{zone.address}</td>
                                            <td className="px-4 py-3 text-center font-mono text-body tabular-nums text-neutral-900">
                                                {zone.totalSlots}
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <Availability zone={zone} />
                                            </td>
                                            <td className="px-4 py-3">
                                                <ZoneTypes zone={zone} inTable />
                                            </td>
                                            <td className="px-4 py-3">
                                                <ZoneStatusBadge isActive={zone.isActive} />
                                            </td>
                                            <td className="px-4 py-3">
                                                <ZoneActions zone={zone} onToggle={openToggle} onAdmins={setAdminsZone} checking={checkingId === zone.id} />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {/* AC-15: one card per zone on phones and tablets */}
                        <ul className="divide-y divide-neutral-100 lg:hidden">
                            {pageZones.map((zone) => (
                                <li
                                    key={zone.id}
                                    className={`flex flex-col gap-3 p-4 transition-colors ${zone.id === savedZoneId ? 'bg-parkea-50' : ''}`}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <ZoneName zone={zone} />
                                        <ZoneStatusBadge isActive={zone.isActive} />
                                    </div>
                                    {zone.address && <p className="text-body text-neutral-600">{zone.address}</p>}
                                    <dl className="grid grid-cols-2 gap-2 rounded-md bg-neutral-50 p-3 text-center">
                                        <div>
                                            <dt className="text-caption text-neutral-600">Capacidad</dt>
                                            <dd className="font-mono text-body tabular-nums text-neutral-900">{zone.totalSlots}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-caption text-neutral-600">Disponibles</dt>
                                            <dd>
                                                <Availability zone={zone} />
                                            </dd>
                                        </div>
                                        <div className="col-span-2 border-t border-neutral-200 pt-2 text-left">
                                            <dt className="text-caption text-neutral-600">Tipos de vehículo</dt>
                                            <dd className="mt-1">
                                                <ZoneTypes zone={zone} />
                                            </dd>
                                        </div>
                                    </dl>
                                    <ZoneActions zone={zone} onToggle={openToggle} onAdmins={setAdminsZone} checking={checkingId === zone.id} />
                                </li>
                            ))}
                        </ul>

                        {/* AC-11: pagination */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 px-3 py-3 sm:px-4">
                            <p className="text-caption text-neutral-600">
                                Mostrando {rangeStart} a {rangeEnd} de {filteredZones.length} zonas
                            </p>
                            <nav aria-label="Paginación de zonas" className="flex flex-wrap items-center gap-0.5 sm:gap-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (currentPage > 1) setPage(currentPage - 1);
                                    }}
                                    aria-disabled={currentPage === 1 || undefined}
                                    className={pageButton}
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span className="sr-only sm:not-sr-only">Anterior</span>
                                </button>
                                {pageWindow.map((item) =>
                                    typeof item === 'number' ? (
                                        <button
                                            key={item}
                                            type="button"
                                            onClick={() => setPage(item)}
                                            aria-label={`Página ${item}`}
                                            aria-current={item === currentPage ? 'page' : undefined}
                                            className={`flex h-7 w-6 items-center justify-center rounded-md text-label transition-colors sm:w-7 ${item === currentPage ? 'bg-parkea-600 font-medium text-white' : 'text-neutral-600 hover:bg-neutral-100'}`}
                                        >
                                            {item}
                                        </button>
                                    ) : (
                                        <span key={item} className="px-0.5 text-neutral-600 sm:px-1" aria-hidden="true">
                                            …
                                        </span>
                                    ),
                                )}
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (currentPage < totalPages) setPage(currentPage + 1);
                                    }}
                                    aria-disabled={currentPage === totalPages || undefined}
                                    className={pageButton}
                                >
                                    <span className="sr-only sm:not-sr-only">Siguiente</span>
                                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                            </nav>
                        </div>
                    </>
                )}
            </div>

            {/* A new one for each zone, so nothing of the last zone stays */}
            {adminsZone && <ZoneAdminsDialog key={adminsZone.id} zone={adminsZone} onClose={() => setAdminsZone(null)} />}

            <ConfirmDialog
                open={Boolean(pendingZone)}
                variant={dialog?.variant}
                title={dialog?.title}
                message={dialog?.message}
                confirmLabel={dialog?.confirmLabel}
                cancelLabel="Cancelar"
                confirming={confirming}
                error={actionError}
                onConfirm={handleConfirmToggle}
                onCancel={closeToggle}
            />
        </div>
    );
}
