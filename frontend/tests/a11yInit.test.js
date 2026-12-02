import fs from 'fs';
import path from 'path';
import { A11Y_STORAGE_KEY, applyA11yPrefs } from '../src/utils/a11yPrefs';

// #431: public/a11y-init.js puts the classes of the saved options on <html>
// before React renders. It is a separate file (the CSP does not allow inline
// scripts), so it must give exactly the classes of applyA11yPrefs.

// A file of the frontend folder, found from this test (like tailwindClasses.test.js)
const read = (file) => fs.readFileSync(path.join(path.dirname(expect.getState().testPath), '..', file), 'utf8');
const root = document.documentElement;

// Runs the file as the browser does, and gives the classes it put
function runScript() {
    root.className = '';
    new Function(read('public/a11y-init.js'))();
    return [...root.classList].sort();
}

// The classes applyA11yPrefs puts for the same value
function classesOf(value) {
    root.className = '';
    applyA11yPrefs(value);
    return [...root.classList].sort();
}

beforeEach(() => {
    localStorage.clear();
    jest.restoreAllMocks();
});

const CASES = [
    ['everything on', { textSize: 150, contrast: true, underline: true, spacing: true, noMotion: true, focus: true }],
    ['115 %', { textSize: 115 }],
    ['130 % and the spacing', { textSize: 130, spacing: true }],
    ['the contrast only', { contrast: true }],
    ['the underline only', { underline: true }],
    ['the animations only', { noMotion: true }],
    ['the focus only', { focus: true }],
    ['100 %', { textSize: 100 }],
    ['an unknown size and strings', { textSize: 120, contrast: 'true', focus: 1 }],
    ['everything off', {}],
];

test.each(CASES)('%s: the same classes as applyA11yPrefs', (name, value) => {
    // Arrange
    localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(value));

    // Act and Assert
    expect(runScript()).toEqual(classesOf(value));
});

test('everything on gives the six classes', () => {
    localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(CASES[0][1]));
    expect(runScript()).toEqual(['a11y-contrast', 'a11y-focus', 'a11y-no-motion', 'a11y-spacing', 'a11y-text-150', 'a11y-underline']);
});

test.each([
    ['nothing saved', null],
    ['a broken value', '{textSize'],
    ['null', 'null'],
    ['a number', '5'],
])('%s puts no class and does not fail', (name, value) => {
    if (value !== null) localStorage.setItem(A11Y_STORAGE_KEY, value);
    expect(runScript()).toEqual([]);
});

test('without storage it puts no class and does not fail', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('SecurityError');
    });
    expect(runScript()).toEqual([]);
});

test('index.html loads it before the app, as a file', () => {
    const html = read('index.html');
    const init = html.indexOf('<script src="/a11y-init.js"></script>');
    expect(init).toBeGreaterThan(-1);
    expect(init).toBeLessThan(html.indexOf('<script type="module" src="/src/main.jsx"></script>'));
    expect(init).toBeLessThan(html.indexOf('</head>'));
});
