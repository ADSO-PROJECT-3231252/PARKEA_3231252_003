import { useCallback, useEffect, useState } from 'react';
import { getVehicleBrands } from '../services/vehicleService';
import { loadFailure } from '../utils/errorMessages';

// #429: the list of brands of a vehicle type (GET /vehicles/brands?type=), for
// the combobox of the brand. Each list is asked once: going back to a type
// uses the list already loaded. A request whose type changed meanwhile is
// cancelled. The answer:
// - { state: 'idle' }: no type chosen yet.
// - { state: 'loading' }: waiting for the list.
// - { state: 'done', brands }: brands is [{ name, aliases }], in the order of
//   the list (alphabetical).
// - { state: 'error', failure }: the list did not arrive. failure is
//   'noResponse' when the API did not answer, or true (see loadFailure).
//   A list that failed is not asked again until `retry`.
export function useVehicleBrands(vehicleType) {
    const [lists, setLists] = useState({});
    // The type of each list that failed, with the round it failed in
    const [failures, setFailures] = useState({});
    const [round, setRound] = useState(0);

    const brands = vehicleType ? lists[vehicleType] : undefined;
    const failed = vehicleType ? failures[vehicleType] : undefined;
    const failedNow = failed !== undefined && failed.round === round;

    useEffect(() => {
        if (!vehicleType || brands || failedNow) return undefined;
        const controller = new AbortController();
        getVehicleBrands(vehicleType, { signal: controller.signal })
            .then(({ data }) => {
                // An answer without a list is not a list with no brands
                if (Array.isArray(data?.brands)) setLists((prev) => ({ ...prev, [vehicleType]: data.brands }));
                else setFailures((prev) => ({ ...prev, [vehicleType]: { round, failure: true } }));
            })
            .catch((err) => {
                // Cancelled because the type changed: the other list is coming
                if (controller.signal.aborted) return;
                setFailures((prev) => ({ ...prev, [vehicleType]: { round, failure: loadFailure(err) } }));
            });
        return () => controller.abort();
    }, [vehicleType, brands, failedNow, round]);

    const retry = useCallback(() => setRound((n) => n + 1), []);

    if (!vehicleType) return { state: 'idle', retry };
    if (brands) return { state: 'done', brands, retry };
    if (failedNow) return { state: 'error', failure: failed.failure, retry };
    return { state: 'loading', retry };
}
