/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import postcss from 'postcss';

// #529: jsdom does not apply the CSS, so this reads src/index.css and checks
// the motion tokens of the screens, the dialogs, the menus and the messages,
// and the press feedback of the primary buttons.

let css;
let theme;
beforeAll(() => {
    const file = path.join(path.dirname(expect.getState().testPath), '..', 'src', 'index.css');
    css = postcss.parse(fs.readFileSync(file, 'utf8'));
    theme = css.nodes.find((node) => node.type === 'atrule' && node.name === 'theme');
});

const token = (name) => theme.nodes.find((decl) => decl.type === 'decl' && decl.prop === `--animate-${name}`)?.value;

// The declarations of the first frame of a keyframes rule of the theme
function firstFrame(name) {
    const keyframes = theme.nodes.find((node) => node.type === 'atrule' && node.name === 'keyframes' && node.params === name);
    expect(keyframes).toBeDefined();
    expect(keyframes.nodes).toHaveLength(1);
    expect(keyframes.nodes[0].selector).toBe('from');
    return Object.fromEntries(keyframes.nodes[0].nodes.map((decl) => [decl.prop, decl.value]));
}

test.each([
    ['screen-in', 'screen-in 500ms cubic-bezier(0.22, 1, 0.36, 1) backwards'],
    ['dialog-in', 'dialog-in 200ms cubic-bezier(0.22, 1, 0.36, 1) backwards'],
    ['fade-in', 'fade-in 200ms ease-out backwards'],
])('the token %s plays once, in its time, and leaves the element as it is', (name, value) => {
    // backwards and no count: it plays once and, when it ends (at once with
    // "Detener las animaciones"), nothing stays hidden, moved or smaller
    expect(token(name)).toBe(value);
});

test('a screen rises with top, not translate, so the dialogs inside it stay on the screen of the browser', () => {
    expect(firstFrame('screen-in')).toEqual({ opacity: '0', top: '0.75rem' });
});

test('a dialog appears with a short fade and scale, and the rest with a fade only', () => {
    expect(firstFrame('dialog-in')).toEqual({ opacity: '0', scale: '0.96' });
    expect(firstFrame('fade-in')).toEqual({ opacity: '0' });
});

test('the press feedback only shrinks a button that can be pressed, and never with reduced motion or "Detener las animaciones"', () => {
    // Arrange
    const media = css.nodes.filter((node) => node.type === 'atrule' && node.name === 'media' && node.params === '(prefers-reduced-motion: no-preference)');
    const rules = media.flatMap((node) => node.nodes.filter((child) => child.type === 'rule' && /\.press\b/.test(child.selector)));
    const press = css.nodes.find((node) => node.type === 'atrule' && node.name === 'keyframes' && node.params === 'press');

    // Assert
    expect(rules).toHaveLength(1);
    expect(rules[0].selector).toBe('html:not(.a11y-no-motion) .press:active:not(:disabled, [aria-disabled="true"])');
    expect(Object.fromEntries(rules[0].nodes.map((decl) => [decl.prop, decl.value]))).toEqual({ animation: 'press 150ms ease-out forwards' });
    expect(press.nodes.map((frame) => [frame.selector, frame.toString().replace(/\s+/g, ' ')])).toEqual([['to', 'to { scale: 0.97; }']]);
});

test('no other rule uses the press class, so it is never on outside those conditions', () => {
    const outside = [];
    css.walkRules((node) => {
        if (!/\.press\b/.test(node.selector)) return;
        if (node.parent.type !== 'atrule' || node.parent.params !== '(prefers-reduced-motion: no-preference)') outside.push(node.selector);
    });
    expect(outside).toEqual([]);
});
