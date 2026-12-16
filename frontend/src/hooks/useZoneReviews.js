import { useCallback, useEffect, useRef, useState } from 'react';
import { getZoneReviews } from '../services/reviewService';
import { loadFailure } from '../utils/errorMessages';

// HU-36 (#491): the visible reviews of a zone. `reload` reads them again
// after a review is published, answered or hidden; `retry` does it after a
// failed load, showing "Cargando reseñas…" again. Only the answer of the last
// request is kept, so an older one that arrives late changes nothing.
export default function useZoneReviews(zoneId) {
    const [state, setState] = useState({ loading: true, reviews: [], failure: null });
    const requestRef = useRef(0);

    const reload = useCallback(() => {
        requestRef.current += 1;
        const request = requestRef.current;
        return getZoneReviews(zoneId)
            .then(({ data }) => {
                if (request !== requestRef.current) return;
                setState({ loading: false, reviews: data?.reviews ?? [], failure: null });
            })
            .catch((err) => {
                if (request !== requestRef.current) return;
                setState({ loading: false, reviews: [], failure: loadFailure(err) });
            });
    }, [zoneId]);

    useEffect(() => {
        reload();
        // An answer that arrives after the screen closed is not kept
        return () => {
            requestRef.current += 1;
        };
    }, [reload]);

    const retry = useCallback(() => {
        setState({ loading: true, reviews: [], failure: null });
        return reload();
    }, [reload]);

    return { ...state, reload, retry };
}
