import { useEffect } from 'react';
import L from 'leaflet';
import { useMotionStopped } from './useMotionStopped';

// #431: Leaflet moves the map with JavaScript, not with CSS, in two places the
// CSS of "Detener las animaciones" cannot stop: the glide after a drag
// (inertia) and the arrow keys (panBy and panTo). While the animations must
// stop, this map jumps instead. When they may run again, Leaflet's own
// behaviour comes back.
export function useStillMap(map) {
    const stopped = useMotionStopped();

    useEffect(() => {
        if (!map || !stopped) return undefined;
        const { inertia } = map.options;
        const leaflet = Object.getPrototypeOf(map);
        L.Util.setOptions(map, { inertia: false });
        // Own copies on this map only; removing them brings back Leaflet's
        Object.assign(map, {
            panBy: (offset, options) => leaflet.panBy.call(map, offset, { ...options, animate: false }),
            panTo: (center, options) => leaflet.panTo.call(map, center, { ...options, animate: false }),
        });
        return () => {
            L.Util.setOptions(map, { inertia });
            Reflect.deleteProperty(map, 'panBy');
            Reflect.deleteProperty(map, 'panTo');
        };
    }, [map, stopped]);
}
