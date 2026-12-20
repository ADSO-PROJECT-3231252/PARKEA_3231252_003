/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import postcss from 'postcss';

// #431: jsdom does not apply the CSS, so this reads src/index.css and checks
// every rule of the accessibility panel: the text sizes of the theme, and the
// classes the panel puts on <html>, outside every cascade layer so they win
// over the utilities of Tailwind.

let css;
beforeAll(() => {
    const file = path.join(path.dirname(expect.getState().testPath), '..', 'src', 'index.css');
    css = postcss.parse(fs.readFileSync(file, 'utf8'));
});

// The declarations of a rule outside every layer, by its exact selector; with
// a media query, the rule inside that @media outside every layer
function rule(selector, media) {
    const parent = media === undefined ? css : css.nodes.find((node) => node.type === 'atrule' && ['media', 'container'].includes(node.name) && node.params === media);
    const found = parent.nodes.filter((node) => node.type === 'rule' && node.selector.replace(/\s+/g, ' ') === selector);
    expect(found).toHaveLength(1);
    return Object.fromEntries(found[0].nodes.map((decl) => [decl.prop, `${decl.value}${decl.important ? ' !important' : ''}`]));
}

test('the nine text sizes of the theme are multiplied by the size of the panel', () => {
    // Arrange
    const theme = css.nodes.find((node) => node.type === 'atrule' && node.name === 'theme');
    const sizes = Object.fromEntries(
        theme.nodes.filter((decl) => decl.type === 'decl' && /^--text-[a-z]+(?:-sm)?$/.test(decl.prop)).map((decl) => [decl.prop, decl.value]),
    );

    // Assert
    expect(sizes).toEqual({
        '--text-hero': 'calc(4rem * var(--a11y-text-scale, 1))',
        '--text-hero-sm': 'calc(3.25rem * var(--a11y-text-scale, 1))',
        '--text-display': 'calc(2.125rem * var(--a11y-text-scale, 1))',
        '--text-title': 'calc(1.5rem * var(--a11y-text-scale, 1))',
        '--text-subtitle': 'calc(1.125rem * var(--a11y-text-scale, 1))',
        '--text-subtitle-sm': 'calc(1rem * var(--a11y-text-scale, 1))',
        '--text-body': 'calc(0.9375rem * var(--a11y-text-scale, 1))',
        '--text-label': 'calc(0.84375rem * var(--a11y-text-scale, 1))',
        '--text-caption': 'calc(0.78125rem * var(--a11y-text-scale, 1))',
    });
});

test.each([
    ['html.a11y-text-115', '1.15'],
    ['html.a11y-text-130', '1.3'],
    ['html.a11y-text-150', '1.5'],
])('%s multiplies the text by %s', (selector, scale) => {
    expect(rule(selector)).toEqual({ '--a11y-text-scale': scale });
});

const BIGGER = 'html:is(.a11y-text-115, .a11y-text-130, .a11y-text-150, .a11y-spacing)';

test('with a bigger text or more spacing, the text wraps and the words break with a hyphen', () => {
    expect(rule(`${BIGGER} body *`)).toEqual({ 'overflow-wrap': 'anywhere', hyphens: 'auto' });
    expect(rule(`${BIGGER} .whitespace-nowrap`)).toEqual({ 'white-space': 'normal' });
    expect(rule(BIGGER)).toEqual({ 'scroll-padding-top': '10rem' });
});

test('from 1024 px the words break only when they do not fit on a line, and the titles keep the hyphen', () => {
    // Arrange
    const wide = '(width >= 64rem)';

    // Assert
    expect(rule(`${BIGGER} body *`, wide)).toEqual({ 'overflow-wrap': 'break-word', hyphens: 'manual' });
    expect(rule(`${BIGGER} :is(h1, h2)`, wide)).toEqual({ 'overflow-wrap': 'anywhere', hyphens: 'auto' });
});

