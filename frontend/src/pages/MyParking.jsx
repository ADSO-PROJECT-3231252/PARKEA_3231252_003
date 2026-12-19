import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Clock, MapPin, RefreshCw, SquareParking } from 'lucide-react';
import { getAllZones } from '../services/zoneService';
import { loadErrorText, loadFailure } from '../utils/errorMessages';
import { getZoneAvailability } from '../utils/zones';
import { todayHoursLabel } from '../utils/zoneHours';
import { vehicleTypeLabel } from '../utils/vehicleTypes';
import { AVAILABILITY_BAR, AVAILABILITY_TEXT, countOf, takenPercent, typesOf, zonePagePath } from '../utils/myParking';
import ZoneStatusBadge from '../components/ZoneStatusBadge';
import VehicleTypeIcon from '../components/VehicleTypeIcon';

const PAGE_CLASS = 'mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6';

function PageTitle() {
    return (
        <div className="flex items-start gap-3">
            <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full bg-parkea-50 text-parkea-600 sm:flex" aria-hidden="true">
                <SquareParking className="h-6 w-6" />
            </span>
            <div className="min-w-0">
                <h1 className="text-title font-display uppercase text-neutral-900">Mi parqueadero</h1>
                <p className="mt-1 text-body text-neutral-600">
                    Elige una zona para ver sus cupos, sus reservas de hoy y sus ingresos.
                </p>
            </div>
        </div>
    );
}

// HU-34 AC-01: the free spots of the zone now, of all the types it accepts,
// with their state in words (HU-31 AC-14: never the color alone)
function FreeSpots({ zone }) {
    const free = zone.availableSlots ?? 0;
    const total = zone.totalSlots ?? 0;
    const { state, text } = getZoneAvailability(free, total);
    return (
        <div className="mt-4 rounded-md bg-neutral-50 px-4 py-3">
            <p className="text-label text-neutral-600">Cupos libres ahora</p>
            <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                <span className="text-body text-neutral-900">
                    <span className={`font-mono text-title tabular-nums ${AVAILABILITY_TEXT[state]}`}>{free}</span>{' '}
                    de <span className="font-mono tabular-nums">{total}</span>
                    <span className="sr-only">,</span>
                </span>
                <span className={`text-label font-medium ${AVAILABILITY_TEXT[state]}`}>{text}</span>
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-200" aria-hidden="true">
                <div className={`h-full rounded-full ${AVAILABILITY_BAR[state]}`} style={{ width: `${takenPercent(free, total)}%` }} />
            </div>
        </div>
    );
}

// HU-31: each type of the zone with its free spots. A type turned off keeps
// its spots and says that it takes no new reservations (AC-05).
function TypesOfZone({ zone }) {
    const types = typesOf(zone.vehicleTypes);
    if (types.length === 0) return null;
    return (
        <ul aria-label="Cupos libres por tipo de vehículo" className="mt-4 space-y-2 text-caption">
            {types.map((type) => (
                <li key={type.vehicleType} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                    <span className="flex items-center gap-1.5 font-medium text-neutral-900">
                        <VehicleTypeIcon type={type.vehicleType} className="h-4 w-4 shrink-0 text-parkea-600" />
                        {vehicleTypeLabel(type.vehicleType)}
                        <span className="sr-only">:</span>
                    </span>
                    {type.isAccepting === false ? (
                        <span className="text-neutral-600">No recibe reservas nuevas</span>
                    ) : (
                        <span className="whitespace-nowrap text-neutral-700">
                            <span className="font-mono tabular-nums">{type.availableSlots}</span> de{' '}
                            <span className="font-mono tabular-nums">{type.totalSlots}</span>{' '}
                            {type.availableSlots === 1 ? 'libre' : 'libres'}
                        </span>
                    )}
                </li>
            ))}
        </ul>
    );
}

