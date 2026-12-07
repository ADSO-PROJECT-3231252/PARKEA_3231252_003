// #431: the display options of the accessibility panel. They are saved in this
// browser (localStorage), so they stay after reloading and after signing out,
// and they are applied as classes on <html> (see index.css). public/a11y-init.js
// applies the same classes before React renders.

export const A11Y_STORAGE_KEY = 'parkea-a11y';

export const TEXT_SIZES = [100, 115, 130, 150];

// Each on/off option and the class it puts on <html>
export const A11Y_CLASSES = {
    contrast: 'a11y-contrast',
    underline: 'a11y-underline',
    spacing: 'a11y-spacing',
    noMotion: 'a11y-no-motion',
    focus: 'a11y-focus',
};

export const DEFAULT_A11Y_PREFS = Object.freeze({
    textSize: 100,
    contrast: false,
    underline: false,
    spacing: false,
    noMotion: false,
    focus: false,
});

// Only known values are kept: anything else in the storage (an old or broken
// value, or one written by hand) falls back to the default of that option.
function clean(value) {
    const prefs = { ...DEFAULT_A11Y_PREFS };
    if (!value) return prefs;
    if (TEXT_SIZES.includes(value.textSize)) prefs.textSize = value.textSize;
    Object.keys(A11Y_CLASSES).forEach((option) => {
        prefs[option] = value[option] === true;
    });
    return prefs;
}

export function readA11yPrefs() {
    try {
        return clean(JSON.parse(window.localStorage.getItem(A11Y_STORAGE_KEY)));
    } catch {
        // No storage (blocked or private mode) or a broken value
        return { ...DEFAULT_A11Y_PREFS };
    }
}

export function saveA11yPrefs(prefs) {
    try {
        window.localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(clean(prefs)));
    } catch {
        // Without storage the options still apply until the page is reloaded
    }
}

export function applyA11yPrefs(prefs, root = document.documentElement) {
    const cleaned = clean(prefs);
    // 100 % is the size of the theme, so it has no class
    TEXT_SIZES.filter((size) => size !== 100).forEach((size) => {
        root.classList.toggle(`a11y-text-${size}`, size === cleaned.textSize);
    });
    Object.entries(A11Y_CLASSES).forEach(([option, className]) => {
        root.classList.toggle(className, cleaned[option]);
    });
}

// The current options, shared by the panel and by the parts of the app that
// animate with JavaScript (the map and the charts), with useSyncExternalStore
let current = readA11yPrefs();
const listeners = new Set();

export function getA11yPrefs() {
    return current;
}

function show(prefs) {
    current = prefs;
    applyA11yPrefs(current);
    listeners.forEach((listener) => listener());
}

export function setA11yPrefs(prefs) {
    const cleaned = clean(prefs);
    saveA11yPrefs(cleaned);
    show(cleaned);
}

// Another tab of PARKEA changed the options (or cleared the storage, key
// null): this tab follows them, so every open tab shows the same. The browser
// sends this event only to the other tabs, never to the one that saved.
window.addEventListener('storage', (event) => {
    if (event.key === A11Y_STORAGE_KEY || event.key === null) show(readA11yPrefs());
});

export function subscribeToA11yPrefs(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

// True when the animations must stop: the option of the panel, or the reduce
// motion of the system, which the CSS already follows
export function motionStopped(prefs = current) {
    if (prefs.noMotion) return true;
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}
