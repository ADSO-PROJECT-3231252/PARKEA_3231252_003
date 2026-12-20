import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
    Star,
    Pencil,
    Trash2,
    Plus,
    RefreshCw,
    AlertCircle,
    ChevronLeft,
    ChevronRight,
    Info,
} from 'lucide-react';
import { getVehicles, setDefaultVehicle, deleteVehicle } from '../services/vehicleService';
import { loadErrorText, loadFailure, MAX_ACTIVE_VEHICLES, translateError } from '../utils/errorMessages';
import ConfirmDialog from '../components/ConfirmDialog';
import { vehicleTypeLabel } from '../utils/vehicleTypes';
import { isBicycle, vehicleIdText } from '../utils/vehicleIdentity';
import VehicleTypeIcon from '../components/VehicleTypeIcon';

// AC-10: the list must be paginated when there are more than 9 vehicles.
const PAGE_SIZE = 9;

// One flash message slot for the whole page (same idea as FLASH_MESSAGES in
// Login.jsx). Added/updated arrive through location.state after a redirect;
// deleted is set here, since deleting never leaves the page.
const FLASH_MESSAGES = {
    vehicleAdded: 'Vehículo registrado correctamente.',
    vehicleUpdated: 'Vehículo actualizado correctamente.',
    vehicleDeleted: 'Vehículo eliminado correctamente.',
};

// Uses a single neutral color for all plates, regardless of vehicle type.
// Colombian plate colors depend on the type of service (private/public/
// official), not vehicle type, a fact the system doesn't track, so
// coloring by vehicleType would misrepresent something we can't verify.
function LicensePlate({ plate }) {
    return (
        <div className="flex w-[128px] shrink-0 flex-col items-center overflow-hidden rounded-md border-2 border-neutral-900 bg-neutral-200">
            <p className="mt-1 font-mono text-subtitle font-bold tracking-wider text-neutral-900">{plate}</p>
            <div className="flex w-full items-center justify-center gap-1 bg-neutral-900 py-0.5">
                <span className="text-[10px] font-bold uppercase tracking-widest text-white">Colombia</span>
                <span className="flex h-2 w-3 flex-col overflow-hidden rounded-[1px]" aria-hidden="true">
                    <span className="h-1 bg-flag-yellow" />
                    <span className="h-[2px] bg-flag-blue" />
                    <span className="h-[2px] bg-flag-red" />
                </span>
            </div>
        </div>
    );
}

// #428: a bicycle has no plate. Where the plate goes, its card shows the
// serial of its frame (its reference) in a box like the plate, without the
// Colombian stripe, since it is not a plate; without one, "Sin referencia".
// Up to 30 characters: a long one goes on to the next line inside the box.
// min-w-0 lets the text shrink inside the box: the accessibility panel sets
// overflow-wrap: break-word from 64rem, and a flex child that does not shrink
// would go out of the box with a bigger text or spacing.
function FrameReference({ frameSerial }) {
    return (
        <div className="flex min-h-[52px] w-[128px] shrink-0 items-center justify-center rounded-md border-2 border-neutral-900 bg-neutral-200 px-2 py-1.5 text-center">
            {frameSerial ? (
                <p className="min-w-0 font-mono text-body font-bold tracking-wide wrap-anywhere text-neutral-900">
                    <span className="sr-only">Referencia </span>
                    {frameSerial}
                </p>
            ) : (
                <p className="min-w-0 text-body font-medium text-neutral-900">Sin referencia</p>
            )}
        </div>
    );
}

