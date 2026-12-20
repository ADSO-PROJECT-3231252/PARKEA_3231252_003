import { useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { preparePhoto } from '../utils/photoResize';
import { PHOTO_HINT, PHOTO_INPUT_ACCEPT } from '../utils/zonePhoto';

// HU-35 AC-02 (#489): the button that chooses a photo. The browser makes it
// smaller and makes its small version (utils/photoResize.js), and gives them
// to onPicked. While it is chosen, the screen says "Que no se vean personas
// ni placas": the hint is the description of the button.
//
// The button is the file field itself, hidden, with its label drawn as a
// button: the keyboard and a screen reader reach the real field.
// children are the buttons that go next to it, before the hint.
// onPreparing(true or false) tells the page while a photo is being made, so
// a form is not sent without it.
export default function PhotoPicker({ id, label, onPicked, onPreparing, disabled = false, className = '', ref, children = null }) {
    const [preparing, setPreparing] = useState(false);
    const [error, setError] = useState('');
    const hintId = `${id}-hint`;
    const errorId = `${id}-error`;
    // While it prepares a photo the field keeps the focus, so it is not
    // disabled: a second file is ignored until the first one is ready
    const busy = disabled || preparing;

    const handleChange = async (event) => {
        const file = event.target.files?.[0];
        // The same file can be chosen again after an error or a change
        event.target.value = '';
        if (!file || busy) return;
        setError('');
        setPreparing(true);
        onPreparing?.(true);
        try {
            onPicked(await preparePhoto(file));
        } catch (err) {
            setError(err.message || 'No pudimos abrir esa foto. Prueba con otra en JPG, PNG o WebP.');
        } finally {
            setPreparing(false);
            onPreparing?.(false);
        }
    };

    return (
        <div className={className}>
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <input
                    ref={ref}
                    id={id}
                    type="file"
                    accept={PHOTO_INPUT_ACCEPT}
                    onChange={handleChange}
                    disabled={disabled}
                    aria-busy={preparing || undefined}
                    aria-describedby={[hintId, error ? errorId : null].filter(Boolean).join(' ')}
                    aria-invalid={error ? true : undefined}
                    className="peer sr-only"
                />
                <label
                    htmlFor={id}
                    className={`inline-flex w-fit items-center justify-center gap-2 rounded-md border border-parkea-600 bg-white px-4 py-2 text-label text-parkea-700 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-parkea-600 peer-focus-visible:ring-offset-2 ${
                        busy ? 'cursor-wait opacity-60' : 'cursor-pointer hover:bg-parkea-50'
                    }`}
                >
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                    {preparing ? 'Preparando la foto…' : label}
                </label>
                {children}
            </div>
            <p id={hintId} className="mt-2 text-caption text-neutral-600">
                {PHOTO_HINT} JPG, PNG o WebP: la ajustamos para que cargue rápido.
            </p>
            <p role="status" className="sr-only">
                {preparing ? 'Preparando la foto…' : ''}
            </p>
            {error && (
                <p id={errorId} role="alert" className="mt-1.5 text-caption text-danger">
                    {error}
                </p>
            )}
        </div>
    );
}