// HU-34 AC-01: one zone of the list. Its name is the link, and the link
// covers the whole card, so a click anywhere on it opens the zone. With the
// keyboard the whole card shows the focus.
function ZoneCard({ zone }) {
    return (
        <article
            className={`relative flex h-full flex-col rounded-lg border border-neutral-200 bg-white p-5 transition-colors
 hover:border-parkea-600 has-[a:focus-visible]:border-parkea-600 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-parkea-600`}
        >
            <div className="flex items-start gap-3">
                <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${zone.isActive ? 'bg-parkea-50 text-parkea-600' : 'bg-danger-soft text-danger'}`}
                    aria-hidden="true"
                >
                    <SquareParking className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                    <h2 className="text-subtitle font-display uppercase text-neutral-900 wrap-anywhere">
                        <Link to={zonePagePath(zone.id)} className="after:absolute after:inset-0 after:rounded-lg focus:outline-none">
                            {zone.name}
                        </Link>
                    </h2>
                    <div className="mt-1">
                        <ZoneStatusBadge isActive={zone.isActive} />
                    </div>
                </div>
            </div>

            <ul className="mt-3 space-y-1 text-caption text-neutral-600">
                <li className="flex items-start gap-1.5 wrap-anywhere">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                        <span className="sr-only">Dirección: </span>
                        {zone.address}
                    </span>
                </li>
                <li className="flex items-start gap-1.5">
                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{todayHoursLabel(zone)}</span>
                </li>
            </ul>

            <FreeSpots zone={zone} />
            <TypesOfZone zone={zone} />

            <span className="mt-auto flex items-center gap-1.5 pt-4 text-label font-medium text-parkea-700" aria-hidden="true">
                Ver la zona
                <ArrowRight className="h-4 w-4" />
            </span>
        </article>
    );
}

// HU-34 AC-01: "Mi parqueadero", the zones of the zone administrator, with
// their status and their free spots now. GET /zones/all only brings them
// theirs. With one zone, the zone opens directly.
export default function MyParking() {
    const [zones, setZones] = useState(null);
    const [loading, setLoading] = useState(true);
    const [failure, setFailure] = useState(null);

    const fetchZones = useCallback(() => {
        getAllZones()
            .then(({ data }) => {
                setZones(data.zones);
                setFailure(null);
            })
            .catch((err) => setFailure(loadFailure(err)))
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => {
        fetchZones();
    }, [fetchZones]);

    const handleRetry = () => {
        setLoading(true);
        setFailure(null);
        fetchZones();
    };

    if (!loading && !failure && zones.length === 1) {
        return <Navigate to={zonePagePath(zones[0].id)} replace />;
    }

    let content;
    if (loading) {
        content = (
            <p role="status" aria-live="polite" className="rounded-lg border border-neutral-200 bg-white p-6 text-body text-neutral-600">
                Cargando tus zonas…
            </p>
        );
    } else if (failure) {
        content = (
            <div role="alert" className="motion-safe:animate-fade-in flex flex-col items-start gap-3 rounded-lg border border-neutral-200 bg-white p-6">
                <p className="flex items-center gap-2 text-body text-danger">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {loadErrorText('No pudimos cargar tus zonas.', failure)}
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
        );
    } else if (zones.length === 0) {
        content = (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-neutral-200 bg-white px-6 py-12 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-parkea-50 text-parkea-600" aria-hidden="true">
                    <SquareParking className="h-6 w-6" />
                </span>
                {/* HU-38 (#494) AC-05: also when the super admin removed them
                    from their last zone, which does not take away the role */}
                <h2 className="text-subtitle font-display uppercase text-neutral-900">No administras ninguna zona en este momento</h2>
                <p className="max-w-md text-body text-neutral-600">
                    Si te invitan a una zona o te aprueban una solicitud, la verás aquí.
                </p>
            </div>
        );
    } else {
        content = (
            <>
                <p className="mb-4 text-label text-neutral-600">{countOf(zones.length, 'zona a tu cargo', 'zonas a tu cargo')}</p>
                <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                    {zones.map((zone) => (
                        <li key={zone.id}>
                            <ZoneCard zone={zone} />
                        </li>
                    ))}
                </ul>
            </>
        );
    }

    return (
        <div className={PAGE_CLASS}>
            <title>Mi parqueadero | PARKEA</title>
            <PageTitle />
            <div className="mt-6">{content}</div>
        </div>
    );
}