test('between 768 and 1023 px a bigger text or more spacing shows the menu of a phone in the header', () => {
    // Arrange
    const tablet = '(48rem <= width < 64rem)';

    // Assert
    expect(rule(`${BIGGER} [data-header-nav]`, tablet)).toEqual({ display: 'none' });
    expect(rule(`${BIGGER} [data-header-menu-button]`, tablet)).toEqual({ display: 'flex' });
    expect(rule(`${BIGGER} [data-header-mobile-nav]`, tablet)).toEqual({ display: 'block' });
});

test('between 1024 and 1087 px, 150 % with more spacing still shows the menu of a phone', () => {
    // Arrange
    const narrowDesktop = '(64rem <= width < 68rem)';
    const both = 'html.a11y-text-150.a11y-spacing';

    // Assert
    expect(rule(`${both} [data-header-nav]`, narrowDesktop)).toEqual({ display: 'none' });
    expect(rule(`${both} [data-header-menu-button]`, narrowDesktop)).toEqual({ display: 'flex' });
    expect(rule(`${both} [data-header-mobile-nav]`, narrowDesktop)).toEqual({ display: 'block' });
});

test('the super admin uses the mobile menu while Barlow loads between 1024 and 1087 px (#506)', () => {
    // Arrange
    const narrowDesktop = '(64rem <= width < 68rem)';
    const admin = 'html:not(.header-font-ready) [data-admin-header]';

    // Act
    const media = css.nodes.filter((node) =>
        node.type === 'atrule' && node.params === narrowDesktop,
    );

    // Assert
    expect(media).toHaveLength(1);
    expect(rule(`${admin} [data-header-nav]`, narrowDesktop)).toEqual({ display: 'none' });
    expect(rule(`${admin} [data-header-menu-button]`, narrowDesktop)).toEqual({ display: 'flex' });
    expect(rule(`${admin} [data-header-mobile-nav]`, narrowDesktop)).toEqual({ display: 'block' });
});

test('with a fallback font, 150 % and more spacing keep the menu of a phone of the super admin up to 1407 px (#506)', () => {
    // Arrange
    const wide = '(85rem <= width < 88rem)';
    const admin = 'html.a11y-text-150.a11y-spacing:not(.header-font-ready) [data-admin-header]';

    // Act
    const media = css.nodes.filter((node) => node.type === 'atrule' && node.params === wide);

    // Assert
    expect(media).toHaveLength(1);
    expect(rule(`${admin} [data-header-nav]`, wide)).toEqual({ display: 'none' });
    expect(rule(`${admin} [data-header-menu-button]`, wide)).toEqual({ display: 'flex' });
    expect(rule(`${admin} [data-header-mobile-nav]`, wide)).toEqual({ display: 'block' });
});

// HU-37 #493: the six links belong only to the super admin.
test.each([
    ['(48rem <= width < 64rem)', '[data-admin-header]', 6],
    ['(64rem <= width < 85rem)', `${BIGGER} [data-admin-header]`, 3],
])('the super admin uses the mobile menu at %s', (range, admin, expectedCount) => {
    // Arrange
    const media = css.nodes.filter((node) => node.type === 'atrule' && node.params === range);

    // Act
    const selectors = media.flatMap((block) => block.nodes.filter((node) => node.type === 'rule'));

    // Assert
    expect(media).toHaveLength(1);
    expect(selectors).toHaveLength(expectedCount);
    expect(rule(`${admin} [data-header-nav]`, range)).toEqual({ display: 'none' });
    expect(rule(`${admin} [data-header-menu-button]`, range)).toEqual({ display: 'flex' });
    expect(rule(`${admin} [data-header-mobile-nav]`, range)).toEqual({ display: 'block' });
    expect(selectors.filter((node) => node.selector.startsWith(admin))).toHaveLength(3);
});

