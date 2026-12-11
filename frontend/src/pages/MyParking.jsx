import { SquareParking } from 'lucide-react';

// #482: the start of a zone administrator in an administrator session. The
// screens of its parking (reservations of today, the parking and its
// requests) come with #487.
export default function MyParking() {
    return (
        <div className="mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6">
            <title>Mi parqueadero | PARKEA</title>
            <div className="flex items-center gap-2">
                <SquareParking className="h-6 w-6 shrink-0 text-parkea-600" aria-hidden="true" />
                <h1 className="text-title font-display uppercase text-neutral-900">Mi parqueadero</h1>
            </div>
            <p className="mt-1 text-body text-neutral-600">
                Aquí verás las reservas de hoy y los datos de tu parqueadero.
            </p>
        </div>
    );
}
