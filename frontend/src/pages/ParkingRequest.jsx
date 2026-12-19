import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Plus, RefreshCw, Send, SquareParking, X } from 'lucide-react';
import useZoneForm from '../hooks/useZoneForm';
import { useAuth } from '../hooks/useAuth';
import ZoneFormFields from '../components/ZoneFormFields';
import Field from '../components/ZoneField';
import RequestPhotoField from '../components/RequestPhotoField';
import RequestPhoto from '../components/RequestPhoto';
import { getProfile } from '../services/userService';
import { getMyZoneRequests, sendZoneRequest } from '../services/zoneRequestService';
import { COLOMBIA_TIME_ZONE, formatCurrency, formatDate } from '../utils/format';
import { loadErrorText, loadFailure, translateError } from '../utils/errorMessages';
import { VEHICLE_TYPES } from '../utils/vehicleTypes';
import { ZONE_LIMITS, zoneInputClass as inputClass } from '../utils/zoneForm';
import {
    DESCRIPTION_MAX,
    REQUEST_FIELDS,
    buildRequestPayload,
    hasPending,
    lengthOf,
    mapRequestApiError,
    newRequestForm,
    statusOf,
    validateRequestForm,
} from '../utils/zoneRequest';

const PHONE_HINT = 'Es público: los usuarios lo verán al reservar para llamarte.';
// AC-02: a first request starts with the phone of the account; one sent again
// after a rejection starts with the phone of that request
const hintsOf = (fromRejected) => ({
    name: 'Nombre con el que los usuarios verán tu parqueadero. No puede ser el de otra zona.',
    address: 'Dirección exacta del parqueadero.',
    contactPhone: fromRejected
        ? `${PHONE_HINT} Puedes cambiarlo o borrarlo.`
        : `${PHONE_HINT} Empieza con el teléfono de tu cuenta; puedes cambiarlo o borrarlo.`,
});

// HU-31 AC-01: the line under the spots and the rate of each type, like "Crear zona"
function typeHintsOf(form) {
    return Object.fromEntries(
        VEHICLE_TYPES.map((type) => {
            const rate = form.vehicleTypes[type].hourlyRate;
            return [
                type,
                {
                    totalSlots: `Entre 1 y ${ZONE_LIMITS.maxSlots}.`,
                    hourlyRate:
                        rate === ''
                            ? 'Valor en pesos por cada hora de parqueo.'
                            : `Se cobrarán ${formatCurrency(rate)} por cada hora de parqueo.`,
                },
            ];
        }),
    );
}

