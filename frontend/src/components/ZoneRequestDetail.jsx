import { lazy, Suspense } from 'react';
import { ExternalLink, ImageOff } from 'lucide-react';
import RequestPhoto from './RequestPhoto';
import { getZoneRequestPhoto } from '../services/adminService';
import { PHOTO_HINT } from '../utils/zonePhoto';
import { formatCurrency, formatPhone } from '../utils/format';
import { groupedWeekHours } from '../utils/zoneHours';
import { vehicleTypeLabel } from '../utils/vehicleTypes';
import { coordinatesText, googleMapsUrl } from '../utils/zoneRequestReview';

// #485 (HU-33): everything a request to register a parking lot carries, so
// the super admin can decide without leaving the list. The data go in the
// formats of the rest of the app: the hours of "Reservar cupo", the rates
// with formatCurrency and the phones with formatPhone.

// Leaflet is only downloaded when a detail opens (like the zone forms), so
// it adds no weight to the list. #525: the map shows the pin and does not let
// it move.
const LocationPicker = lazy(() =>
    import('./LocationPicker').catch(() => ({ default: MapUnavailable })),
);

// If the map code can't be downloaded, the coordinates are still above it (the
// same text as the read-only map of the zone forms, #525)
function MapUnavailable() {
    return (
        <p role="alert" className="w-full rounded-lg border border-neutral-200 bg-neutral-50 px-6 py-8 text-center text-caption text-neutral-600">
            No pudimos cargar el mapa. La latitud y la longitud de la zona están arriba.
        </p>
    );
}

function MapLoading() {
    return (
        <div className="flex h-[280px] w-full items-center justify-center rounded-lg border border-neutral-200 bg-neutral-100 sm:h-[320px]">
            <p role="status" aria-live="polite" className="text-body text-neutral-600">
                Cargando mapa…
            </p>
        </div>
    );
}

const SECTION_TITLE = 'mb-2 text-caption font-medium uppercase tracking-wide text-neutral-600';
const TERM = 'text-caption text-neutral-600';
const PHOTO_BOX = 'aspect-[4/3] w-full max-w-sm';

// A term and its value; on a phone the value goes under the term
function Item({ term, children }) {
    return (
        <div className="grid gap-x-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <dt className={TERM}>{term}</dt>
            <dd className="min-w-0 break-words text-body text-neutral-900">{children}</dd>
        </div>
    );
}

// The hours of the week, Monday to Sunday, like "Reservar cupo"
function Hours({ request }) {
    if (request.open24h) return 'Abierta 24 horas';
    return (
        // The days and "Cerrada" go whole to the next line, without a hyphen
        <ul data-whole-words>
            {groupedWeekHours(request).map((group) => (
                <li key={group.key}>
                    {group.days} <span className={group.open ? '' : 'text-neutral-600'}>{group.text}</span>
                </li>
            ))}
        </ul>
    );
}