function VehicleCard({ vehicle, onSetDefault, settingDefaultId, onEdit, onDelete }) {
    const typeLabel = vehicleTypeLabel(vehicle.vehicleType);
    const isSettingThis = settingDefaultId === vehicle.id;
    const defaultActionLabel = isSettingThis ? 'Marcando…' : 'Marcar como predeterminado';
    const vehicleDescription = `${vehicle.brand} ${vehicle.model}, ${vehicleIdText(vehicle)}`;

    return (
        <div
            className={`relative rounded-lg border-2 bg-white p-6 pt-8 ${vehicle.isDefault ? 'border-parkea-600' : 'border-neutral-200'
                }`}
        >
            {/* #465: on the top border of the card. With the options of the
                accessibility panel index.css puts it in the flow, so that in
                two or three lines it pushes the data down (data-vehicle-tag) */}
            <div data-vehicle-tag className="absolute -top-3 left-4">
                {vehicle.isDefault ? (
                    <span
                        id={`default-badge-${vehicle.id}`}
                        tabIndex={-1}
                        className="flex items-center gap-1.5 rounded-full border border-parkea-600 bg-white px-3 py-1 text-label font-medium text-parkea-600 focus:outline-none"
                    >
                        <Star className="h-3.5 w-3.5 fill-gold-500 text-gold-500" aria-hidden="true" />
                        Predeterminado
                    </span>
                ) : (
                    <button
                        type="button"
                        onClick={() => onSetDefault(vehicle.id)}
                        aria-disabled={settingDefaultId !== null || undefined}
                        aria-label={`${defaultActionLabel}: ${vehicleDescription}`}
                        className="flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 py-1 text-label font-medium text-neutral-600 transition-colors hover:border-parkea-600 hover:text-parkea-600 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:border-neutral-300 aria-disabled:hover:text-neutral-600"
                    >
                        <Star className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
                        {defaultActionLabel}
                    </button>
                )}
            </div>

            <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[auto_1fr_auto] lg:items-center">
                {/* #465: below 360 px the card has 197 px inside: the plate
                    (128 px), the gap and a circle of 64 px went 7 px out of
                    it, so the circle is 56 px there, and the buttons have less
                    padding so "Eliminar" fits */}
                <div className="flex items-center gap-3">
                    {isBicycle(vehicle) ? <FrameReference frameSerial={vehicle.frameSerial} /> : <LicensePlate plate={vehicle.plate} />}
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-parkea-50 text-parkea-600 min-[22.5rem]:h-16 min-[22.5rem]:w-16">
                        <VehicleTypeIcon type={vehicle.vehicleType} className="h-7 w-7" />
                    </span>
                </div>

                {/* #429: below 360 px the four data go one under the other. In
                    two columns each one had 82 px at 320 px, and brands of the
                    lists such as Specialized, Diamondback or International
                    broke in the middle of the word. From 360 px two columns
                    fit them (a name with a hyphen, like Harley-Davidson, breaks
                    at its hyphen). */}
                {/* #465: with the options of the accessibility panel, index.css
                    gives these data and the buttons more room (data-vehicle-*),
                    and does not split their words with a hyphen (data-whole-words) */}
                <div
                    data-vehicle-details
                    className="grid min-w-0 grid-cols-1 gap-x-8 gap-y-2 min-[22.5rem]:grid-cols-2 lg:grid-cols-[130px_140px_minmax(0,1fr)]"
                >
                    <div data-whole-words className="min-w-0 wrap-anywhere lg:col-start-1 lg:row-start-1">
                        <p className="text-caption text-neutral-600">Marca</p>
                        <p className="text-body font-medium text-neutral-900">{vehicle.brand}</p>
                    </div>
                    <div data-whole-words className="min-w-0 wrap-anywhere lg:col-start-2 lg:row-start-1">
                        <p className="text-caption text-neutral-600">Modelo</p>
                        <p className="text-body font-medium text-neutral-900">{vehicle.model}</p>
                    </div>
                    <div data-whole-words className="min-w-0 wrap-anywhere lg:col-start-1 lg:row-start-2">
                        <p className="text-caption text-neutral-600">Color</p>
                        <p className="text-body font-medium text-neutral-900">{vehicle.color}</p>
                    </div>
                    <div data-whole-words className="min-w-0 wrap-anywhere lg:col-start-2 lg:row-start-2">
                        <p className="text-caption text-neutral-600">Tipo</p>
                        <p className="text-body font-medium text-neutral-900">{typeLabel}</p>
                    </div>
                    {vehicle.visualDescription && (
                        <div
                            data-vehicle-description
                            className="min-w-0 min-[22.5rem]:col-span-2 lg:col-span-1 lg:col-start-3 lg:row-span-2 lg:row-start-1"
                        >
                            <p className="text-caption text-neutral-600">Descripción visual</p>
                            <p className="text-body font-medium break-words text-neutral-900">
                                {vehicle.visualDescription}
                            </p>
                        </div>
                    )}
                </div>

                <div data-vehicle-actions className="flex shrink-0 gap-2 lg:flex-col">
                    <button
                        type="button"
                        onClick={() => onEdit(vehicle.id)}
                        aria-label={`Editar ${vehicleDescription}`}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600 min-[22.5rem]:px-4 lg:flex-none"
                    >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Editar
                    </button>
                    <button
                        type="button"
                        onClick={() => onDelete(vehicle)}
                        aria-label={`Eliminar ${vehicleDescription}`}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-danger px-3 py-1.5 text-label text-danger transition-colors hover:bg-danger-soft min-[22.5rem]:px-4 lg:flex-none"
                    >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Eliminar
                    </button>
                </div>
            </div>
        </div>
    );
}

