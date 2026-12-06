import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Car, IdCard, Hash, Tag, Layers, Palette, Eye, ChevronDown, AlertCircle, RefreshCw } from 'lucide-react';
import {
    isNotEmpty,
    isValidPlate,
    REQUIRED_MESSAGE,
    normalizeFrameSerial,
    isValidFrameSerial,
    FRAME_SERIAL_MESSAGE,
} from '../utils/validators';
import { getVehicle, updateVehicle } from '../services/vehicleService';
import { isNoResponse, loadErrorText, translateError } from '../utils/errorMessages';
import { MAX_LENGTH } from '../utils/vehicleFieldLimits';
import { isValidVehicleText, normalizeVehicleText, VEHICLE_TEXT_RULE_MESSAGE } from '../utils/vehicleRules';
import { VEHICLE_TYPE_OPTIONS, vehicleTypeLabel } from '../utils/vehicleTypes';
import { NO_PLATE } from '../utils/vehicleIdentity';
import FieldRow from '../components/FieldRow';
import usePendingFocus from '../hooks/usePendingFocus';

// #390: the fields in the order they are shown (the plate is not edited), to
// send the focus to the first one that fails. #428: the frame serial of a
// bicycle goes after its plate.
const FIELD_ORDER = ['vehicleType', 'frameSerial', 'brand', 'model', 'visualDescription', 'color'];

// #428: a bicycle has no plate, and the plate can't be edited, so a vehicle
// can't become a bicycle or stop being one (until #429 locks the type). Its
// select only offers "Bicicleta", and the select of any other type doesn't
// offer it. A bicycle may have the serial of its frame, and its visual
// description is required.
const BICYCLE = 'bicycle';
const BICYCLE_OPTIONS = VEHICLE_TYPE_OPTIONS.filter(({ value }) => value === BICYCLE);
const OTHER_OPTIONS = VEHICLE_TYPE_OPTIONS.filter(({ value }) => value !== BICYCLE);

