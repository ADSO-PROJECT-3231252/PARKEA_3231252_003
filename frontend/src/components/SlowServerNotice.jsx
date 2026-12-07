import { useSyncExternalStore } from 'react';
import { Loader2 } from 'lucide-react';
import { isServerSlow, subscribeToSlowRequests } from '../services/slowRequests';

// #385: shown on every page while a request has waited 10 seconds or more,
// usually because the hosted API is waking up. The live region is always on
// the page and only its text changes, so screen readers read it when it
// appears. It does not take the clicks of what it covers. On a phone it sits
// higher, above the button of the accessibility panel (#431), which is at
// the bottom left; from 640 px the notice is narrow enough to miss it.
export default function SlowServerNotice() {
    const slow = useSyncExternalStore(subscribeToSlowRequests, isServerSlow, isServerSlow);
    return (
        <div
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed inset-x-0 bottom-20 z-60 flex justify-center px-4 sm:bottom-4"
        >
            {slow && (
                <p className="flex max-w-md items-center gap-2 rounded-md border border-info bg-info-soft px-4 py-2 text-label text-info shadow-sm">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    El servidor se está despertando. Puede tardar hasta un minuto.
                </p>
            )}
        </div>
    );
}
