import { AlertCircle } from 'lucide-react';
import { reviewCounter } from '../utils/reviews';
// The fields of the forms of the app, with the green ring of the focus
import { zoneInputClass as inputClass } from '../utils/zoneForm';

// HU-36 AC-06 (#491): the form of the only reply of an administrator of the
// zone. The text, its error and the dialog live in the screen, so they stay
// when the list of reviews is read again.
export default function ReplyForm({ idPrefix, label, value, error, onChange, onSubmit, onCancel }) {
    const ids = {
        text: `${idPrefix}-text`,
        error: `${idPrefix}-error`,
        hint: `${idPrefix}-hint`,
        counter: `${idPrefix}-counter`,
    };
    const describedBy = [error && ids.error, ids.hint, ids.counter].filter(Boolean).join(' ');

    return (
        <form
            id={idPrefix}
            aria-label={label}
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                onSubmit();
            }}
            // Indented only from 640 px: at 320 px with large text the field
            // would be too narrow
            className="flex flex-col gap-1.5 rounded-lg border border-parkea-600 p-4 sm:ml-6"
        >
            <label htmlFor={ids.text} className="text-label font-medium text-neutral-900">
                Tu respuesta <span className="text-danger" aria-hidden="true">*</span>
            </label>
            <textarea
                id={ids.text}
                rows={3}
                required
                value={value}
                onChange={(event) => onChange(event.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy}
                className={`resize-y ${inputClass(error)}`}
            />
            {error && (
                <p id={ids.error} className="flex items-center gap-1.5 text-caption text-danger">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {error}
                </p>
            )}
            <p id={ids.hint} className="text-caption text-neutral-600">
                Solo puedes responder una vez. Después no podrás editar la respuesta.
            </p>
            <p id={ids.counter} className="text-caption text-neutral-600">{reviewCounter(value)}</p>
            <div className="mt-1 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                    type="button"
                    onClick={onCancel}
                    className="rounded-md border border-neutral-200 px-4 py-2 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                >
                    Cancelar
                </button>
                <button
                    type="submit"
                    className="press rounded-md bg-parkea-600 px-4 py-2 text-label font-medium text-white transition-colors hover:bg-parkea-700"
                >
                    Revisar respuesta
                </button>
            </div>
        </form>
    );
}
