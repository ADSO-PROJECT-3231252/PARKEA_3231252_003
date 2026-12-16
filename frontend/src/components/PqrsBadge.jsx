import { CircleCheck, Clock, Inbox } from 'lucide-react';
import { pqrsStatusLabel } from '../utils/pqrs';
const styles = {
    New: [Inbox, 'bg-neutral-100 text-neutral-900'],
    InReview: [Clock, 'bg-warning-soft text-neutral-900'],
    Answered: [CircleCheck, 'bg-parkea-50 text-parkea-700'],
};
export default function PqrsBadge({ status }) {
    const [Icon, color] = styles[status] ?? styles.New;
    return (
        <span className={'inline-flex items-center gap-2 rounded-md px-2 py-1 text-caption ' + color}>
            <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
            {pqrsStatusLabel(status)}
        </span>
    );
}
