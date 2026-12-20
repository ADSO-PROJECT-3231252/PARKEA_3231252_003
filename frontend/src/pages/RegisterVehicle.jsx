import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Car, IdCard, Hash, Tag, Layers, Palette, Eye, ChevronDown } from 'lucide-react';
import {
    isNotEmpty,
    isValidPlate,
    normalizePlate,
    REQUIRED_MESSAGE,
    normalizeFrameSerial,
    isValidFrameSerial,
    FRAME_SERIAL_MESSAGE,
} from '../utils/validators';
import { createVehicle } from '../services/vehicleService';
import { translateError } from '../utils/errorMessages';
import { MAX_LENGTH } from '../utils/vehicleFieldLimits';
import { isValidVehicleText, normalizeVehicleText, VEHICLE_TEXT_RULE_MESSAGE, MODEL_HINT } from '../utils/vehicleRules';
import { VEHICLE_TYPE_OPTIONS } from '../utils/vehicleTypes';
import FieldRow from '../components/FieldRow';
import BrandCombobox from '../components/BrandCombobox';
import usePendingFocus from '../hooks/usePendingFocus';
import { useVehicleBrands } from '../hooks/useVehicleBrands';
import { BRAND_LIST_FAILED, BRAND_LIST_LOADING, BRAND_NOT_IN_LIST, checkBrand } from '../utils/brandMessages';

const PLATE_PLACEHOLDER = {
    car: 'Ejemplo: GHT421',
    truck: 'Ejemplo: GHT421',
    // #427: the old motorcycle plates have no final letter
    motorcycle: 'Ejemplo: GHT42D o GHT42',
    tricycle: 'Ejemplo: 123ABC',
};

// #427: the format of each type under the field, where it is read whole even
// on a phone (the example inside the field is cut at 320 px). Spaces, hyphens
// and periods are removed as the plate is typed, so they need no warning.
const PLATE_HINT = {
    car: 'Tres letras y tres números.',
    truck: 'Tres letras y tres números.',
    motorcycle: 'Tres letras, dos números y una letra. Las placas antiguas no tienen la letra final.',
    tricycle: 'Tres números y tres letras.',
};

// #428: a bicycle has no plate. In place of the plate it may have the serial
// of its frame, and its visual description is required, since without a
// plate that is how the attendant recognises it.
const BICYCLE = 'bicycle';

// #390: the fields in the order they are shown, to send the focus to the
// first one that fails
// (#428: the frame serial of a bicycle goes where the plate goes)
const FIELD_ORDER = ['vehicleType', 'plate', 'frameSerial', 'brand', 'model', 'visualDescription', 'color'];

// The texts with the rules of #234. #429: the brand is chosen from a list.
const TEXT_FIELDS = ['model', 'color'];

// #217: Reserve a spot sends the user here when they have no vehicles (or,
// HU-31 AC-11, none of a type the zone accepts), and passes where to come
// back. Only "/reserve/" plus a zone id is accepted, so the state can't
// send the user to any other page (not even with "../").
function getReturnTo(state) {
    const returnTo = state?.returnTo;
    return typeof returnTo === 'string' && /^\/reserve\/[0-9a-f-]{36}$/i.test(returnTo) ? returnTo : null;
}

