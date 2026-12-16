import { CircleCheck, Clock, Inbox } from 'lucide-react';
import { pqrsStatusLabel } from '../utils/pqrs';
// The same colors as the statuses of "Mis reservas" and "Solicitudes"
const styles = {
    New: [Inbox, 'border-neutral-300 bg-neutral-100 text-neutral-700'],
    InReview: [Clock, 'border-warning/30 bg-warning-soft text-warning'],
    Answered: [CircleCheck, 'border-parkea-200 bg-parkea-50 text-parkea-700'],
};
export default function PqrsBadge({ status }) {
    const [Icon, color] = styles[status] ?? styles.New;
    return (
        <span className={'inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-label font-medium ' + color}>
            <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
            {pqrsStatusLabel(status)}
        </span>
    );
}