test('with a bigger text or more spacing, the rate of a vehicle type goes under its name below 32rem, and breaks inside if it does not fit (#465)', () => {
    // Arrange
    const narrow = '(width < 32rem)';

    // Assert
    expect(rule(`${BIGGER} [data-type-spots]`, narrow)).toEqual({ 'grid-template-columns': 'auto 1fr' });
    expect(rule(`${BIGGER} [data-type-rate]`, narrow)).toEqual({ 'grid-column': 'span 2 / span 2', 'padding-left': '1.25rem', 'text-align': 'left', 'overflow-wrap': 'anywhere' });
});

test('with a bigger text or more spacing, below 15rem each datum of a vehicle type goes on its own line (#465)', () => {
    // Arrange
    const narrowest = '(width < 15rem)';
    const containers = css.nodes.filter((node) => node.type === 'atrule' && node.name === 'container').map((node) => node.params);

    // Assert: after the rule of 32rem, so the one column wins below 15rem; the
    // column never grows with its content
    expect(rule(`${BIGGER} [data-type-spots]`, narrowest)).toEqual({ 'grid-template-columns': 'minmax(0, 1fr)' });
    expect(rule(`${BIGGER} [data-type-spots] > li > :not(:first-child)`, narrowest)).toEqual({ 'grid-column': 'auto', 'padding-left': '1.25rem', 'text-align': 'left' });
    expect(containers).toEqual(['(width < 32rem)', narrowest, '(width < 40rem)']);
});

test('with a bigger text or more spacing, the data of a vehicle card take columns of 10em, and the description the whole row (#465)', () => {
    expect(rule(`${BIGGER} [data-vehicle-details]`)).toEqual({ 'grid-template-columns': 'repeat(auto-fit, minmax(min(100%, 10em), 1fr))' });
    expect(rule(`${BIGGER} [data-vehicle-details] > *`)).toEqual({ 'grid-column': 'auto', 'grid-row': 'auto' });
    expect(rule(`${BIGGER} [data-vehicle-details] > [data-vehicle-description]`)).toEqual({ 'grid-column': '1 / -1' });
});

test('with a bigger text or more spacing, the tag on the top border of a vehicle card goes in the flow, where it was (#465)', () => {
    expect(rule(`${BIGGER} [data-vehicle-tag]`)).toEqual({ position: 'static', width: 'fit-content', margin: '-2.75rem -1.5rem 0.5rem -0.5rem' });
});

test('with a bigger text or more spacing, the data of a vehicle are not split with a hyphen on any screen (#465)', () => {
    expect(rule(`${BIGGER} :is([data-whole-words], [data-whole-words] *)`)).toEqual({ hyphens: 'manual' });
});

test('with a bigger text or more spacing, the data of a card of "Mis reservas" take columns of 10em (#465)', () => {
    expect(rule(`${BIGGER} [data-reservation-details]`)).toEqual({ 'grid-template-columns': 'repeat(auto-fit, minmax(min(100%, 10em), 1fr))' });
});

test('with a bigger text or more spacing, the rows of "Detalles de la reserva" use one column below 40rem (#551)', () => {
    expect(rule(`${BIGGER} [data-reservation-rows]`, '(width < 40rem)')).toEqual({ 'grid-template-columns': 'minmax(0, 1fr)' });
});

test('below 1024 px the buttons of a vehicle card go one under the other before a word breaks (#465)', () => {
    // Arrange
    const narrow = '(width < 64rem)';

    // Assert
    expect(rule(`${BIGGER} [data-vehicle-actions]`, narrow)).toEqual({ 'flex-wrap': 'wrap' });
    expect(rule(`${BIGGER} [data-vehicle-actions] > *`, narrow)).toEqual({ 'overflow-wrap': 'break-word', hyphens: 'manual' });
});

