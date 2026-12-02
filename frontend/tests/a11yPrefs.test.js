import {
    A11Y_STORAGE_KEY,
    DEFAULT_A11Y_PREFS,
    applyA11yPrefs,
    getA11yPrefs,
    motionStopped,
    readA11yPrefs,
    saveA11yPrefs,
    setA11yPrefs,
    subscribeToA11yPrefs,
} from '../src/utils/a11yPrefs';

// #431: the display options of the accessibility panel, saved in this browser
// and applied as classes on <html>


// matchMedia of a system that asks (or not) to reduce motion
const mockMatchMedia = (reduce) =>
    jest.fn((query) => ({
        matches: reduce && query === '(prefers-reduced-motion: reduce)',
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
    }));
const ALL_ON = { textSize: 150, contrast: true, underline: true, spacing: true, noMotion: true, focus: true };
const root = document.documentElement;

beforeEach(() => {
    localStorage.clear();
    root.className = '';
    jest.restoreAllMocks();
});

describe('readA11yPrefs', () => {
    test('with nothing saved, the defaults', () => {
        expect(readA11yPrefs()).toEqual({
            textSize: 100,
            contrast: false,
            underline: false,
            spacing: false,
            noMotion: false,
            focus: false,
        });
    });

    test('the saved options', () => {
        // Arrange
        localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(ALL_ON));

        // Act and Assert
        expect(readA11yPrefs()).toEqual(ALL_ON);
    });

    test.each([115, 130, 150])('the text size %p', (textSize) => {
        localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify({ textSize }));
        expect(readA11yPrefs()).toEqual({ ...DEFAULT_A11Y_PREFS, textSize });
    });

    test('an unknown value falls back to the default of that option only', () => {
        // Arrange: a size that is not offered, strings instead of true, and an option that does not exist
        localStorage.setItem(
            A11Y_STORAGE_KEY,
            JSON.stringify({ textSize: 200, contrast: 'true', underline: 1, spacing: true, zoom: true }),
        );

        // Act and Assert
        expect(readA11yPrefs()).toEqual({ ...DEFAULT_A11Y_PREFS, spacing: true });
    });

    test.each([
        ['a broken value', '{textSize'],
        ['a number', '7'],
        ['null', 'null'],
        ['a list', '[true]'],
    ])('%s gives the defaults', (name, value) => {
        localStorage.setItem(A11Y_STORAGE_KEY, value);
        expect(readA11yPrefs()).toEqual(DEFAULT_A11Y_PREFS);
    });

    test('without storage (blocked or private mode), the defaults', () => {
        // Arrange
        jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('SecurityError');
        });

        // Act and Assert
        expect(readA11yPrefs()).toEqual(DEFAULT_A11Y_PREFS);
    });
});

describe('saveA11yPrefs', () => {
    test('saves only the known options', () => {
        // Act
        saveA11yPrefs({ ...ALL_ON, zoom: true, textSize: 150 });

        // Assert
        expect(JSON.parse(localStorage.getItem(A11Y_STORAGE_KEY))).toEqual(ALL_ON);
    });

    test('without storage it does not fail', () => {
        jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError');
        });
        expect(() => saveA11yPrefs(ALL_ON)).not.toThrow();
    });
});

describe('applyA11yPrefs', () => {
    test('every option on puts its class on <html>', () => {
        // Act
        applyA11yPrefs(ALL_ON);

        // Assert
        expect([...root.classList].sort()).toEqual(
            ['a11y-contrast', 'a11y-focus', 'a11y-no-motion', 'a11y-spacing', 'a11y-text-150', 'a11y-underline'].sort(),
        );
    });

    test.each([
        ['contrast', 'a11y-contrast'],
        ['underline', 'a11y-underline'],
        ['spacing', 'a11y-spacing'],
        ['noMotion', 'a11y-no-motion'],
        ['focus', 'a11y-focus'],
    ])('%s alone gives only %s', (option, className) => {
        applyA11yPrefs({ [option]: true });
        expect([...root.classList]).toEqual([className]);
    });

    test.each([
        [100, []],
        [115, ['a11y-text-115']],
        [130, ['a11y-text-130']],
        [150, ['a11y-text-150']],
    ])('the text size %p', (textSize, classes) => {
        applyA11yPrefs({ textSize });
        expect([...root.classList]).toEqual(classes);
    });

    test('with no value it takes every class away, as with the defaults', () => {
        applyA11yPrefs(ALL_ON);
        expect(() => applyA11yPrefs(null)).not.toThrow();
        expect([...root.classList]).toEqual([]);
    });

    test('changing the options takes away the classes of the old ones and keeps the other classes', () => {
        // Arrange
        root.classList.add('dark-mode-of-someone');
        applyA11yPrefs(ALL_ON);

        // Act
        applyA11yPrefs({ textSize: 115, focus: true });

        // Assert
        expect([...root.classList].sort()).toEqual(['a11y-focus', 'a11y-text-115', 'dark-mode-of-someone']);
    });
});

