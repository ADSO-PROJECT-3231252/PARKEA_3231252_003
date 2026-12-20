import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

// HU-35 AC-04 (#489): the photo large over a dark background. The X, Escape
// and a click outside the photo close it, Tab stays on the X, and the focus
// goes back to the small photo that opened it.
//
// It goes in a portal at the end of the page: the window of the map (a
// Leaflet popup) is moved with a transform, which would keep a fixed layer
// inside it. The keys are handled here, and do not reach the React parents,
// so Escape closes the photo and not the window of the map too. The dialog
// itself can take the focus, so a click on the photo keeps it inside.
// src is null while the address of a private photo is being read, and
// failed says that reading it failed.
export default function PhotoViewer({ src, alt, onClose, failed: readFailed = false }) {
    const closeRef = useRef(null);
    const onCloseRef = useRef(onClose);
    // The address whose loading ended: it loaded, or it failed
    const [ended, setEnded] = useState({ src: null, failed: false });
    const loaded = Boolean(src) && ended.src === src && !ended.failed;
    const failed = readFailed || (Boolean(src) && ended.src === src && ended.failed);

    useBodyScrollLock(true);

    useEffect(() => {
        onCloseRef.current = onClose;
    });

    useEffect(() => {
        const opener = document.activeElement;
        closeRef.current?.focus();
        return () => {
            if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
        };
    }, []);

    const handleKeyDown = (event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
            event.preventDefault();
            onCloseRef.current();
        } else if (event.key === 'Tab') {
            // The X is the only control: Tab stays on it
            event.preventDefault();
            closeRef.current?.focus();
        }
    };

    return createPortal(
        // A click on the dark background closes it; a click on the photo does not.
        // The keyboard closes it with Escape or the X.
        <div
            role="dialog"
            aria-modal="true"
            aria-label={alt}
            data-photo-viewer
            tabIndex={-1}
            onKeyDown={handleKeyDown}
            onClick={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
            className="motion-safe:animate-fade-in fixed inset-0 z-[60] flex items-center justify-center bg-neutral-900/90 p-4 focus:outline-none sm:p-10"
        >
            <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                aria-label="Cerrar foto"
                className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-neutral-900/70 text-white transition-colors hover:bg-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
                <X className="h-6 w-6" aria-hidden="true" />
            </button>

            {!loaded && !failed && (
                <p role="status" className="absolute text-body text-white">
                    Cargando la foto…
                </p>
            )}
            {failed ? (
                <p role="alert" className="flex items-center gap-2 rounded-md bg-white px-4 py-3 text-body text-danger">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    No pudimos cargar la foto. Inténtalo de nuevo más tarde.
                </p>
            ) : (
                src && <img
                    src={src}
                    alt={alt}
                    onLoad={() => setEnded({ src, failed: false })}
                    onError={() => setEnded({ src, failed: true })}
                    className={`max-h-full max-w-full rounded-md object-contain shadow-lg ${loaded ? '' : 'invisible'}`}
                />
            )}
        </div>,
        document.body,
    );
}