test('the high contrast darkens the secondary text, the borders and the dividers', () => {
    expect(rule('html.a11y-contrast')).toEqual({
        '--color-neutral-400': '#545B58',
        '--color-neutral-500': '#3D4441',
        '--color-neutral-600': '#272C2A',
        '--color-neutral-700': '#272C2A',
    });
    expect(
        rule(
            'html.a11y-contrast :is(.border-neutral-100, .border-neutral-200, .border-neutral-300), html.a11y-contrast :is(.divide-neutral-100, .divide-neutral-200) > *',
        ),
    ).toEqual({ 'border-color': 'var(--color-neutral-500)' });
    expect(rule('html.a11y-contrast :is(.h-px, .w-px).bg-neutral-200')).toEqual({ 'background-color': 'var(--color-neutral-500)' });
});

test('the links are underlined with the option and with the high contrast', () => {
    expect(rule('html:is(.a11y-underline, .a11y-contrast) a')).toEqual({
        'text-decoration-line': 'underline',
        'text-underline-offset': '0.15em',
    });
});

test('the spacing is the one of WCAG 1.4.12, and not inside the map', () => {
    expect(rule('html.a11y-spacing body *:not(.leaflet-container *)')).toEqual({
        'line-height': '1.5',
        'letter-spacing': '0.12em',
        'word-spacing': '0.16em',
    });
});

test('the animations stop as with the reduce motion of the system, and the cards of Reveal show at once', () => {
    expect(rule('html.a11y-no-motion *, html.a11y-no-motion *::before, html.a11y-no-motion *::after')).toEqual({
        'animation-duration': '0.01ms !important',
        'animation-iteration-count': '1 !important',
        'transition-duration': '0.01ms !important',
        'scroll-behavior': 'auto !important',
    });
    expect(rule('html.a11y-no-motion .motion-safe\\:opacity-0')).toEqual({ opacity: '1' });
});

test('with a bigger text or more spacing, below 26rem the vehicle forms use less padding, hide the round icons of their fields and keep the list of brands inside the form (#496)', () => {
    // Arrange
    const narrow = '(width < 26rem)';

    // Assert
    expect(rule(`${BIGGER} [data-vehicle-form]`, narrow)).toEqual({ padding: '1.5rem' });
    expect(rule(`${BIGGER} [data-vehicle-form] [data-field-row-icon]`, narrow)).toEqual({ display: 'none' });
    expect(rule(`${BIGGER} [data-vehicle-form] [data-brand-list]`, narrow)).toEqual({
        left: '-1rem',
        right: '-1rem',
    });
});

test('the stronger focus is a thick dark outline with a white edge', () => {
    expect(rule('html.a11y-focus :focus-visible')).toEqual({
        outline: '3px solid var(--color-neutral-900)',
        'outline-offset': '2px',
        'box-shadow': '0 0 0 5px #ffffff',
    });
});

test('larger text or more spacing gives the zone options and days room below 30rem (#532)', () => {
    // Arrange
    const narrow = '(width < 30rem)';

    // Assert
    expect(rule(`${BIGGER} [data-zone-options]`, narrow)).toEqual({ 'padding-inline': '0.5rem' });
    expect(rule(`${BIGGER} [data-zone-day]`, narrow)).toEqual({ 'flex-wrap': 'wrap' });
});

test('larger text or more spacing lets both groups of zone edit actions wrap in landscape (#532)', () => {
    // Arrange
    const actions = ':is([data-zone-edit-actions], [data-zone-edit-actions] > div)';

    // Assert
    expect(rule(`${BIGGER} ${actions}`, '(40rem <= width < 64rem)')).toEqual({ 'flex-wrap': 'wrap' });
});

test('no rule of the panel is inside a cascade layer', () => {
    const layered = [];
    css.walkRules((node) => {
        // A rule may sit inside a @media or a @container, but never inside a @layer
        let parent = node.parent;
        while (parent.type === 'atrule' && ['media', 'container'].includes(parent.name)) parent = parent.parent;
        if (/a11y-/.test(node.selector) && parent.type !== 'root') layered.push(node.selector);
    });
    expect(layered).toEqual([]);
});