describe('setA11yPrefs', () => {
    afterEach(() => setA11yPrefs(DEFAULT_A11Y_PREFS));

    test('keeps, saves, applies and tells who listens', () => {
        // Arrange
        const listener = jest.fn();
        const stop = subscribeToA11yPrefs(listener);

        // Act
        setA11yPrefs({ ...DEFAULT_A11Y_PREFS, contrast: true });

        // Assert
        expect(getA11yPrefs()).toEqual({ ...DEFAULT_A11Y_PREFS, contrast: true });
        expect(JSON.parse(localStorage.getItem(A11Y_STORAGE_KEY))).toEqual({ ...DEFAULT_A11Y_PREFS, contrast: true });
        expect([...root.classList]).toEqual(['a11y-contrast']);
        expect(listener).toHaveBeenCalledTimes(1);
        stop();
    });

    test('keeps only the known values', () => {
        setA11yPrefs({ textSize: 200, contrast: 'true', focus: true, zoom: true });
        expect(getA11yPrefs()).toEqual({ ...DEFAULT_A11Y_PREFS, focus: true });
    });

    test('a listener that stopped is not told', () => {
        const listener = jest.fn();
        subscribeToA11yPrefs(listener)();
        setA11yPrefs(ALL_ON);
        expect(listener).not.toHaveBeenCalled();
    });
});

describe('another tab', () => {
    afterEach(() => setA11yPrefs(DEFAULT_A11Y_PREFS));

    // What the browser sends to this tab when another one changes the storage
    const otherTabSaved = (key) => window.dispatchEvent(new StorageEvent('storage', { key }));

    test('that saves new options: this tab takes them, applies them and tells who listens', () => {
        // Arrange
        const listener = jest.fn();
        const stop = subscribeToA11yPrefs(listener);
        localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify({ ...DEFAULT_A11Y_PREFS, textSize: 130, focus: true }));

        // Act
        otherTabSaved(A11Y_STORAGE_KEY);

        // Assert
        expect(getA11yPrefs()).toEqual({ ...DEFAULT_A11Y_PREFS, textSize: 130, focus: true });
        expect([...root.classList].sort()).toEqual(['a11y-focus', 'a11y-text-130']);
        expect(listener).toHaveBeenCalledTimes(1);
        stop();
    });

    test('that clears the storage: this tab goes back to the defaults', () => {
        // Arrange
        setA11yPrefs(ALL_ON);
        localStorage.clear();

        // Act
        otherTabSaved(null);

        // Assert
        expect(getA11yPrefs()).toEqual(DEFAULT_A11Y_PREFS);
        expect([...root.classList]).toEqual([]);
    });

    test('that changes something else (the session) changes nothing here', () => {
        // Arrange
        setA11yPrefs({ ...DEFAULT_A11Y_PREFS, contrast: true });
        const listener = jest.fn();
        const stop = subscribeToA11yPrefs(listener);
        localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(ALL_ON));

        // Act
        otherTabSaved('token');

        // Assert
        expect(getA11yPrefs()).toEqual({ ...DEFAULT_A11Y_PREFS, contrast: true });
        expect([...root.classList]).toEqual(['a11y-contrast']);
        expect(listener).not.toHaveBeenCalled();
        stop();
    });
});

describe('motionStopped', () => {
    const reduce = (matches) => {
        window.matchMedia = mockMatchMedia(matches);
    };

    afterEach(() => {
        delete window.matchMedia;
    });

    test('with the option of the panel', () => {
        reduce(false);
        expect(motionStopped({ ...DEFAULT_A11Y_PREFS, noMotion: true })).toBe(true);
    });

    test('with the reduce motion of the system', () => {
        reduce(true);
        expect(motionStopped(DEFAULT_A11Y_PREFS)).toBe(true);
    });

    test('with neither, the animations run', () => {
        reduce(false);
        expect(motionStopped(DEFAULT_A11Y_PREFS)).toBe(false);
    });

    test('a browser without matchMedia runs them', () => {
        expect(motionStopped(DEFAULT_A11Y_PREFS)).toBe(false);
    });
});