// AC-04: one request, with its status in text and icon, and what it means
function RequestCard({ request, email, isZoneAdmin }) {
    const status = statusOf(request);
    const { Icon } = status;
    return (
        <li className="rounded-lg border border-neutral-200 bg-white p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                    <h3 className="break-words text-subtitle-sm font-display uppercase text-neutral-900">{request.name}</h3>
                    <p className="break-words text-body text-neutral-600">{request.address}</p>
                    {request.created_at && (
                        <p className="text-caption text-neutral-600">
                            Enviada el {formatDate(request.created_at, COLOMBIA_TIME_ZONE)}
                        </p>
                    )}
                    {/* HU-35: the photo it carries, only while it is Pending */}
                    {request.status === 'Pending' && request.hasPhoto && (
                        <RequestPhoto requestId={request.id} name={request.name} className="mt-3 aspect-[4/3] w-40" />
                    )}
                </div>
                <span className={`flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-label font-medium ${status.badge}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {status.label}
                </span>
            </div>

            {request.status === 'Pending' && (
                <p className="mt-3 text-body text-neutral-700">
                    Un administrador de PARKEA la está revisando. Te avisaremos por correo cuando tenga respuesta.
                </p>
            )}
            {request.status === 'Rejected' && (
                <div className="mt-3 rounded-md border border-danger/30 bg-danger-soft px-4 py-3">
                    <p className="text-label text-neutral-900">Motivo del rechazo</p>
                    <p className="mt-0.5 whitespace-pre-line break-words text-body text-neutral-700">{request.rejectionReason}</p>
                </div>
            )}
            {/* HU-32: the account may have stopped being a zone administrator
                since then, so the link shows only while it is one */}
            {request.status === 'Approved' && !isZoneAdmin && (
                <p className="mt-3 text-body text-neutral-700">Tu solicitud fue aprobada.</p>
            )}
            {request.status === 'Approved' && isZoneAdmin && (
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-body text-neutral-700">
                        Tu solicitud fue aprobada. Gestiona tu parqueadero desde el inicio de sesión de administradores.
                    </p>
                    <Link
                        to="/admin/login"
                        state={{ email }}
                        className="flex w-fit shrink-0 items-center gap-2 rounded-md border border-parkea-600 px-4 py-2 text-label text-parkea-700 transition-colors hover:bg-parkea-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600 focus-visible:ring-offset-2"
                    >
                        <SquareParking className="h-4 w-4" aria-hidden="true" />
                        Ir a Mi parqueadero
                    </Link>
                </div>
            )}
        </li>
    );
}

// HU-35: the API refused the photo or its small version (a body too large
// can only be the photo)
const isPhotoError = (data) =>
    data?.code === 'PAYLOAD_TOO_LARGE'
    || (data?.code === 'VALIDATION_ERROR' && Array.isArray(data.errors) && data.errors.some((e) => e.path === 'photo' || e.path === 'thumbnail'));

// AC-01 to AC-03: the form of a request. Each draft has its own key, so the
// form is mounted again for each one and starts from `initialForm`.
function RequestForm({ initialForm, fromRejected, canCancel, onCancel, onSent, onPending }) {
    const zoneForm = useZoneForm(initialForm, { extraFields: REQUEST_FIELDS });
    const titleRef = useRef(null);
    // A form opened from its button takes the focus, so the keyboard and the
    // screen reader start at its title
    useEffect(() => {
        if (canCancel) titleRef.current?.focus();
    }, [canCancel]);
    const { form, errors, setField, setServerError, showErrors, showApiError, fieldRef } = zoneForm;
    const [sending, setSending] = useState(false);
    const descriptionLength = lengthOf(form.description);
    // HU-35: the photo chosen (see utils/photoResize.js), and what the API
    // said about it
    const [photo, setPhoto] = useState(null);
    const [photoError, setPhotoError] = useState('');
    // While a photo is being made the request waits for it: "Enviar
    // solicitud" does nothing, so it is never sent without the photo
    const [photoPreparing, setPhotoPreparing] = useState(false);
    const photoPickerRef = useRef(null);
    // The field is disabled while the request is sent, so it takes the focus
    // after the render that enables it again
    const focusPhoto = useRef(false);
    useEffect(() => {
        if (sending || !focusPhoto.current) return;
        focusPhoto.current = false;
        photoPickerRef.current?.focus();
    }, [sending, photoError]);
    const choosePhoto = (chosen) => {
        setPhoto(chosen);
        setPhotoError('');
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        // #412: the button is aria-disabled while it waits, so a second Enter or click still arrives here
        if (sending || photoPreparing) return;
        setServerError('');

        const newErrors = validateRequestForm(form);
        if (Object.keys(newErrors).length > 0) {
            showErrors(newErrors);
            return;
        }

        setSending(true);
        setPhotoError('');
        try {
            await sendZoneRequest({ ...buildRequestPayload(form), ...(photo && { photo: photo.photo, thumbnail: photo.thumbnail }) });
            onSent();
        } catch (err) {
            setSending(false);
            const data = err.response?.data;
            if (data?.code === 'ZONE_REQUEST_PENDING') onPending();
            else if (photo && isPhotoError(data)) {
                // The API checks the photo after the other fields
                setPhotoError('No pudimos enviar esa foto. Elige otra en JPG, PNG o WebP, o envía la solicitud sin foto.');
                focusPhoto.current = true;
            } else showApiError(err, mapRequestApiError);
        }
    };

    return (
        <form onSubmit={handleSubmit} noValidate className="rounded-lg border border-neutral-200 bg-white" aria-labelledby="request-form-title">
            <h2
                id="request-form-title"
                ref={titleRef}
                tabIndex={-1}
                className="px-5 pt-5 text-subtitle font-display uppercase text-neutral-900 focus:outline-none sm:px-8 sm:pt-8"
            >
                Datos del parqueadero
            </h2>
            <p className="px-5 pt-1 text-body text-neutral-600 sm:px-8">
                Los campos marcados con <span className="text-danger" aria-hidden="true">*</span>
                <span className="sr-only">asterisco</span> son obligatorios.
            </p>
            <ZoneFormFields zoneForm={zoneForm} hints={hintsOf(fromRejected)} typeHints={typeHintsOf(form)} nameLabel="Nombre del parqueadero" />

            {/* AC-01 and AC-02: the NIT or RUT and the description */}
            <div className="grid grid-cols-1 gap-5 border-t border-neutral-200 p-5 sm:p-8 lg:grid-cols-2">
                <Field
                    id="nit"
                    label="NIT o RUT"
                    hint="Con su dígito de verificación, con o sin puntos y guion, por ejemplo 900.123.456-8."
                    error={errors.nit}
                    optional
                >
                    {(a11y) => (
                        <input
                            ref={fieldRef('nit')}
                            id="nit"
                            type="text"
                            maxLength={25}
                            value={form.nit}
                            onChange={(e) => setField('nit', e.target.value)}
                            placeholder="Ej. 900.123.456-8"
                            autoComplete="off"
                            className={inputClass(errors.nit)}
                            {...a11y}
                        />
                    )}
                </Field>
                <div className="lg:col-span-2">
                    <Field
                        id="description"
                        label="Descripción"
                        hint="Cuéntanos cómo es tu parqueadero: si es cubierto, si tiene vigilancia, cómo se entra."
                        error={errors.description}
                    >
                        {(a11y) => (
                            <textarea
                                ref={fieldRef('description')}
                                id="description"
                                required
                                rows={4}
                                value={form.description}
                                onChange={(e) => setField('description', e.target.value)}
                                className={`${inputClass(errors.description)} resize-y`}
                                {...a11y}
                                aria-describedby={[a11y['aria-describedby'], 'description-count'].filter(Boolean).join(' ')}
                            />
                        )}
                    </Field>
                    <p
                        id="description-count"
                        className={`mt-1 text-caption ${descriptionLength > DESCRIPTION_MAX ? 'text-danger' : 'text-neutral-600'}`}
                    >
                        {descriptionLength} de {DESCRIPTION_MAX} caracteres
                    </p>
                </div>
            </div>

            {/* HU-35 AC-01: an optional photo, which moves to the zone when
                the request is approved */}
            <div className="border-t border-neutral-200 p-5 sm:p-8">
                <RequestPhotoField value={photo} onChange={choosePhoto} onPreparing={setPhotoPreparing} error={photoError} pickerRef={photoPickerRef} disabled={sending} />
            </div>

            <div className={`flex flex-col-reverse gap-3 border-t border-neutral-200 px-5 py-4 sm:flex-row sm:items-center sm:px-8 ${canCancel ? 'sm:justify-between' : 'sm:justify-end'}`}>
                {canCancel && (
                    <button
                        type="button"
                        onClick={onCancel}
                        className="flex items-center justify-center gap-2 rounded-md border border-danger bg-white px-5 py-2.5 text-label text-danger transition-colors hover:bg-danger-soft"
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                        Cancelar
                    </button>
                )}
                <button
                    type="submit"
                    aria-disabled={sending || photoPreparing || undefined}
                    className="press flex items-center justify-center gap-2 rounded-md bg-parkea-600 px-5 py-2.5 text-label font-medium text-white transition-colors hover:bg-parkea-700 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:bg-parkea-600"
                >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    {sending ? 'Enviando…' : 'Enviar solicitud'}
                </button>
            </div>
        </form>
    );
}

// HU-33: "Registrar mi parqueadero" (/parking-request), in a user session.
// "Mi solicitud" shows the requests of the account, newest first (AC-04),
// and the form opens when none is Pending (AC-03).
export default function ParkingRequest() {
    const { user } = useAuth();
    const [requests, setRequests] = useState(null);
    // #385: why the requests could not be read (see loadFailure), or false
    const [loadError, setLoadError] = useState(false);
    const [accountPhone, setAccountPhone] = useState('');
    // The role now, from the profile: it may have changed since the sign-in
    const [isZoneAdmin, setIsZoneAdmin] = useState(false);
    // Each draft has its own id, so the form is mounted again for each one
    const draftId = useRef(0);
    // The form being filled: null while it is closed
    const [draft, setDraft] = useState(null);
    // What happened to the last request sent: { text, tone }
    const [notice, setNotice] = useState(null);
    const statusTitleRef = useRef(null);
    const focusStatus = useRef(false);
    const openButtonRef = useRef(null);
    const focusOpenButton = useRef(false);

    const newDraft = (form, fromRejected = false) => {
        draftId.current += 1;
        return { id: draftId.current, form, fromRejected };
    };

    // Only sets state when the answers arrive (react-hooks/set-state-in-effect)
    const load = useCallback(
        () =>
            Promise.allSettled([getMyZoneRequests(), getProfile()]).then(([mine, profile]) => {
                if (mine.status === 'rejected') {
                    setLoadError(loadFailure(mine.reason));
                    return;
                }
                // AC-02: without the profile (a rejected promise has no value)
                // the phone starts empty; the rest works
                const account = profile.value?.data?.user;
                const list = mine.value.data.requests ?? [];
                setLoadError(false);
                setAccountPhone(account?.phone ?? '');
                setIsZoneAdmin(account?.role === 'zone_admin');
                setRequests(list);
                // The first request opens the form directly; the next ones, from a button
                setDraft(list.length === 0 ? newDraft(newRequestForm({ accountPhone: account?.phone ?? '' })) : null);
            }),
        [],
    );

    useEffect(() => {
        load();
    }, [load]);

    // "Cancelar" gives the focus back to the button that opened the form
    useEffect(() => {
        if (draft || !focusOpenButton.current) return;
        focusOpenButton.current = false;
        openButtonRef.current?.focus();
    }, [draft]);

    // After sending, the focus goes to "Mi solicitud", where the new request is
    useEffect(() => {
        if (!focusStatus.current || !requests?.length) return;
        focusStatus.current = false;
        statusTitleRef.current?.focus();
    }, [requests]);

    const showNotice = (text, tone) => {
        setNotice({ text, tone });
        focusStatus.current = true;
        return load();
    };
    // The form closes at once: it was sent, even if the list cannot be read again
    const handleSent = () => {
        setDraft(null);
        setRequests(null);
        return showNotice('Tu solicitud fue enviada.', 'success');
    };
    // AC-03: another request was sent meanwhile (another tab): the list shows
    // it, and the form closes when it loads
    const handlePending = () => showNotice(`${translateError('ZONE_REQUEST_PENDING')}.`, 'warning');

    const retry = () => {
        setLoadError(false);
        load();
    };

    const latest = requests?.[0];
    const openForm = () => {
        setNotice(null);
        // AC-04: after a rejection the form starts with that request, to fix it
        const from = latest?.status === 'Rejected' ? latest : null;
        setDraft(newDraft(newRequestForm({ accountPhone, from }), Boolean(from)));
    };

    return (
        <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
            <title>Registrar mi parqueadero | PARKEA</title>
            <h1 className="text-title font-display uppercase text-neutral-900">Registrar mi parqueadero</h1>
            <p className="mt-1 text-body text-neutral-600">
                Envía los datos de tu parqueadero. Un administrador de PARKEA revisa cada solicitud antes de publicarlo.
            </p>

            {/* What happened to the last request sent. It is outside "Mi
                solicitud", so it also shows when the list cannot be read right
                after sending */}
            {notice && (
                <p
                    className={`motion-safe:animate-fade-in mt-4 rounded-md px-3 py-2 text-body ${notice.tone === 'success' ? 'bg-parkea-50 text-parkea-700' : 'bg-warning-soft text-neutral-900'}`}
                >
                    {notice.text}
                </p>
            )}

            {requests === null && !loadError && (
                <p role="status" className="mt-6 text-body text-neutral-600">
                    Cargando…
                </p>
            )}

            {/* #385: like the other screens that could not load their data */}
            {loadError && (
                <div role="alert" className="motion-safe:animate-fade-in mt-6 flex flex-col items-start gap-3 rounded-lg border border-danger-soft bg-danger-soft p-5">
                    <p className="flex items-center gap-2 text-body text-danger">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {loadErrorText('No pudimos cargar tus solicitudes.', loadError)}
                    </p>
                    <button
                        type="button"
                        onClick={retry}
                        className="flex items-center gap-1.5 rounded-md border border-danger px-3 py-1.5 text-label text-danger transition-colors hover:bg-white"
                    >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Reintentar
                    </button>
                </div>
            )}

            <p role="status" className="sr-only">
                {notice?.text}
            </p>

            {requests?.length > 0 && (
                <section aria-labelledby="my-request-title" className="mt-6">
                    <h2
                        id="my-request-title"
                        ref={statusTitleRef}
                        tabIndex={-1}
                        className="text-subtitle font-display uppercase text-neutral-900 focus:outline-none"
                    >
                        Mi solicitud
                    </h2>
                    <ul className="mt-3 space-y-3">
                        {requests.map((request) => (
                            <RequestCard key={request.id} request={request} email={user?.email} isZoneAdmin={isZoneAdmin} />
                        ))}
                    </ul>

                    {/* AC-03: one Pending request at a time */}
                    {hasPending(requests) ? (
                        <p className="mt-4 rounded-md border border-warning/30 bg-warning-soft px-4 py-3 text-body text-neutral-900">
                            Podrás enviar otra solicitud cuando esta tenga respuesta.
                        </p>
                    ) : (
                        !draft && (
                            <button
                                ref={openButtonRef}
                                type="button"
                                onClick={openForm}
                                className="press mt-4 flex items-center justify-center gap-2 rounded-md bg-parkea-600 px-5 py-2.5 text-label font-medium text-white transition-colors hover:bg-parkea-700"
                            >
                                <Plus className="h-4 w-4" aria-hidden="true" />
                                {latest?.status === 'Rejected' ? 'Enviar una nueva solicitud' : 'Registrar otro parqueadero'}
                            </button>
                        )
                    )}
                </section>
            )}

            {/* draft exists only after the requests loaded, and a Pending
                request closes the form: loading it sets draft to null */}
            {draft && (
                <div className="mt-6">
                    <RequestForm
                        key={draft.id}
                        initialForm={draft.form}
                        fromRejected={draft.fromRejected}
                        canCancel={requests.length > 0}
                        onCancel={() => {
                            focusOpenButton.current = true;
                            setDraft(null);
                        }}
                        onSent={handleSent}
                        onPending={handlePending}
                    />
                </div>
            )}
        </div>
    );
}
