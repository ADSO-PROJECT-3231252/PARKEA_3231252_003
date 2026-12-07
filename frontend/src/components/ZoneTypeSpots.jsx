import { formatCurrency } from '../utils/format';
import { vehicleTypeLabel } from '../utils/vehicleTypes';
import { acceptedTypesOf, zoneTypeOf } from '../utils/zones';
import VehicleTypeIcon from './VehicleTypeIcon';

// #465: the width from which the three columns fit, for each size (see below)
const SIZES = {
    md: {
        text: 'text-body',
        icon: 'h-4 w-4',
        columns: '@[20rem]:grid-cols-[auto_auto_auto] @[20rem]:justify-start',
        rate: '@[20rem]:col-span-1 @[20rem]:pl-0 @[20rem]:text-right',
    },
    sm: {
        text: 'text-caption',
        icon: 'h-3.5 w-3.5',
        columns: '@[17.5rem]:grid-cols-[auto_auto_auto] @[17.5rem]:justify-start',
        rate: '@[17.5rem]:col-span-1 @[17.5rem]:pl-0 @[17.5rem]:text-right',
    },
};

// HU-31 AC-08: the vehicle types a zone accepts, each one with its free spots
// now and its rate, in columns so the numbers line up:
//
//     Moto     5 libres   $ 1.500/h
//
// Where there is no room for the three columns (the summary of a pin on a
// phone), the rate goes under the name. The API only sends the types that
// take reservations, so a type that is off is not here. A screen reader
// hears "Moto, 5 libres, $ 1.500 por hora". #465: with the longest names
// ("Vehículo pesado", "Motocarro"), 496 libres and the longest rate the form
// takes ($ 99.999.999/h), the three columns need 19.2rem in the medium size
// and 16.3rem in the small one, so they start at 20rem and 17.5rem (from 15rem
// they went 8 px out of the cards of "Zonas" at 360 px, even with short
// rates). #431: with a bigger text or more spacing they need more room, so
// index.css puts the rate under the name until 32rem (the attributes
// data-type-*), and #465 each datum on its own line below 15rem.
export default function ZoneTypeSpots({ zone, size = 'md', className = '' }) {
    const { text, icon, columns, rate } = SIZES[size];
    return (
        <div className={`@container ${className}`}>
            <ul
                aria-label="Tipos de vehículo"
                data-type-spots
                className={`grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 ${columns} ${text}`}
            >
                {acceptedTypesOf(zone).map((type) => {
                    const { availableSlots, hourlyRate } = zoneTypeOf(zone, type);
                    return (
                        <li key={type} className="col-span-full grid grid-cols-subgrid items-center text-neutral-900">
                            <span className="flex items-center gap-1.5 font-medium">
                                <VehicleTypeIcon type={type} className={`${icon} shrink-0 text-parkea-600`} />
                                {vehicleTypeLabel(type)}
                                <span className="sr-only">, </span>
                            </span>
                            <span className="whitespace-nowrap text-right">
                                <span className="font-mono tabular-nums">{availableSlots}</span> {availableSlots === 1 ? 'libre' : 'libres'}
                                <span className="sr-only">, </span>
                            </span>
                            <span
                                data-type-rate
                                className={`col-span-2 whitespace-nowrap pl-5 font-mono ${rate}`}
                            >
                                {formatCurrency(hourlyRate)}
                                <span aria-hidden="true">/h</span>
                                <span className="sr-only"> por hora</span>
                            </span>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
