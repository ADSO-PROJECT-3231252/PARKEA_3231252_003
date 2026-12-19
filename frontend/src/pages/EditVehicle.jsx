import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Car, IdCard, Hash, Tag, Layers, Palette, Eye, AlertCircle, RefreshCw } from 'lucide-react';
import {
    isNotEmpty,
    REQUIRED_MESSAGE,
    normalizeFrameSerial,
    isValidFrameSerial,
    FRAME_SERIAL_MESSAGE,
} from '../utils/validators';
import { getVehicle, updateVehicle } from '../services/vehicleService';
import { isNoResponse, loadErrorText, translateError } from '../utils/errorMessages';
import { MAX_LENGTH } from '../utils/vehicleFieldLimits';
import { isValidVehicleText, normalizeVehicleText, VEHICLE_TEXT_RULE_MESSAGE, MODEL_HINT } from '../utils/vehicleRules';
import { vehicleTypeLabel } from '../utils/vehicleTypes';
import { NO_PLATE } from '../utils/vehicleIdentity';
import FieldRow from '../components/FieldRow';
import usePendingFocus from '../hooks/usePendingFocus';

// #390: the fields in the order they are shown, to send the focus to the
// first one that fails. #429: the type, the plate and the brand are not
// edited. #428: the frame serial of a bicycle goes after its plate.
const FIELD_ORDER = ['frameSerial', 'model', 'visualDescription', 'color'];

// #429: the type and the brand never change, like the plate: the plate (or,
// for a bicycle, its frame serial and its description) says it is the same
// vehicle. A wrong type or brand is fixed by deleting the vehicle and
// registering it again.
// The note goes once, under the brand, since it names the type too.
const LOCKED_NOTE = 'Si te equivocaste en el tipo o la marca, elimina el vehículo y regístralo de nuevo.';

// The texts this screen edits, with the rules of #234
const TEXT_FIELDS = ['model', 'color'];

// #428: a bicycle may have the serial of its frame, and its visual
// description is required
const BICYCLE = 'bicycle';

// #429: a value of the vehicle that is not edited (the type, the plate and
// the brand), as a term and its value, in a box like the one of a field. Its
// note says how to change it. The text goes on to the next line instead of
// being cut, and the box is not reached with Tab, since there is nothing to do
// in it.
function LockedValue({ icon, id, label, mono = false, note, children }) {
    return (
        <FieldRow icon={icon}>
            <dl>
                <dt className="block text-label text-neutral-700">{label}</dt>
                <dd
                    id={id}
                    className={`mt-1 w-full rounded-md border border-neutral-200 bg-neutral-100 px-3 py-2.5
text-body text-neutral-600 wrap-anywhere ${mono ? 'font-mono' : ''}`}
                >
                    {children}
                </dd>
            </dl>
            {note && (
                <p id={`${id}-note`} className="mt-1 text-caption text-neutral-600">
                    {note}
                </p>
            )}
        </FieldRow>
    );
}