export default function EditVehicle() {
    const navigate = useNavigate();
    const { id } = useParams();
    const [plate, setPlate] = useState('');
    const [form, setForm] = useState({
        vehicleType: '',
        brand: '',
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
    // HU-31 AC-13: the type the vehicle has, which it keeps while it has a
    // reservation that has not ended
    const [savedType, setSavedType] = useState('');
    const isBicycle = savedType === BICYCLE;
    const fetchVehicle = useCallback(() => {
        getVehicle(id)
            .then(({ data }) => {
                const vehicle = data.vehicle;
                setPlate(vehicle.plate);
                setSavedType(vehicle.vehicleType);
                setForm({
                    vehicleType: vehicle.vehicleType,
                    brand: vehicle.brand ?? '',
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
    const handleTypeChange = (e) => {
        const vehicleType = e.target.value;
        setForm((prev) => ({ ...prev, vehicleType }));
        // AC-05: the plate itself can't change here, so if the new type no longer
        // matches it, warn immediately instead of waiting for the server round trip.
        setErrors((prev) => {
            const stillInvalid = plate && !isValidPlate(plate, vehicleType);
            if (stillInvalid) {
                return { ...prev, vehicleType: translateError('INVALID_PLATE_FORMAT') };
            }
            // eslint-disable-next-line no-unused-vars
            const { vehicleType: _discard, ...rest } = prev;
            return rest;
        });
    };
    const validate = () => {
        const newErrors = {};
        if (!isNotEmpty(form.vehicleType)) {
            newErrors.vehicleType = REQUIRED_MESSAGE;
        } else if (plate && !isValidPlate(plate, form.vehicleType)) {
            newErrors.vehicleType = translateError('INVALID_PLATE_FORMAT');
        }
        // #234: the same rules as the backend (utils/vehicleRules.js). Like the
        // backend, the spaces at the ends go first, also the invisible U+FEFF
        // that some pasted texts bring.
        for (const field of ['brand', 'model', 'color']) {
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
                vehicleType: form.vehicleType,
                brand: normalizeVehicleText(form.brand),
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
            if (code === 'INVALID_PLATE_FORMAT') {
                pendingFocusRef.current = 'vehicleType';
                setErrors((prev) => ({ ...prev, vehicleType: translateError(code) }));
            } else if (code === 'FRAME_SERIAL_ALREADY_REGISTERED') {
                // #428: on the serial, with the focus there
                pendingFocusRef.current = 'frameSerial';
                setErrors((prev) => ({ ...prev, frameSerial: translateError(code) }));
            } else if (code === 'VEHICLE_HAS_ACTIVE_RESERVATION') {
                // HU-31 AC-13: nothing was saved. The message is on the type,
                // with the way to save the other changes, and the focus goes there.
                pendingFocusRef.current = 'vehicleType';
                setErrors((prev) => ({
                    ...prev,
                    vehicleType: `Este vehículo tiene una reserva pendiente o activa, así que no puedes cambiar su tipo. Deja "${vehicleTypeLabel(savedType)}" para guardar los demás cambios.`,
                }));
            } else if (code === 'VALIDATION_ERROR') {
                pendingFocusRef.current = 'server';
                // #234: mark the brand, the model or the color that the server rejects
                const fieldErrors = {};
                for (const { path } of err.response.data.errors ?? []) {
                    if (VEHICLE_TEXT_RULE_MESSAGE[path]) fieldErrors[path] = VEHICLE_TEXT_RULE_MESSAGE[path];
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
                    className={`mt-6 flex flex-col items-start gap-3 rounded-lg border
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
                onSubmit={handleSubmit}
                noValidate
                className="mt-6 w-full rounded-lg border border-neutral-200 bg-white p-8"
            >
                {serverError && (
                    <p
                        ref={serverErrorRef}
                        tabIndex={-1}
                        role="alert"
                        className={`mb-6 rounded-md bg-danger-soft px-3 py-2 text-center
text-caption text-danger focus:outline-none`}
                    >
                        {serverError}
                    </p>
                )}
                <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2">
                    <FieldRow icon={Car}>
                        <label htmlFor="vehicleType" className="block text-label text-neutral-700">
                            Tipo de vehículo <span className="text-danger">*</span>
                        </label>
                        <div className="relative mt-1">
                            <select
                                id="vehicleType"
                                name="vehicleType"
                                value={form.vehicleType}
                                onChange={handleTypeChange}
                                aria-invalid={Boolean(errors.vehicleType)}
                                aria-describedby={errors.vehicleType ? 'vehicleType-error' : undefined}
                                className={`w-full appearance-none rounded-md border bg-white
px-3 py-2.5 text-body text-neutral-900 focus:outline-none
focus:ring-2 focus:ring-parkea-600 ${errors.vehicleType ? 'border-danger' : 'border-neutral-200'}`}
                            >
                                {(isBicycle ? BICYCLE_OPTIONS : OTHER_OPTIONS).map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown
                                className={`pointer-events-none absolute right-3 top-1/2 h-4 w-4
-translate-y-1/2 text-neutral-500`}
                                aria-hidden="true"
                            />
                        </div>
                        {errors.vehicleType ? (
                            <p id="vehicleType-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.vehicleType}
                            </p>
                        ) : (
                            <p className="mt-1 text-caption text-neutral-600">
                                Elige el tipo que corresponde a tu vehículo.
                            </p>
                        )}
                    </FieldRow>
                    <FieldRow icon={IdCard}>
                        <label htmlFor="plate" className="block text-label text-neutral-700">
                            Placa
                        </label>
                        {/* #428: a bicycle has no plate: "Sin placa" in normal text, not
                            in the font of the plates, and without the note to change it */}
                        <input
                            id="plate"
                            name="plate"
                            type="text"
                            value={isBicycle ? NO_PLATE : plate}
                            disabled
                            aria-describedby={isBicycle ? undefined : 'plate-note'}
                            className={`mt-1 w-full cursor-not-allowed rounded-md border
border-neutral-200 bg-neutral-100 px-3 py-2.5 ${isBicycle ? '' : 'font-mono'}
text-body text-neutral-600`}
                        />
                        {!isBicycle && (
                            <p id="plate-note" className="mt-1 text-caption text-neutral-600">
                                La placa no se puede editar. Para cambiarla, elimina este vehículo y regístralo de
                                nuevo.
                            </p>
                        )}
                    </FieldRow>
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
                    <FieldRow icon={Tag}>
                        <label htmlFor="brand" className="block text-label text-neutral-700">
                            Marca <span className="text-danger">*</span>
                        </label>
                        <input
                            id="brand"
                            name="brand"
                            type="text"
                            value={form.brand}
                            onChange={handleChange}
                            placeholder="Ejemplo: Mazda"
                            aria-invalid={Boolean(errors.brand)}
                            aria-describedby={errors.brand ? 'brand-error' : undefined}
                            className={`mt-1 w-full rounded-md border px-3 py-2.5 text-body
text-neutral-900 placeholder:text-neutral-500 focus:outline-none
focus:ring-2 focus:ring-parkea-600 ${errors.brand ? 'border-danger' : 'border-neutral-200'}`}
                        />
                        {errors.brand && (
                            <p id="brand-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.brand}
                            </p>
                        )}
                    </FieldRow>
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
                            placeholder="Ejemplo: CX-30 2.0"
                            aria-invalid={Boolean(errors.model)}
                            aria-describedby={errors.model ? 'model-error' : undefined}
                            className={`mt-1 w-full rounded-md border px-3 py-2.5 text-body
text-neutral-900 placeholder:text-neutral-500 focus:outline-none
focus:ring-2 focus:ring-parkea-600 ${errors.model ? 'border-danger' : 'border-neutral-200'}`}
                        />
                        {errors.model && (
                            <p id="model-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.model}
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
                        className={`flex items-center justify-center gap-2 rounded-md bg-parkea-600 px-5 py-2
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
