import { forwardRef } from 'react';
import { CheckCircle2 } from 'lucide-react';

// HU-36 (#491): the message of success of the sections "Reseñas" ("Publicamos
// tu respuesta.", "Ocultamos la reseña…"), like the one of "Mis reservas".
// The focus goes to it, because the button that was pressed is gone.
const ReviewNotice = forwardRef(function ReviewNotice({ children }, ref) {
    return (
        <p
            ref={ref}
            tabIndex={-1}
            role="status"
            className="motion-safe:animate-fade-in mt-3 flex items-start gap-2 rounded-md bg-parkea-50 px-3 py-2 text-caption text-parkea-700 focus:outline-none"
        >
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {children}
        </p>
    );
});

export default ReviewNotice;
