// #431: puts on <html> the classes of the display options saved by the
// accessibility panel, before React renders, so the page never shows first
// without them. It is a file and not a script inside index.html because the
// CSP of server.cjs only allows scripts of the same site (script-src 'self').
// It must give the same classes as applyA11yPrefs in src/utils/a11yPrefs.js
// (tests/a11yInit.test.js checks it).
(function () {
    var CLASSES = {
        contrast: 'a11y-contrast',
        underline: 'a11y-underline',
        spacing: 'a11y-spacing',
        noMotion: 'a11y-no-motion',
        focus: 'a11y-focus',
    };
    var TEXT_SIZES = [115, 130, 150];
    try {
        // Nothing saved gives null, and reading an option of null throws, so
        // it ends in the catch below like a broken value
        var saved = JSON.parse(window.localStorage.getItem('parkea-a11y'));
        var root = document.documentElement;
        if (TEXT_SIZES.indexOf(saved.textSize) !== -1) root.classList.add('a11y-text-' + saved.textSize);
        Object.keys(CLASSES).forEach(function (option) {
            if (saved[option] === true) root.classList.add(CLASSES[option]);
        });
    } catch {
        // No storage (blocked or private mode) or a broken value: the defaults
    }
})();
