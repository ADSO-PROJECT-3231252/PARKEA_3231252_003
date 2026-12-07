import { useSyncExternalStore } from 'react';
import { getA11yPrefs, motionStopped, subscribeToA11yPrefs } from '../utils/a11yPrefs';

// #431: true while the animations must stop (the option of the accessibility
// panel or the reduce motion of the system), for what animates with
// JavaScript and not with CSS, such as the charts of Recharts
export function useMotionStopped() {
    const prefs = useSyncExternalStore(subscribeToA11yPrefs, getA11yPrefs, getA11yPrefs);
    return motionStopped(prefs);
}
