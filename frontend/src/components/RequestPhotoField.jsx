import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import PhotoPicker from './PhotoPicker';
import PhotoThumbnail from './PhotoThumbnail';

// HU-35 AC-01 (#489): the photo a request can carry (HU-33), optional. It is
// chosen and seen before sending, and it can be changed or taken out. When
// the request is approved, the photo moves to the zone.
export default function RequestPhotoField({ value, onChange, onPreparing, error, pickerRef, disabled = false }) {
    const errorId = 'request-photo-api-error';
    // While a new photo is prepared, the one chosen cannot be taken out: it
    // would come back when the new one is ready
    const [preparing, setPreparing] = useState(false);
    const handlePreparing = (isPreparing) => {
        setPreparing(isPreparing);
        onPreparing?.(isPreparing);
    };
    return (
        <fieldset className="min-w-0" aria-describedby={error ? errorId : undefined}>
            <legend className="text-label text-neutral-900">
                Foto del parqueadero <span className="font-normal text-neutral-600">(opcional)</span>
            </legend>
            <p className="mt-0.5 text-caption text-neutral-600">
                Una foto de la entrada ayuda a que los usuarios reconozcan tu parqueadero al llegar.
            </p>

            {value && (
                <PhotoThumbnail
                    src={value.preview}
                    largeSrc={value.large}
                    alt="Foto elegida del parqueadero"
                    className="mt-3 aspect-[4/3] w-full max-w-sm"
                />
            )}

            <PhotoPicker
                ref={pickerRef}
                id="request-photo"
                label={value ? 'Cambiar foto' : 'Elegir foto'}
                onPicked={onChange}
                onPreparing={handlePreparing}
                disabled={disabled}
                className="mt-3"
            >
                {value && (
                    <button
                        type="button"
                        onClick={() => {
                            // #412: aria-disabled while a new photo is prepared, so the click still arrives here
                            if (preparing) return;
                            onChange(null);
                            pickerRef?.current?.focus();
                        }}
                        disabled={disabled}
                        aria-disabled={preparing || undefined}
                        className="flex w-fit items-center justify-center gap-2 rounded-md border border-danger bg-white px-4 py-2 text-label text-danger transition-colors hover:bg-danger-soft disabled:opacity-60 aria-disabled:cursor-wait aria-disabled:opacity-60"
                    >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        Quitar foto
                    </button>
                )}
            </PhotoPicker>

            {error && (
                <p id={errorId} role="alert" className="mt-2 text-caption text-danger">
                    {error}
                </p>
            )}
        </fieldset>
    );
}