export default function EditVehicle() {
    const navigate = useNavigate();
    const { id } = useParams();
    const [plate, setPlate] = useState('');
    // #429: the brand, which is shown and not edited
    const [brand, setBrand] = useState('');
    const [form, setForm] = useState({
        model: '',
        color: '',
        visualDescription: '',
        frameSerial: '',
    });
    const [errors, setErrors] = useState({});
    const [serverError, setServerError] = useState('');
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState(null); // null | 'not_found' | 'noResponse' | 'generic'
    const [saving, setSaving] = useState(false);
    // #390: after a failed save, the focus goes to the message or to the field
    const serverErrorRef = useRef(null);
    const pendingFocusRef = usePendingFocus(serverErrorRef);
    // #429: the type the vehicle has, which is shown and not edited
    const [savedType, setSavedType] = useState('');
    const isBicycle = savedType === BICYCLE;
    const fetchVehicle = useCallback(() => {
        getVehicle(id)
            .then(({ data }) => {
                const vehicle = data.vehicle;
                setPlate(vehicle.plate);
                setSavedType(vehicle.vehicleType);
                setBrand(vehicle.brand ?? '');
                setForm({
                    model: vehicle.model ?? '',
                    color: vehicle.color ?? '',
                    visualDescription: vehicle.visualDescription ?? '',
                    frameSerial: vehicle.frameSerial ?? '',
                });
                setFetchError(null);
            })
            .catch((err) => {
                const code = err.response?.data?.code;
                if (code === 'VEHICLE_NOT_FOUND') setFetchError('not_found');
                else setFetchError(isNoResponse(err) ? 'noResponse' : 'generic');
            })
            .finally(() => setLoading(false));
    }, [id]);
    useEffect(() => {
        fetchVehicle();
    }, [fetchVehicle]);
    const handleRetry = () => {
        setLoading(true);
        setFetchError(null);
        fetchVehicle();
    };
    const handleChange = (e) => {
        const { name, value } = e.target;
        // #428: the serial without spaces and in capitals as it is typed,
        // keeping its hyphens, like when it is registered
        setForm((prev) => ({ ...prev, [name]: name === 'frameSerial' ? normalizeFrameSerial(value) : value }));
    };
    const validate = () => {
        const newErrors = {};
        // #234: the same rules as the backend (utils/vehicleRules.js). Like the
        // backend, the spaces at the ends go first, also the invisible U+FEFF
        // that some pasted texts bring.
        for (const field of TEXT_FIELDS) {
            const value = form[field].trim();
            if (!isNotEmpty(value)) {
                newErrors[field] = REQUIRED_MESSAGE;
            } else if (!isValidVehicleText(value)) {
                newErrors[field] = VEHICLE_TEXT_RULE_MESSAGE[field];
            } else if ([...normalizeVehicleText(value)].length > MAX_LENGTH[field]) {
                // Normalizing can make a text longer: "ﬃ" is written as "ffi"
                newErrors[field] = `Usa máximo ${MAX_LENGTH[field]} caracteres.`;
            }
        }
        // #388: the textarea has no maxLength (it counts UTF-16 units and cut
        // emojis and accents written apart). The column is VARCHAR(255) and
        // MySQL counts code points, so the description is counted like that,
        // after NFC (an accent written apart joins its letter) and the trim
        // #428: optional, but checked when typed
        if (isBicycle && isNotEmpty(form.frameSerial) && !isValidFrameSerial(form.frameSerial)) {
            newErrors.frameSerial = FRAME_SERIAL_MESSAGE;
        }
        const description = form.visualDescription.normalize('NFC').trim();
        if (isBicycle && !description) {
            newErrors.visualDescription = REQUIRED_MESSAGE;
        } else if ([...description].length > MAX_LENGTH.visualDescription) {
            newErrors.visualDescription = `Usa máximo ${MAX_LENGTH.visualDescription} caracteres.`;
        }
        setErrors(newErrors);
        return newErrors;
    };
    const handleSubmit = async (e) => {
        e.preventDefault();
        // #412: the button is aria-disabled while it waits, so a second Enter or click still arrives here
        if (saving) return;
        setServerError('');
        const newErrors = validate();
        if (Object.keys(newErrors).length > 0) {
            pendingFocusRef.current = FIELD_ORDER.find((id) => newErrors[id]) ?? null;
            return;
        }
        setSaving(true);
        try {
            const payload = {
                // #429: the type and the brand go as they are saved: the API
                // keeps them, and answers VEHICLE_FIELD_LOCKED to other ones
                vehicleType: savedType,
                brand,
                model: normalizeVehicleText(form.model),
                color: normalizeVehicleText(form.color),
                // Unlike Register, this is ALWAYS sent, even when empty: Sequelize
                // ignores "undefined" fields on an update() and leaves the old value
                // untouched, so omitting it when the user clears it would mean the
                // old description could never be deleted.
                visualDescription: form.visualDescription.normalize('NFC').trim(),
            };
            // #428: the serial of a bicycle is always sent, like the
            // description: an empty one removes the one saved
            if (isBicycle) payload.frameSerial = form.frameSerial;
            await updateVehicle(id, payload);
            // AC-08: success message + return to list with updated data.
            navigate('/vehicles', { state: { vehicleUpdated: true } });
        } catch (err) {
            const code = err.response?.data?.code;
            if (code === 'FRAME_SERIAL_ALREADY_REGISTERED') {
                // #428: on the serial, with the focus there
                pendingFocusRef.current = 'frameSerial';
                setErrors((prev) => ({ ...prev, frameSerial: translateError(code) }));
            } else if (code === 'VALIDATION_ERROR') {
                pendingFocusRef.current = 'server';
                // #234: mark the model or the color that the server rejects
                const fieldErrors = {};
                for (const { path } of err.response.data.errors ?? []) {
                    if (TEXT_FIELDS.includes(path)) fieldErrors[path] = VEHICLE_TEXT_RULE_MESSAGE[path];
                    // #428: the serial has the same rules on both sides
                    if (path === 'frameSerial') fieldErrors.frameSerial = FRAME_SERIAL_MESSAGE;
                }
                const markedAny = Object.keys(fieldErrors).length > 0;
                setErrors((prev) => ({ ...prev, ...fieldErrors }));
                // "Revisa los campos marcados" only makes sense if a field was marked.
                setServerError(translateError(markedAny ? code : 'INTERNAL_ERROR'));
            } else {
                pendingFocusRef.current = 'server';
                setServerError(translateError(code));
            }
        } finally {
            setSaving(false);
        }
    };
    // AC-06: explicit route back to the list, not navigate(-1).
    const handleCancel = () => navigate('/vehicles');
    if (loading) {
        return (
            <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
                <title>Editar vehículo | PARKEA</title>
                <p role="status" aria-live="polite" className="text-body text-neutral-600">
                    Cargando datos del vehículo…
                </p>
            </div>
        );
    }
    if (fetchError) {
        return (
            <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
                <title>Editar vehículo | PARKEA</title>
                <h1 className="text-title font-display uppercase text-neutral-900">Editar vehículo</h1>
                <div
                    role="alert"
                    className={`motion-safe:animate-fade-in mt-6 flex flex-col items-start gap-3 rounded-lg border
border-danger-soft bg-danger-soft p-5`}
                >
                    <p className="flex items-center gap-2 text-body text-danger">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {fetchError === 'not_found'
                            ? 'No encontramos este vehículo.'
                            : loadErrorText('No pudimos cargar los datos del vehículo.', fetchError)}
                    </p>
                    {fetchError === 'not_found' ? (
                        <button
                            type="button"
                            onClick={() => navigate('/vehicles')}
                            className={`flex items-center gap-1.5 rounded-md border
border-danger px-3 py-1.5 text-label text-danger
transition-colors hover:bg-white`}
                        >
                            Volver a mis vehículos
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={handleRetry}
                            className={`flex items-center gap-1.5 rounded-md border
border-danger px-3 py-1.5 text-label text-danger
transition-colors hover:bg-white`}
                        >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            Reintentar
                        </button>
                    )}
                </div>
            </div>
        );
    }
    return (
        <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
            <title>Editar vehículo | PARKEA</title>
            <h1 className="text-title font-display uppercase text-neutral-900">Editar vehículo</h1>
            <p className="mt-1 text-body text-neutral-600">
                Actualiza la información de tu vehículo registrado.
            </p>
            <form
                data-vehicle-form
                onSubmit={handleSubmit}
                noValidate
                className="mt-6 w-full rounded-lg border border-neutral-200 bg-white p-8"
            >
                {serverError && (
                    <p
                        ref={serverErrorRef}
                        tabIndex={-1}
                        role="alert"
                        className={`motion-safe:animate-fade-in mb-6 rounded-md bg-danger-soft px-3 py-2 text-center
text-caption text-danger focus:outline-none`}
                    >
                        {serverError}
                    </p>
                )}
                <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2">
                    {/* #429: the type, the plate and the brand are not edited, so
                        they are shown as data and not as fields: a disabled field
                        cut "Vehículo pesado" or "Ensamblada (sin marca)" at 320 px,
                        and these go on to the next line */}
                    <LockedValue icon={Car} id="vehicleType" label="Tipo de vehículo">
                        {vehicleTypeLabel(savedType)}
                    </LockedValue>
                    {/* #428: a bicycle has no plate: "Sin placa" in normal text, not
                        in the font of the plates, and without the note to change it */}
                    <LockedValue
                        icon={IdCard}
                        id="plate"
                        label="Placa"
                        mono={!isBicycle}
                        note={isBicycle ? null : 'La placa no se puede editar. Para cambiarla, elimina este vehículo y regístralo de nuevo.'}
                    >
                        {isBicycle ? NO_PLATE : plate}
                    </LockedValue>
                    {isBicycle && (
                        <FieldRow icon={Hash}>
                            <label htmlFor="frameSerial" className="block text-label text-neutral-700">
                                Número de serie del marco <span className="text-neutral-600">(opcional)</span>
                            </label>
                            <input
                                id="frameSerial"
                                name="frameSerial"
                                type="text"
                                value={form.frameSerial}
                                onChange={handleChange}
                                placeholder="Ejemplo: WTU123-X"
                                aria-invalid={Boolean(errors.frameSerial)}
                                aria-describedby={errors.frameSerial ? 'frameSerial-error frameSerial-hint' : 'frameSerial-hint'}
                                className={`mt-1 w-full rounded-md border px-3 py-2.5 font-mono text-body
text-neutral-900 placeholder:font-sans placeholder:text-neutral-500 focus:outline-none
focus:ring-2 focus:ring-parkea-600 ${errors.frameSerial ? 'border-danger' : 'border-neutral-200'}`}
                            />
                            {errors.frameSerial && (
                                <p id="frameSerial-error" role="alert" className="mt-1 text-caption text-danger">
                                    {errors.frameSerial}
                                </p>
                            )}
                            <p id="frameSerial-hint" className="mt-1 text-caption text-neutral-600">
                                Suele estar grabado debajo del marco, donde van los pedales.
                            </p>
                        </FieldRow>
                    )}
                    <LockedValue icon={Tag} id="brand" label="Marca" note={LOCKED_NOTE}>
                        {/* #465: the panel does not split the brand with a hyphen */}
                        <span data-whole-words>{brand}</span>
                    </LockedValue>
                    <FieldRow icon={Layers}>
                        <label htmlFor="model" className="block text-label text-neutral-700">
                            Modelo <span className="text-danger">*</span>
                        </label>
                        <input
                            id="model"
                            name="model"
                            type="text"
                            value={form.model}
                            onChange={handleChange}
                            aria-invalid={Boolean(errors.model)}
                            aria-describedby={errors.model ? 'model-error' : 'model-hint'}
                            className={`mt-1 w-full rounded-md border px-3 py-2.5 text-body
text-neutral-900 placeholder:text-neutral-500 focus:outline-none
focus:ring-2 focus:ring-parkea-600 ${errors.model ? 'border-danger' : 'border-neutral-200'}`}
                        />
                        {errors.model ? (
                            <p id="model-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.model}
                            </p>
                        ) : (
                            <p id="model-hint" className="mt-1 text-caption text-neutral-600">
                                {MODEL_HINT}
                            </p>
                        )}
                    </FieldRow>
                    <FieldRow icon={Eye}>
                        <label htmlFor="visualDescription" className="block text-label text-neutral-700">
                            Descripción visual{' '}
                            {isBicycle ? <span className="text-danger">*</span> : <span className="text-neutral-600">(opcional)</span>}
                        </label>
                        <textarea
                            id="visualDescription"
                            name="visualDescription"
                            rows={3}
                            value={form.visualDescription}
                            onChange={handleChange}
                            placeholder={
                                'Ejemplo: Rayón en la puerta delantera derecha, ' +
                                'calcomanía en el vidrio trasero.'
                            }
                            aria-invalid={Boolean(errors.visualDescription)}
                            aria-describedby={errors.visualDescription ? 'visualDescription-error' : undefined}
                            className={`mt-1 w-full resize-none rounded-md border
px-3 py-2.5 text-body text-neutral-900
placeholder:text-neutral-500 focus:outline-none focus:ring-2
focus:ring-parkea-600 ${errors.visualDescription ? 'border-danger' : 'border-neutral-200'}`}
                        />
                        {errors.visualDescription && (
                            <p id="visualDescription-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.visualDescription}
                            </p>
                        )}
                        <p className="mt-1 text-caption text-neutral-600">
                            Información adicional para identificar tu vehículo fácilmente.
                        </p>
                    </FieldRow>
                    <FieldRow icon={Palette}>
                        <label htmlFor="color" className="block text-label text-neutral-700">
                            Color <span className="text-danger">*</span>
                        </label>
                        <input
                            id="color"
                            name="color"
                            type="text"
                            value={form.color}
                            onChange={handleChange}
                            placeholder="Ejemplo: Gris Platino"
                            aria-invalid={Boolean(errors.color)}
                            aria-describedby={errors.color ? 'color-error' : undefined}
                            className={`mt-1 w-full rounded-md border px-3 py-2.5 text-body
text-neutral-900 placeholder:text-neutral-500 focus:outline-none
focus:ring-2 focus:ring-parkea-600 ${errors.color ? 'border-danger' : 'border-neutral-200'}`}
                        />
                        {errors.color ? (
                            <p id="color-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.color}
                            </p>
                        ) : (
                            <p className="mt-1 text-caption text-neutral-600">
                                Los campos rellenados con <span className="text-danger">*</span> son
                                obligatorios
                            </p>
                        )}
                    </FieldRow>
                </div>
                <div
                    className={`mt-8 flex flex-col-reverse gap-3 border-t border-neutral-200
pt-6 sm:flex-row sm:items-center sm:justify-between`}
                >
                    <button
                        type="button"
                        onClick={handleCancel}
                        className={`rounded-md border border-neutral-200 px-5 py-2 text-label
text-neutral-900 transition-colors hover:border-parkea-600
hover:text-parkea-600`}
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        aria-disabled={saving || undefined}
                        className={`press flex items-center justify-center gap-2 rounded-md bg-parkea-600 px-5 py-2
text-label text-white transition-colors hover:bg-parkea-700
aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:bg-parkea-600`}
                    >
                        <Car className="h-4 w-4" aria-hidden="true" />
                        {saving ? 'Guardando…' : 'Guardar cambios'}
                    </button>
                </div>
            </form>
        </div>
    );
}