export default function ZoneRequestDetail({ id, request, actions = null }) {
    return (
        // Two columns from 1024 px: between 768 and 1023 px, with a bigger text,
        // the column of the table was too narrow for "Bicicleta"
        <div id={id} className="grid gap-6 border-t border-neutral-200 p-5 lg:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-6">
                <section aria-labelledby={`${id}-lot`}>
                    <h3 id={`${id}-lot`} className={SECTION_TITLE}>Parqueadero</h3>
                    <dl className="flex flex-col gap-2">
                        <Item term="Descripción">
                            <span className="whitespace-pre-line">{request.description}</span>
                        </Item>
                        {request.nit && (
                            <Item term="NIT">
                                <span className="font-mono">{request.nit}</span>
                            </Item>
                        )}
                        {request.contactPhone && (
                            <Item term="Teléfono">
                                <span className="tabular-nums">{formatPhone(request.contactPhone)}</span>
                            </Item>
                        )}
                        <Item term="Horario">
                            <Hours request={request} />
                        </Item>
                    </dl>
                </section>

                <section aria-labelledby={`${id}-types`}>
                    <h3 id={`${id}-types`} className={SECTION_TITLE}>Tipos de vehículo</h3>
                    {/* On a phone the three columns do not fit with a bigger text
                        (at 320 px and 150 % "$ 3.000" broke in two), so each type
                        goes in its own block there; from 640 px, the table */}
                    <ul data-whole-words className="flex flex-col gap-2 sm:hidden">
                        {(request.vehicleTypes ?? []).map((type) => (
                            <li key={type.vehicleType} className="rounded-md border border-neutral-200 px-3 py-2">
                                <p className="text-label font-medium text-neutral-900">{vehicleTypeLabel(type.vehicleType)}</p>
                                <dl className="mt-1 flex flex-col gap-0.5 text-body">
                                    <div className="flex flex-wrap justify-between gap-x-3">
                                        <dt className="text-neutral-600">Cupos</dt>
                                        <dd className="font-mono tabular-nums text-neutral-900">{type.totalSlots}</dd>
                                    </div>
                                    <div className="flex flex-wrap justify-between gap-x-3">
                                        <dt className="text-neutral-600">Tarifa por hora</dt>
                                        <dd className="font-mono tabular-nums text-neutral-900 [overflow-wrap:normal] [white-space:nowrap]">
                                            {formatCurrency(type.hourlyRate)}
                                        </dd>
                                    </div>
                                </dl>
                            </li>
                        ))}
                    </ul>
                    <table data-whole-words className="hidden w-full border-separate border-spacing-0 overflow-hidden rounded-md border border-neutral-200 text-body sm:table">
                        <thead className="bg-neutral-50 text-label text-neutral-900">
                            <tr>
                                <th scope="col" className="border-b border-neutral-200 px-3 py-2 text-left font-medium">Tipo</th>
                                <th scope="col" className="border-b border-neutral-200 px-3 py-2 text-right font-medium">Cupos</th>
                                <th scope="col" className="border-b border-neutral-200 px-3 py-2 text-right font-medium">Tarifa por hora</th>
                            </tr>
                        </thead>
                        <tbody>
                            {(request.vehicleTypes ?? []).map((type, index, all) => {
                                const line = index < all.length - 1 ? 'border-b border-neutral-200' : '';
                                return (
                                    <tr key={type.vehicleType}>
                                        <th scope="row" className={`${line} px-3 py-2 text-left font-normal text-neutral-900`}>
                                            {vehicleTypeLabel(type.vehicleType)}
                                        </th>
                                        <td className={`${line} px-3 py-2 text-right font-mono tabular-nums`}>{type.totalSlots}</td>
                                        <td className={`${line} whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums`}>
                                            {formatCurrency(type.hourlyRate)}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </section>

                <section aria-labelledby={`${id}-sender`}>
                    <h3 id={`${id}-sender`} className={SECTION_TITLE}>Quién la envió</h3>
                    <dl className="flex flex-col gap-2">
                        <Item term="Nombre">{request.user?.fullName}</Item>
                        <Item term="Correo">
                            <span className="break-all">{request.user?.email}</span>
                        </Item>
                        {request.user?.phone && (
                            <Item term="Teléfono">
                                <span className="tabular-nums">{formatPhone(request.user.phone)}</span>
                            </Item>
                        )}
                    </dl>
                </section>
            </div>

            <div className="flex min-w-0 flex-col gap-4">
                {/* HU-35 AC-01 and AC-02 (#489): the optional photo, read only
                    while the request is Pending (it moves to the zone when it
                    is approved, and it is removed when it is rejected) */}
                {request.status === 'Pending' && request.hasPhoto && (
                    <section aria-labelledby={`${id}-photo`} className="flex flex-col items-start gap-3">
                        <h3 id={`${id}-photo`} className={SECTION_TITLE}>Foto</h3>
                        <RequestPhoto
                            requestId={request.id}
                            name={request.name}
                            load={getZoneRequestPhoto}
                            className={PHOTO_BOX}
                            loading={
                                <p role="status" className={`${PHOTO_BOX} flex items-center justify-center rounded-md bg-neutral-100 text-caption text-neutral-600`}>
                                    Cargando la foto…
                                </p>
                            }
                            fallback={
                                <p className="flex items-start gap-2 text-body text-neutral-600">
                                    <ImageOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                    No pudimos cargar la foto. Cierra el detalle y ábrelo de nuevo para intentarlo otra vez.
                                </p>
                            }
                        />
                        <p className="text-caption text-neutral-600">
                            {PHOTO_HINT} Si apruebas la solicitud, será la foto de la zona, y puedes quitarla después en "Editar zona".
                        </p>
                    </section>
                )}

                <section aria-labelledby={`${id}-place`} className="flex flex-col items-start gap-3">
                    <h3 id={`${id}-place`} className={SECTION_TITLE}>Ubicación</h3>
                    {/* Above the map: when its tiles do not load, the map says the
                        latitude and the longitude are above it (#525) */}
                    <p className="font-mono text-body text-neutral-900">{coordinatesText(request)}</p>
                    <div className="w-full">
                        <Suspense fallback={<MapLoading />}>
                            <LocationPicker position={[Number(request.latitude), Number(request.longitude)]} readOnly />
                        </Suspense>
                    </div>
                    <a
                        href={googleMapsUrl(request)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-11 items-center gap-2 rounded-md border border-neutral-200 px-4 py-2 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                    >
                        <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Ver en Google Maps
                        <span className="sr-only"> (se abre en una pestaña nueva)</span>
                    </a>
                </section>

                {request.status === 'Rejected' && request.rejectionReason && (
                    <section aria-labelledby={`${id}-reason`} className="rounded-md border border-danger/30 bg-danger-soft px-4 py-3">
                        <h3 id={`${id}-reason`} className="text-label text-neutral-900">Motivo del rechazo</h3>
                        <p className="mt-0.5 whitespace-pre-line break-words text-body text-neutral-700">{request.rejectionReason}</p>
                    </section>
                )}

                {actions && (
                    <div className="mt-auto flex flex-col gap-3 border-t border-neutral-200 pt-4 min-[400px]:flex-row-reverse min-[400px]:justify-start">
                        {actions}
                    </div>
                )}
            </div>
        </div>
    );
}