export default function RegisterVehicle() {
    const navigate = useNavigate();
    const location = useLocation();
    const returnTo = getReturnTo(location.state);

    const [form, setForm] = useState({
        vehicleType: '',
        plate: '',
        frameSerial: '',
        brand: '',
        model: '',
        color: '',
        visualDescription: '',
    });
    const [errors, setErrors] = useState({});
    const isBicycle = form.vehicleType === BICYCLE;
    const [serverError, setServerError] = useState('');
    const [loading, setLoading] = useState(false);
    // #429: the brands of the chosen type, for the combobox of the brand
    const brandList = useVehicleBrands(form.vehicleType);
    // An error about the list follows the list after the form is sent: it
    // says to wait while the list comes, to use Reintentar when it failed, and
    // it goes away once the list arrived
    let brandError = errors.brand;
    if (brandError === BRAND_LIST_FAILED || brandError === BRAND_LIST_LOADING) {
        if (brandList.state === 'done') brandError = undefined;
        else brandError = brandList.state === 'error' ? BRAND_LIST_FAILED : BRAND_LIST_LOADING;
    }

    // #390: after a failed save, the focus goes to the message or to the field
    const serverErrorRef = useRef(null);
    const pendingFocusRef = usePendingFocus(serverErrorRef);

    const handleChange = (e) => {
        const { name, value } = e.target;
        if (name === 'plate') {
            // AC-03, #427: without spaces, hyphens or periods and in capital
            // letters, as the user types, so what they see is what is
            // validated and sent
            setForm((prev) => ({ ...prev, plate: normalizePlate(value) }));
        } else if (name === 'frameSerial') {
            // #428: like the plate, without spaces and in capitals as it is
            // typed, keeping its hyphens
            setForm((prev) => ({ ...prev, frameSerial: normalizeFrameSerial(value) }));
        } else {
            setForm((prev) => ({ ...prev, [name]: value }));
        }
    };

    // #429: the text of the brand. Choosing a brand of the list fixes the
    // error of the field, so it goes away.
    const handleBrandChange = (brand, { chosen }) => {
        setForm((prev) => ({ ...prev, brand }));
        if (chosen) {
            setErrors((prev) => {
                const next = { ...prev };
                delete next.brand;
                return next;
            });
        }
    };

    const handleTypeChange = (e) => {
        const vehicleType = e.target.value;
        const toBicycle = vehicleType === BICYCLE;
        // #429: each type has its own list of brands, so another type empties
        // the brand, with its error
        const otherType = vehicleType !== form.vehicleType;
        // #428: a bicycle has no plate, and only a bicycle has a frame serial,
        // so changing to a bicycle clears the plate, and changing away from it
        // clears the serial, with their errors
        setForm((prev) => ({
            ...prev,
            vehicleType,
            plate: toBicycle ? '' : prev.plate,
            frameSerial: toBicycle ? prev.frameSerial : '',
            brand: otherType ? '' : prev.brand,
        }));

        setErrors((prev) => {
            const next = { ...prev };
            if (toBicycle) delete next.plate;
            else delete next.frameSerial;
            if (otherType) delete next.brand;
            // A plate format error from a previously selected type shouldn't
            // linger if the new type actually accepts what's already typed.
            if (!toBicycle && next.plate && form.plate && isValidPlate(form.plate, vehicleType)) delete next.plate;
            // The description is required only for a bicycle
            if (!toBicycle && next.visualDescription === REQUIRED_MESSAGE) delete next.visualDescription;
            return next;
        });
    };

    const validate = () => {
        const newErrors = {};

        if (!isNotEmpty(form.vehicleType)) newErrors.vehicleType = REQUIRED_MESSAGE;

        if (isBicycle) {
            // #428: no plate; the serial is optional, but checked when typed
            if (isNotEmpty(form.frameSerial) && !isValidFrameSerial(form.frameSerial)) {
                newErrors.frameSerial = FRAME_SERIAL_MESSAGE;
            }
        } else if (!isNotEmpty(form.plate)) {
            newErrors.plate = REQUIRED_MESSAGE;
        } else if (form.vehicleType && !isValidPlate(form.plate, form.vehicleType)) {
            newErrors.plate = translateError('INVALID_PLATE_FORMAT');
        }

        // #429: a brand of the list of the type
        const brand = checkBrand(brandList, form.brand, form.vehicleType);
        if (brand.error) newErrors.brand = brand.error;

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
        if (loading) return;
        setServerError('');
        const newErrors = validate();
        if (Object.keys(newErrors).length > 0) {
            pendingFocusRef.current = FIELD_ORDER.find((id) => newErrors[id]) ?? null;
            return;
        }

        setLoading(true);
        try {
            const payload = {
                vehicleType: form.vehicleType,
                // #429: the name as the list writes it ("mazda" is "Mazda")
                brand: checkBrand(brandList, form.brand, form.vehicleType).name,
                model: normalizeVehicleText(form.model),
                color: normalizeVehicleText(form.color),
            };
            // #428: a bicycle sends no plate, and its serial only when it has one
            if (!isBicycle) payload.plate = form.plate;
            if (isBicycle && isNotEmpty(form.frameSerial)) payload.frameSerial = form.frameSerial;
            // AC-02: optional field, omit entirely rather than send an empty string.
            if (isNotEmpty(form.visualDescription)) {
                payload.visualDescription = form.visualDescription.normalize('NFC').trim();
            }

            const res = await createVehicle(payload);
            // AC-07: success message + redirect, via the same flash-state pattern
            // Login.jsx uses for "Registro completado". Coming from a reservation,
            // it goes back to it, where the new vehicle is already selected
            // (HU-31 AC-11: by its id, since it may not be the first one).
            const vehicleId = res?.data?.vehicle?.id;
            navigate(returnTo ?? '/vehicles', { state: { vehicleAdded: true, ...(returnTo && vehicleId ? { vehicleId } : {}) } });
        } catch (err) {
            const code = err.response?.data?.code;
            // AC-04: plate-already-registered must show inline on the plate field,
            // not as a generic banner.
            if (code === 'INVALID_PLATE_FORMAT' || code === 'PLATE_ALREADY_REGISTERED') {
                pendingFocusRef.current = 'plate';
                setErrors((prev) => ({ ...prev, plate: translateError(code) }));
            } else if (code === 'FRAME_SERIAL_ALREADY_REGISTERED') {
                // #428: on the serial, like a repeated plate
                pendingFocusRef.current = 'frameSerial';
                setErrors((prev) => ({ ...prev, frameSerial: translateError(code) }));
            } else if (code === 'VALIDATION_ERROR') {
                pendingFocusRef.current = 'server';
                // #234: mark the brand, the model or the color that the server rejects
                const fieldErrors = {};
                for (const { path } of err.response.data.errors ?? []) {
                    if (TEXT_FIELDS.includes(path)) fieldErrors[path] = VEHICLE_TEXT_RULE_MESSAGE[path];
                    // #429: a brand that is not in the list of the type (it
                    // changed after the list was loaded)
                    if (path === 'brand') fieldErrors.brand = BRAND_NOT_IN_LIST;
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
            setLoading(false);
        }
    };

    // AC-06: explicit route, not navigate(-1)
    const handleCancel = () => navigate(returnTo ?? '/vehicles');

    return (
        <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
            <title>Agregar vehículo | PARKEA</title>
            <h1 className="text-title font-display uppercase text-neutral-900">Agregar vehículo</h1>
            <p className="mt-1 text-body text-neutral-600">
                Registra un nuevo vehículo para usarlo en tus reservas.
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
                        className="motion-safe:animate-fade-in mb-6 rounded-md bg-danger-soft px-3 py-2 text-center text-caption text-danger focus:outline-none"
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
                                className={`w-full appearance-none rounded-md border bg-white px-3 py-2.5 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.vehicleType ? 'border-danger' : 'border-neutral-200'
                                    }`}
                            >
                                <option value="" disabled>
                                    Selecciona el tipo de vehículo
                                </option>
                                {VEHICLE_TYPE_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown
                                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500"
                                aria-hidden="true"
                            />
                        </div>
                        {errors.vehicleType ? (
                            <p id="vehicleType-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.vehicleType}
                            </p>
                        ) : (
                            <p className="mt-1 text-caption text-neutral-600">
                                Elige el tipo de vehículo que deseas registrar.
                            </p>
                        )}
                    </FieldRow>

                    {/* #428: a bicycle has no plate, so the field is not shown (not
                        only disabled); the serial of its frame goes in its place */}
                    {isBicycle ? (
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
                                className={`mt-1 w-full rounded-md border px-3 py-2.5 font-mono text-body text-neutral-900 placeholder:font-sans placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.frameSerial ? 'border-danger' : 'border-neutral-200'
                                    }`}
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
                    ) : (
                        <FieldRow icon={IdCard}>
                            <label htmlFor="plate" className="block text-label text-neutral-700">
                                Placa <span className="text-danger">*</span>
                            </label>
                            <input
                                id="plate"
                                name="plate"
                                type="text"
                                value={form.plate}
                                onChange={handleChange}
                                placeholder={PLATE_PLACEHOLDER[form.vehicleType] || 'Ejemplo: GHT421'}
                                aria-invalid={Boolean(errors.plate)}
                                aria-describedby={errors.plate ? 'plate-error' : 'plate-hint'}
                                className={`mt-1 w-full rounded-md border px-3 py-2.5 font-mono text-body text-neutral-900 placeholder:font-sans placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.plate ? 'border-danger' : 'border-neutral-200'
                                    }`}
                            />
                            {errors.plate ? (
                                <p id="plate-error" role="alert" className="mt-1 text-caption text-danger">
                                    {errors.plate}
                                </p>
                            ) : (
                                <p id="plate-hint" className="mt-1 text-caption text-neutral-600">
                                    {PLATE_HINT[form.vehicleType] || 'Escríbela como aparece en tu vehículo.'}
                                </p>
                            )}
                        </FieldRow>
                    )}

                    <FieldRow icon={Tag}>
                        <BrandCombobox
                            value={form.brand}
                            onChange={handleBrandChange}
                            vehicleType={form.vehicleType}
                            list={brandList}
                            error={brandError}
                        />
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
                            aria-invalid={Boolean(errors.model)}
                            aria-describedby={errors.model ? 'model-error' : 'model-hint'}
                            className={`mt-1 w-full rounded-md border px-3 py-2.5 text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.model ? 'border-danger' : 'border-neutral-200'
                                }`}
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
                            placeholder="Ejemplo: Rayón en la puerta delantera derecha, calcomanía en el vidrio trasero."
                            aria-invalid={Boolean(errors.visualDescription)}
                            aria-describedby={errors.visualDescription ? 'visualDescription-error' : undefined}
                            className={`mt-1 w-full resize-none rounded-md border px-3 py-2.5 text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.visualDescription ? 'border-danger' : 'border-neutral-200'
                                }`}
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
                            className={`mt-1 w-full rounded-md border px-3 py-2.5 text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.color ? 'border-danger' : 'border-neutral-200'
                                }`}
                        />
                        {errors.color ? (
                            <p id="color-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.color}
                            </p>
                        ) : (
                            <p className="mt-1 text-caption text-neutral-600">
                                Los campos rellenados con <span className="text-danger">*</span> son obligatorios
                            </p>
                        )}
                    </FieldRow>
                </div>

                <div className="mt-8 flex flex-col-reverse gap-3 border-t border-neutral-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
                    <button
                        type="button"
                        onClick={handleCancel}
                        className="rounded-md border border-neutral-200 px-5 py-2 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        aria-disabled={loading || undefined}
                        className="press flex items-center justify-center gap-2 rounded-md bg-parkea-600 px-5 py-2 text-label text-white transition-colors hover:bg-parkea-700 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:bg-parkea-600"
                    >
                        <Car className="h-4 w-4" aria-hidden="true" />
                        {loading ? 'Registrando…' : 'Registrar vehículo'}
                    </button>
                </div>
            </form>
        </div>
    );
}
