import { useCallback, useRef, useEffect, useState } from 'react';
import { loadFailure } from '../utils/errorMessages';

// Only the latest filter or refresh may replace the visible list.
export function usePqrsList(read) {
    const sequence = useRef(0);
    const [state, setState] = useState({ items: [], loading: true });
    const load = useCallback(() => {
        const id = ++sequence.current;
        return read()
            .then(({ data }) => {
                if (id === sequence.current) setState({ items: data.pqrs, loading: false });
            })
            .catch((error) => {
                if (id === sequence.current) setState({ items: [], failure: loadFailure(error), loading: false });
            });
    }, [read]);
    useEffect(() => {
        load();
        return () => {
            sequence.current += 1;
        };
    }, [load]);
    function reset() {
        sequence.current += 1;
        setState({ items: [], loading: true });
    }
    function refresh() {
        reset();
        return load();
    }
    return { ...state, refresh, reset };
}