export default function VehicleList() {
    const navigate = useNavigate();
    const location = useLocation();

    const [vehicles, setVehicles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [page, setPage] = useState(1);
    const [settingDefaultId, setSettingDefaultId] = useState(null);
    // #307: the error of an action on the page (setting the default vehicle,
    // or deleting one that no longer exists). The message gets the focus,
    // because the button that was pressed can disappear with its vehicle, and
    // on a phone the message is above. Each action clears it first, so the
    // same message shown again also gets the focus.
    const [pageError, setPageError] = useState('');
    const headingRef = useRef(null);
    const pageErrorRef = useRef(null);
    useEffect(() => {
        if (pageError) pageErrorRef.current?.focus();
    }, [pageError]);

    // HU-13: delete confirmation dialog state. deleteTarget holds the whole
    // vehicle object (not just the id) so the dialog can show its brand/model/
    // plate (or, #428, the reference of a bicycle) in the confirmation message.
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState('');

    // AC-07 (HU-10) / AC-08 (HU-12) / HU-13: a single success message, shown
    // for 3 seconds. The redirect state is cleared once so a page refresh
    // doesn't show the message again.
    const [flash, setFlash] = useState(() => {
        if (location.state?.vehicleAdded) return FLASH_MESSAGES.vehicleAdded;
        if (location.state?.vehicleUpdated) return FLASH_MESSAGES.vehicleUpdated;
        return '';
    });

    useEffect(() => {
        if (!flash) return;
        if (location.state) navigate(location.pathname + location.search, { replace: true, state: null });
        const timer = setTimeout(() => setFlash(''), 3000);
        return () => clearTimeout(timer);
        // Intentional: only runs when the message changes, not on every navigate/location change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [flash]);

    const fetchVehicles = useCallback(() => {
        getVehicles()
            .then(({ data }) => {
                setVehicles(data.vehicles);
                setError(false);
            })
            .catch((err) => setError(loadFailure(err)))
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => {
        fetchVehicles();
    }, [fetchVehicles]);

    // #412: the button that was pressed becomes the "Predeterminado" badge, so
    // once the list arrives the focus goes to that badge, or to the heading when
    // the vehicle is not on screen or the list failed to load.
    const focusDefaultRef = useRef(null);
    useEffect(() => {
        const id = focusDefaultRef.current;
        if (!id) return;
        focusDefaultRef.current = null;
        (document.getElementById(`default-badge-${id}`) ?? headingRef.current)?.focus();
    }, [vehicles, error]);

    const handleRetry = () => {
        setLoading(true);
        setError(false);
        fetchVehicles();
    };

    // AC-05 / AC-06: sets a new default vehicle. The backend clears the
    // previous default; the frontend just re-fetches to reflect the new order
    // (AC-07/AC-08 ordering is already handled server-side, see vehicleService).
    const handleSetDefault = (id) => {
        // #412: the buttons are aria-disabled while one is saved, so a second Enter or click still arrives here
        if (settingDefaultId !== null) return;
        setSettingDefaultId(id);
        setPageError('');
        setDefaultVehicle(id)
            .then(() => {
                focusDefaultRef.current = id;
                fetchVehicles();
            })
            .catch((err) => {
                const code = err.response?.data?.code;
                setPageError(translateError(code));
                if (code === 'VEHICLE_NOT_FOUND') {
                    fetchVehicles();
                }
            })
            .finally(() => setSettingDefaultId(null));
    };

    const handleEdit = (id) => navigate(`/vehicles/${id}/edit`);

    // AC-01: opens the confirmation dialog for this specific vehicle.
    const handleDelete = (vehicle) => {
        setDeleteTarget(vehicle);
        setDeleteError('');
    };

    const handleCancelDelete = () => {
        if (deleting) return;
        setDeleteTarget(null);
        setDeleteError('');
    };

    // AC-02/AC-03/AC-04/AC-06 are already enforced by the backend's eliminar()
    // controller (blocks active reservations, soft-deletes, reassigns the
    // default vehicle, scopes the query to the authenticated owner) -- this
    // just calls it and reacts to the result.
    const handleConfirmDelete = () => {
        if (!deleteTarget) return;
        setDeleting(true);
        setDeleteError('');
        setPageError('');
        deleteVehicle(deleteTarget.id)
            .then(() => {
                // AC-05: no full page reload -- closing the dialog and
                // re-fetching updates the list and the reassigned default
                // (if any) in place.
                // Remove the confirmed deletion before the dialog restores focus.
                setVehicles((list) => list.filter((vehicle) => vehicle.id !== deleteTarget.id));
                setDeleteTarget(null);
                setFlash(FLASH_MESSAGES.vehicleDeleted);
                fetchVehicles();
            })
            .catch((err) => {
                // AC-02/AC-07: shown inside the dialog, not as a page banner --
                // the user is mid-confirmation and this is the direct result of
                // the action they just took. VEHICLE_HAS_ACTIVE_RESERVATION
                // already has its own message in errorMessages.js; anything
                // else falls back to translateError's generic message.
                const code = err.response?.data?.code;
                if (code === 'VEHICLE_NOT_FOUND') {
                    // #307: another device already deleted it, so there is
                    // nothing left to confirm: close the dialog and say it on
                    // the page (the message gets the focus) while the list loads
                    setDeleteTarget(null);
                    setPageError(translateError(code));
                    fetchVehicles();
                    return;
                }
                setDeleteError(translateError(code));
            })
            .finally(() => setDeleting(false));
    };

    // #389: with the most vehicles allowed, the button stays (so its place and
    // the focus do not change) but says why it does not open the form, before
    // the person fills it in and only learns it from the 409. It uses
    // aria-disabled and a guard, not disabled, so it can still get the focus.
    const atVehicleLimit = !loading && !error && vehicles.length >= MAX_ACTIVE_VEHICLES;
    const handleAdd = () => {
        if (atVehicleLimit) return;
        navigate('/vehicles/new');
    };

    const totalPages = Math.max(1, Math.ceil(vehicles.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const paginatedVehicles = vehicles.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    return (
        <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
            <title>Mis vehículos | PARKEA</title>
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h1 ref={headingRef} tabIndex={-1} className="text-title font-display uppercase text-neutral-900">
                        Mis vehículos
                    </h1>
                    <p className="mt-1 text-body text-neutral-600">
                        Administra los vehículos que tienes registrados para tus reservas.
                    </p>
                </div>

                <div className="flex flex-col items-start gap-2 sm:items-end">
                    <button
                        type="button"
                        onClick={handleAdd}
                        aria-disabled={atVehicleLimit || undefined}
                        aria-describedby={atVehicleLimit ? 'vehicle-limit-notice' : undefined}
                        className="press flex items-center gap-2 rounded-md bg-parkea-600 px-4 py-2 text-label text-white transition-colors hover:bg-parkea-700 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:bg-parkea-600"
                    >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Agregar vehículo
                    </button>
                    {atVehicleLimit && (
                        <p id="vehicle-limit-notice" className="flex max-w-xs items-start gap-1.5 text-caption text-neutral-600 sm:text-right">
                            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Tienes el máximo de {MAX_ACTIVE_VEHICLES} vehículos. Elimina uno para registrar otro.
                        </p>
                    )}
                </div>
            </div>

            {flash && (
                <p role="status" className="motion-safe:animate-fade-in mt-4 rounded-md bg-parkea-50 px-3 py-2 text-center text-caption text-parkea-700">
                    {flash}
                </p>
            )}

            {pageError && (
                <p ref={pageErrorRef} tabIndex={-1} role="alert" className="motion-safe:animate-fade-in mt-4 rounded-md bg-danger-soft px-3 py-2 text-body text-danger focus:outline-none">
                    {pageError}
                </p>
            )}

            <div className="mt-6">
                {loading && (
                    <p role="status" aria-live="polite" className="text-body text-neutral-600">
                        Cargando vehículos…
                    </p>
                )}

                {!loading && error && (
                    <div role="alert" className="motion-safe:animate-fade-in flex flex-col items-start gap-3 rounded-lg border border-danger-soft bg-danger-soft p-5">
                        <p className="flex items-center gap-2 text-body text-danger">
                            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {loadErrorText('No pudimos cargar tus vehículos.', error)}
                        </p>
                        <button
                            type="button"
                            onClick={handleRetry}
                            className="flex items-center gap-1.5 rounded-md border border-danger px-3 py-1.5 text-label text-danger transition-colors hover:bg-white"
                        >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            Reintentar
                        </button>
                    </div>
                )}

                {!loading && !error && vehicles.length === 0 && (
                    <div className="flex flex-col items-start gap-3 rounded-lg border border-neutral-200 bg-white p-5">
                        <p className="text-body text-neutral-600">Aún no tienes vehículos registrados.</p>
                        <button
                            type="button"
                            onClick={() => navigate('/vehicles/new')}
                            className="press flex items-center gap-2 rounded-md bg-parkea-600 px-4 py-2 text-label text-white transition-colors hover:bg-parkea-700"
                        >
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            Agregar vehículo
                        </button>
                    </div>
                )}

                {!loading && !error && paginatedVehicles.length > 0 && (
                    <>
                        <div className="grid grid-cols-1 gap-5">
                            {paginatedVehicles.map((vehicle) => (
                                <VehicleCard
                                    key={vehicle.id}
                                    vehicle={vehicle}
                                    onSetDefault={handleSetDefault}
                                    settingDefaultId={settingDefaultId}
                                    onEdit={handleEdit}
                                    onDelete={handleDelete}
                                />
                            ))}
                        </div>

                        {totalPages > 1 && (
                            <nav aria-label="Paginación de vehículos" className="mt-6 flex items-center justify-center gap-4">
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (currentPage > 1) setPage(currentPage - 1);
                                    }}
                                    aria-disabled={currentPage === 1 || undefined}
                                    aria-label="Página anterior"
                                    className="flex items-center gap-1 rounded-md border border-neutral-200 px-3 py-1.5 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:border-neutral-200 aria-disabled:hover:text-neutral-900"
                                >
                                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                                    Anterior
                                </button>
                                <span className="text-label text-neutral-600" aria-live="polite">
                                    Página {currentPage} de {totalPages}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (currentPage < totalPages) setPage(currentPage + 1);
                                    }}
                                    aria-disabled={currentPage === totalPages || undefined}
                                    aria-label="Página siguiente"
                                    className="flex items-center gap-1 rounded-md border border-neutral-200 px-3 py-1.5 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:border-neutral-200 aria-disabled:hover:text-neutral-900"
                                >
                                    Siguiente
                                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                </button>
                            </nav>
                        )}

                        <p className="mt-6 flex items-center justify-center gap-1.5 text-caption text-neutral-600">
                            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            El vehículo predeterminado se seleccionará automáticamente al realizar una reserva.
                        </p>
                    </>
                )}
            </div>

            <ConfirmDialog
                open={Boolean(deleteTarget)}
                fallbackFocusRef={headingRef}
                variant="danger"
                title="Eliminar vehículo"
                message={
                    deleteTarget ? (
                        <>
                            ¿Estás seguro de que deseas eliminar tu{' '}
                            {/* #465: the panel does not split the brand or the model with a hyphen */}
                            <span data-whole-words>{`${deleteTarget.brand} ${deleteTarget.model}`}</span>{' '}
                            ({vehicleIdText(deleteTarget)})? Esta acción no se puede deshacer.
                        </>
                    ) : ''
                }
                confirmLabel="Confirmar"
                cancelLabel="Cancelar"
                confirming={deleting}
                error={deleteError}
                onConfirm={handleConfirmDelete}
                onCancel={handleCancelDelete}
            />
        </div>
    );
}
