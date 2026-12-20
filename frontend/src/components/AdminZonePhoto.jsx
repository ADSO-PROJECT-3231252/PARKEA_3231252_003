import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Trash2 } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import ZonePhoto from './ZonePhoto';
import { useZonePhotoRemoval } from '../hooks/useZonePhotoRemoval';
import { zonePhotoUrl } from '../utils/zonePhoto';

// HU-35 AC-01 (#489): the super admin sees the photo of a zone in "Editar
// zona" and can remove it, which goes to the change log. Only the
// administrator of the zone uploads one. Without a photo nothing shows, so
// the page looks as it did (AC-06).
export default function AdminZonePhoto({ zone, onRemoved }) {
    const [message, setMessage] = useState('');
    const statusRef = useRef(null);
    // The button that opened the dialog is gone: the focus goes to the
    // message, once it is on the screen
    const focusMessage = useRef(false);
    const removal = useZonePhotoRemoval(zone.id, ({ alreadyGone }) => {
        setMessage(alreadyGone ? 'La zona ya no tenía foto.' : 'Quitamos la foto de la zona. Quedó en el registro de cambios.');
        focusMessage.current = true;
        onRemoved();
    });
    useEffect(() => {
        if (focusMessage.current && statusRef.current) {
            focusMessage.current = false;
            statusRef.current.focus();
        }
    });
    const hasPhoto = Boolean(zonePhotoUrl(zone));

    if (!hasPhoto && !message) return null;

    return (
        <section aria-labelledby="admin-zone-photo-title" className="mt-6 rounded-lg border border-neutral-200 bg-white p-5 sm:p-8">
            <h2 id="admin-zone-photo-title" className="text-subtitle font-display uppercase text-neutral-900">Foto de la zona</h2>
            {hasPhoto && (
                <>
                    <p className="mt-1 text-body text-neutral-600">
                        La sube el administrador de la zona desde "Mi parqueadero". Si deja ver personas o placas, o no es del
                        parqueadero, puedes quitarla.
                    </p>
                    <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end">
                        <ZonePhoto zone={zone} className="aspect-[4/3] w-full max-w-72" />
                        <button
                            type="button"
                            onClick={removal.openDialog}
                            className="flex w-fit items-center justify-center gap-2 rounded-md border border-danger bg-white px-5 py-2.5 text-label text-danger transition-colors hover:bg-danger-soft"
                        >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            Quitar foto
                        </button>
                    </div>
                </>
            )}
            <div role="status" aria-live="polite">
                {message && (
                    <p ref={statusRef} tabIndex={-1} className="motion-safe:animate-fade-in mt-3 flex items-start gap-2 rounded-md bg-parkea-50 px-3 py-2 text-caption text-parkea-700 focus:outline-none">
                        <CheckCircle2 className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
                        {message}
                    </p>
                )}
            </div>
            <ConfirmDialog
                {...removal.dialogProps}
                message={`Los usuarios ya no verán la foto de ${zone.name}. El cambio queda en el registro de cambios, y solo el administrador de la zona puede subir otra.`}
            />
        </section>
    );
}
