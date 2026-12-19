import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { PersonStanding, RotateCcw, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { DEFAULT_A11Y_PREFS, TEXT_SIZES, getA11yPrefs, setA11yPrefs, subscribeToA11yPrefs } from '../utils/a11yPrefs';

// #431: the on/off options of the panel, in the order they are shown
const OPTIONS = [
    { key: 'contrast', label: 'Alto contraste', hint: 'Textos y bordes más oscuros, y enlaces subrayados' },
    { key: 'underline', label: 'Subrayar los enlaces' },
    { key: 'spacing', label: 'Más espacio en el texto', hint: 'Entre líneas, letras y palabras' },
    { key: 'noMotion', label: 'Detener las animaciones' },
    { key: 'focus', label: 'Foco del teclado más visible' },
];

// #431: the button "Accesibilidad", on every page, and the panel it opens.
// It is mounted in App.jsx, outside the routes, so the pages without the
// header (signing in, the 404) have it too. It sits at the bottom left; the
// notice of a slow server (#385) rises above it on a phone. The panel has
// the same keyboard behaviour as the other dialogs (LogDetailsModal): the
// focus moves into it, Tab stays inside, Escape closes it, and the focus
// goes back to the button. Every change applies and is saved at once.
export default function AccessibilityPanel() {
    const [open, setOpen] = useState(false);
    const prefs = useSyncExternalStore(subscribeToA11yPrefs, getA11yPrefs, getA11yPrefs);
    const buttonRef = useRef(null);
    const dialogRef = useRef(null);
    const closeButtonRef = useRef(null);

    useBodyScrollLock(open);

    useEffect(() => {
        if (!open) return undefined;
        const opener = buttonRef.current;
        closeButtonRef.current?.focus();

        function handleKeyDown(event) {
            if (event.key === 'Escape') {
                setOpen(false);
                return;
            }
            if (event.key !== 'Tab') return;
            const focusable = dialogRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled])');
            if (!focusable || focusable.length === 0) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }

        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            opener?.focus();
        };
    }, [open]);

    const change = (key, value) => setA11yPrefs({ ...prefs, [key]: value });

    return (
        <>
            <button
                ref={buttonRef}
                type="button"
                onClick={() => setOpen(true)}
                aria-label="Accesibilidad"
                title="Accesibilidad"
                aria-haspopup="dialog"
                aria-expanded={open}
                className="fixed bottom-4 left-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-parkea-700 text-white shadow-lg transition-colors hover:bg-parkea-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-700 focus-visible:ring-offset-2 print:hidden"
            >
                {/* #465: the figure of universal access, since the panel is for
                    everyone, not the wheelchair */}
                <PersonStanding className="h-6 w-6" aria-hidden="true" />
            </button>

            {open && (
                <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-4">
                    <div className="motion-safe:animate-fade-in absolute inset-0 bg-neutral-900/50" aria-hidden="true" onClick={() => setOpen(false)} />
                    <div
                        ref={dialogRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="a11y-dialog-title"
                        aria-describedby="a11y-dialog-description"
                        className="motion-safe:animate-dialog-in relative max-h-full w-full max-w-md overflow-y-auto rounded-lg bg-white p-5 shadow-lg sm:p-6"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <h2 id="a11y-dialog-title" className="font-display text-title uppercase text-neutral-900">
                                Accesibilidad
                            </h2>
                            <button
                                ref={closeButtonRef}
                                type="button"
                                onClick={() => setOpen(false)}
                                aria-label="Cerrar"
                                className="rounded-md p-1 text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
                            >
                                <X className="h-5 w-5" aria-hidden="true" />
                            </button>
                        </div>
                        <p id="a11y-dialog-description" className="mt-1 text-body text-neutral-600">
                            Los cambios se aplican de una vez y se guardan en este navegador.
                        </p>

                        <fieldset className="mt-5">
                            <legend className="text-label text-neutral-900">Tamaño del texto</legend>
                            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                                {TEXT_SIZES.map((size) => (
                                    <label
                                        key={size}
                                        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-neutral-200 px-3 text-body text-neutral-900 has-[:checked]:border-parkea-600 has-[:checked]:bg-parkea-50"
                                    >
                                        <input
                                            type="radio"
                                            name="a11y-text-size"
                                            value={size}
                                            checked={prefs.textSize === size}
                                            onChange={() => change('textSize', size)}
                                            className="h-4 w-4 shrink-0 accent-parkea-600"
                                        />
                                        {size} %
                                    </label>
                                ))}
                            </div>
                        </fieldset>

                        <ul className="mt-5 space-y-2">
                            {OPTIONS.map(({ key, label, hint }) => (
                                <li key={key}>
                                    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-neutral-200 px-3 py-2.5">
                                        <input
                                            type="checkbox"
                                            checked={prefs[key]}
                                            onChange={(event) => change(key, event.target.checked)}
                                            // The name is the title only; the hint is its description
                                            aria-labelledby={`a11y-label-${key}`}
                                            aria-describedby={hint ? `a11y-hint-${key}` : undefined}
                                            className="mt-1 h-4 w-4 shrink-0 accent-parkea-600"
                                        />
                                        <span>
                                            <span id={`a11y-label-${key}`} className="block text-body text-neutral-900">
                                                {label}
                                            </span>
                                            {hint && (
                                                <span id={`a11y-hint-${key}`} className="block text-caption text-neutral-600">
                                                    {hint}
                                                </span>
                                            )}
                                        </span>
                                    </label>
                                </li>
                            ))}
                        </ul>

                        <div className="mt-6 flex flex-wrap justify-between gap-3">
                            <button
                                type="button"
                                onClick={() => setA11yPrefs(DEFAULT_A11Y_PREFS)}
                                className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-4 py-2 text-label text-neutral-900 transition-colors hover:bg-neutral-100"
                            >
                                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                                Restablecer
                            </button>
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                className="press rounded-md bg-parkea-600 px-4 py-2 text-label font-medium text-white transition-colors hover:bg-parkea-700"
                            >
                                Listo
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
