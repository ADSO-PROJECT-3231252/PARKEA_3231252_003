import { useRef, useState } from 'react';
import { Expand } from 'lucide-react';
import PhotoViewer from './PhotoViewer';

// HU-35 AC-03 and AC-04 (#489): a small photo that opens large when it is
// clicked. Its name for a screen reader is its alt ("Foto de <zona>"), and
// it says that it opens a dialog. A photo that cannot be loaded is not shown,
// so the screen looks as it does without a photo (AC-06).
//
// largeSrc is the address of the large photo, or loadLarge a function that
// gives it (a private photo, read with the token when it is opened).
// fallback is what shows without a photo, or when it cannot be loaded.
export default function PhotoThumbnail({ src, largeSrc, loadLarge, alt, className = '', imgClassName = '', fallback = null }) {
    const [failedSrc, setFailedSrc] = useState(null);
    const [open, setOpen] = useState(false);
    // The large photo of loadLarge: { src } or { failed: true }, null while it is read
    const [loadedLarge, setLoadedLarge] = useState(null);
    // Closed and opened again before it loads, it is read again. Any photo
    // that arrives is shown; a failure counts only for the latest reading,
    // and never hides a photo already shown
    const lastLoad = useRef(0);

    if (!src || failedSrc === src) return fallback;

    const openViewer = () => {
        setOpen(true);
        if (loadLarge && !loadedLarge?.src) {
            setLoadedLarge(null);
            lastLoad.current += 1;
            const current = lastLoad.current;
            loadLarge().then(
                (large) => setLoadedLarge({ src: large }),
                () => {
                    if (current === lastLoad.current) setLoadedLarge((shown) => (shown?.src ? shown : { failed: true }));
                },
            );
        }
    };

    return (
        <>
            <button
                type="button"
                onClick={openViewer}
                aria-haspopup="dialog"
                className={`group relative block overflow-hidden rounded-md bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600 focus-visible:ring-offset-2 ${className}`}
            >
                <img
                    src={src}
                    alt={alt}
                    loading="lazy"
                    decoding="async"
                    onError={() => setFailedSrc(src)}
                    className={`h-full w-full object-cover transition-transform motion-safe:group-hover:scale-[1.03] ${imgClassName}`}
                />
                <span className="absolute bottom-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-neutral-900/60 text-white" aria-hidden="true">
                    <Expand className="h-3.5 w-3.5" />
                </span>
            </button>
            {open && (
                <PhotoViewer
                    src={loadLarge ? loadedLarge?.src ?? null : largeSrc}
                    failed={Boolean(loadLarge && loadedLarge?.failed)}
                    alt={alt}
                    onClose={() => setOpen(false)}
                />
            )}
        </>
    );
}
