import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ImageOff, Save, Trash2, X } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import PhotoPicker from './PhotoPicker';
import PhotoThumbnail from './PhotoThumbnail';
import ZonePhoto from './ZonePhoto';
import { uploadZonePhoto } from '../services/zoneService';
import { useZonePhotoRemoval } from '../hooks/useZonePhotoRemoval';
import { translateError } from '../utils/errorMessages';
import { zonePhotoUrl } from '../utils/zonePhoto';

const BUTTON = 'inline-flex items-center justify-center gap-2 rounded-md border px-4 py-2 text-label transition-colors aria-disabled:cursor-wait aria-disabled:opacity-60';

// What an error of the API means here. The browser makes the photo, so a
// photo refused by the API is rare: it says to choose another one.
function photoErrorText(err) {
    const code = err.response?.data?.code;
    if (code === 'VALIDATION_ERROR') return 'No pudimos guardar esa foto. Elige otra en JPG, PNG o WebP.';
    return translateError(code);
}

// HU-35 AC-01 (#489): the photo of the zone in "Mi parqueadero". Its
// administrator chooses one, sees how it looks and saves it, changes it or
// removes it. onPhotoVersion gives the page the new version (null when it
// was removed), so the photo shown is the new one at once (AC-05).
export default function ZonePhotoPanel({ zone, onPhotoVersion, className = '' }) {
    // The photo chosen and not saved yet (see utils/photoResize.js)
    const [chosen, setChosen] = useState(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    // While a new photo is prepared, the one saved cannot be removed: it
    // would come back when the new one is ready
    const [preparing, setPreparing] = useState(false);
    // The buttons that disappear give the focus to the field that chooses a
    // photo, once it is on the screen again
    const pickerRef = useRef(null);
    const pickerFocusPending = useRef(false);
    const focusPicker = () => {
        pickerFocusPending.current = true;
    };
    // Choosing a photo takes the field away, so the focus goes to "Guardar foto"
    const saveRef = useRef(null);
    const saveFocusPending = useRef(false);
    useEffect(() => {
        if (pickerFocusPending.current && pickerRef.current) {
            pickerFocusPending.current = false;
            pickerRef.current.focus();
        }
        if (saveFocusPending.current && saveRef.current) {
            saveFocusPending.current = false;
            saveRef.current.focus();
        }
    });
    const hasPhoto = Boolean(zonePhotoUrl(zone));
    const removal = useZonePhotoRemoval(zone.id, ({ alreadyGone }) => {
        onPhotoVersion(null);
        setMessage(alreadyGone ? 'La zona ya no tenía foto.' : 'Quitamos la foto del parqueadero.');
        focusPicker();
    });

    const handlePicked = (photo) => {
        setChosen(photo);
        setError('');
        setMessage('');
        saveFocusPending.current = true;
    };

    const handleSave = async () => {
        if (saving) return;
        setSaving(true);
        setError('');
        try {
            const { data } = await uploadZonePhoto(zone.id, chosen);
            onPhotoVersion(data.photoVersion);
            setChosen(null);
            setMessage('Guardamos la foto del parqueadero.');
            focusPicker();
        } catch (err) {
            setError(photoErrorText(err));
        } finally {
            setSaving(false);
        }
    };

    const handleCancel = () => {
        setChosen(null);
        setError('');
        focusPicker();
    };

    const openRemove = () => {
        // #412: aria-disabled while a new photo is prepared, so the click still arrives here
        if (preparing) return;
        setMessage('');
        removal.openDialog();
    };

    return (
        <section aria-labelledby="zone-photo-title" className={`min-w-0 rounded-lg border border-neutral-200 bg-white p-5 sm:p-6 ${className}`}>
            <h2 id="zone-photo-title" className="text-title font-display uppercase text-neutral-900">Foto del parqueadero</h2>
            <p className="mt-1 text-caption text-neutral-600">
                Los usuarios la ven en la lista de zonas, en el mapa y al reservar, para reconocer tu parqueadero al llegar.
            </p>

            <div className="mt-4">
                {chosen && (
                    <PhotoThumbnail
                        src={chosen.preview}
                        largeSrc={chosen.large}
                        alt={`Foto nueva de ${zone.name}`}
                        className="aspect-[4/3] w-full"
                    />
                )}
                {!chosen && hasPhoto && <ZonePhoto zone={zone} className="aspect-[4/3] w-full" />}
                {!chosen && !hasPhoto && (
                    <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-neutral-300 bg-neutral-50 px-4 py-8 text-center">
                        <ImageOff className="h-6 w-6 text-neutral-500" aria-hidden="true" />
                        <p className="text-body text-neutral-600">Tu parqueadero aún no tiene foto.</p>
                    </div>
                )}
            </div>

            {chosen ? (
                <div className="mt-4">
                    <p id="zone-photo-preview-hint" className="text-caption text-neutral-700">Así se verá. Guárdala para que los usuarios la vean.</p>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <button
                            ref={saveRef}
                            type="button"
                            onClick={handleSave}
                            aria-disabled={saving || undefined}
                            aria-describedby="zone-photo-preview-hint"
                            className={`press ${BUTTON} border-transparent bg-parkea-600 font-medium text-white hover:bg-parkea-700`}
                        >
                            <Save className="h-4 w-4" aria-hidden="true" />
                            {saving ? 'Guardando…' : 'Guardar foto'}
                        </button>
                        <button
                            type="button"
                            onClick={handleCancel}
                            disabled={saving}
                            className={`${BUTTON} border-neutral-200 bg-white text-neutral-900 hover:border-parkea-600 hover:text-parkea-600 disabled:opacity-60`}
                        >
                            <X className="h-4 w-4" aria-hidden="true" />
                            Cancelar
                        </button>
                    </div>
                </div>
            ) : (
                <PhotoPicker
                    ref={pickerRef}
                    id="zone-photo-file"
                    label={hasPhoto ? 'Cambiar foto' : 'Subir foto'}
                    onPicked={handlePicked}
                    onPreparing={setPreparing}
                    className="mt-4"
                >
                    {hasPhoto && (
                        <button
                            type="button"
                            onClick={openRemove}
                            aria-disabled={preparing || undefined}
                            className={`${BUTTON} w-fit border-danger bg-white text-danger hover:bg-danger-soft`}
                        >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            Quitar foto
                        </button>
                    )}
                </PhotoPicker>
            )}

            {error && (
                <p role="alert" className="motion-safe:animate-fade-in mt-3 rounded-md bg-danger-soft px-3 py-2 text-caption text-danger">
                    {error}
                </p>
            )}
            <div role="status" aria-live="polite">
                {message && (
                    <p className="motion-safe:animate-fade-in mt-3 flex items-start gap-2 rounded-md bg-parkea-50 px-3 py-2 text-caption text-parkea-700">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        {message}
                    </p>
                )}
            </div>

            <ConfirmDialog
                {...removal.dialogProps}
                message={`Los usuarios ya no verán la foto de ${zone.name} en la lista, el mapa ni al reservar. Puedes subir otra cuando quieras.`}
            />
        </section>
    );
}
