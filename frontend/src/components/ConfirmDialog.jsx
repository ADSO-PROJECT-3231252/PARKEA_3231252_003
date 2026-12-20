import { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

// Generic accessible confirmation modal -- no portal needed, since nothing
// in the project uses transformed ancestors that would break position:
// fixed. Shared by HU-13 (delete vehicle) and, later, HU-16 (cancel
// reservation), so the focus-trap/Escape/backdrop logic lives in exactly
// one place instead of being rebuilt for each destructive action.
export default function ConfirmDialog({
    open,
    title,
    message,
    confirmLabel = 'Confirmar',
    cancelLabel = 'Cancelar',
    onConfirm,
    onCancel,
    confirming = false,
    variant = 'default', // 'default' | 'danger'
    error = '',
    confirmDisabled = false,
    fallbackFocusRef,
    // HU-28: optional content under the message, such as a field to choose from
    children = null,
}) {
    const dialogRef = useRef(null);
    const cancelButtonRef = useRef(null);
    const confirmingRef = useRef(confirming);
    // The latest onCancel. The parent creates a new function on every render,
    // and the effect below must not run again because of it: that would move
    // the focus back to the cancel button while the user is choosing an option.
    const onCancelRef = useRef(onCancel);

    useBodyScrollLock(open);

    useEffect(() => {
        onCancelRef.current = onCancel;
        confirmingRef.current = confirming;
    });

    useEffect(() => {
        if (!open) return;

        // Remember what had focus before opening, to restore it on close --
        // otherwise focus silently drops to <body>, a WCAG 2.1 AA gap.
        const opener = document.activeElement;
        const fallbackTarget = fallbackFocusRef?.current;
        // Focus the least destructive action by default, so a stray Enter
        // key press right after opening can't confirm the action by accident.
        cancelButtonRef.current?.focus();

        function handleKeyDown(event) {
            if (event.key === 'Escape') {
                if (!confirmingRef.current) onCancelRef.current();
                return;
            }
            if (event.key !== 'Tab') return;

            const focusable = dialogRef.current?.querySelectorAll(
                'button:not([disabled]), [href], input, select, textarea, ' +
                    '[tabindex]:not([tabindex="-1"])',
            );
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
            if (opener?.isConnected && opener !== document.body) {
                opener.focus();
            } else if (fallbackTarget?.isConnected) {
                fallbackTarget.focus();
            }
        };
    }, [open, fallbackFocusRef]);

    // Both buttons are disabled while confirming, and the browser moves the
    // focus of a disabled button to the body. If the dialog is still open
    // when it ends (the action failed), the focus goes back to the cancel
    // button, so Tab stays inside the dialog (#361).
    useEffect(() => {
        if (open && !confirming && !dialogRef.current?.contains(document.activeElement)) {
            cancelButtonRef.current?.focus();
        }
    }, [open, confirming]);

    if (!open) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
            <div
                className="motion-safe:animate-fade-in absolute inset-0 bg-neutral-900/50"
                aria-hidden="true"
                onClick={() => {
                    if (!confirming) onCancel();
                }}
            />
            <div
                ref={dialogRef}
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="confirm-dialog-title"
                aria-describedby="confirm-dialog-message"
                // Never taller than the screen (a phone held sideways): the
                // content scrolls inside, so the title and buttons stay reachable.
                className="motion-safe:animate-dialog-in relative max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto overscroll-contain rounded-lg bg-white p-6 shadow-lg"
            >
                <div className="flex items-start gap-3">
                    {variant === 'danger' && (
                        <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center
                                rounded-full bg-danger-soft text-danger`}
                        >
                            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                        </span>
                    )}
                    <div className="min-w-0 wrap-anywhere">
                        <h2
                            id="confirm-dialog-title"
                            className="text-title font-display uppercase text-neutral-900"
                        >
                            {title}
                        </h2>
                        <p
                            id="confirm-dialog-message"
                            className="mt-1 text-body text-neutral-600"
                        >
                            {message}
                        </p>
                    </div>
                </div>

                {children && <div className="mt-4">{children}</div>}

                {error && (
                    <p
                        role="alert"
                        className={`motion-safe:animate-fade-in mt-4 rounded-md bg-danger-soft px-3 py-2 text-caption
                            text-danger`}
                    >
                        {error}
                    </p>
                )}

                {/* Below 400px the buttons are stacked at full width, so long labels
                    never break into several lines; from 400px up they sit side by side. */}
                <div className="mt-6 flex flex-col gap-3 min-[400px]:flex-row min-[400px]:justify-end">
                    <button
                        ref={cancelButtonRef}
                        type="button"
                        onClick={onCancel}
                        disabled={confirming}
                        className={`whitespace-nowrap rounded-md border border-neutral-200 px-4 py-2 text-label
                            text-neutral-900 transition-colors hover:border-parkea-600
                            hover:text-parkea-600 disabled:cursor-not-allowed
                            disabled:opacity-60`}
                    >
                        {cancelLabel}
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={confirming || confirmDisabled}
                        className={`press whitespace-nowrap rounded-md border border-transparent px-4 py-2 text-label font-medium text-white
                            transition-colors disabled:cursor-not-allowed
                            disabled:opacity-60 ${
                              variant === 'danger'
                                ? 'bg-danger hover:opacity-90'
                                : 'bg-parkea-600 hover:bg-parkea-700'
                            }`}
                    >
                        {confirming ? 'Procesando…' : confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}
