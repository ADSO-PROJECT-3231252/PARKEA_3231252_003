import fs from 'fs';
import path from 'path';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Footer from '../src/components/Footer';
import { AuthProvider } from '../src/context/AuthContext';
import { releaseName } from '../src/utils/appVersion';

// #508: the footer shows the release of the site, so after a deploy anyone can
// tell which one is live. The files are read here on their own, apart from the
// import of the footer, so the test fails as soon as the footer and
// package.json say different things.

// A file of the frontend folder, found from this test (like a11yInit.test.js)
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(path.dirname(expect.getState().testPath), '..', file), 'utf8'));
const { version } = readJson('package.json');
// The name of the release written out here, apart from releaseName: "0.5.0" is
// "v0.5" and "0.5.1" is "v0.5.1"
const [major, minor, patch] = version.split('.');
const RELEASE = patch === '0' ? `v${major}.${minor}` : `v${version}`;

// The text of an element without the parts that match a selector: without
// .sr-only it is what the eye sees, and without aria-hidden what a screen
// reader hears
function textWithout(element, selector) {
    const copy = element.cloneNode(true);
    copy.querySelectorAll(selector).forEach((part) => part.remove());
    return copy.textContent.replace(/\s+/g, ' ').trim();
}

const USER = { id: 'user-1', fullName: 'Laura Gómez', email: 'laura@example.com', role: 'user', session: 'user', termsAccepted: true };
const ADMIN = { id: 'admin-1', fullName: 'Administrador PARKEA', email: 'admin@example.com', role: 'admin', session: 'admin', termsAccepted: true };

function renderFooter(user) {
    if (user) {
        localStorage.setItem('token', 'a-token');
        localStorage.setItem('user', JSON.stringify(user));
    }
    render(
        <MemoryRouter>
            <AuthProvider>
                <Footer />
            </AuthProvider>
        </MemoryRouter>,
    );
}

afterEach(() => localStorage.clear());

describe('The release in the footer (#508)', () => {
    test.each([['a visitor', null], ['a user', USER], ['an administrator', ADMIN]])(
        '%s sees and hears the release of package.json on the line of the copyright',
        (_who, user) => {
            // Act
            renderFooter(user);

            // Assert
            const copyright = screen.getByText(/^PARKEA ©/);
            const year = new Date().getFullYear();
            expect(textWithout(copyright, '.sr-only')).toBe(`PARKEA © ${year}·${RELEASE}`);
            expect(textWithout(copyright, '[aria-hidden="true"]')).toBe(`PARKEA © ${year} versión ${RELEASE}`);
        },
    );

    test('the dot before the release is not read by screen readers', () => {
        // Act
        renderFooter(null);

        // Assert
        const copyright = screen.getByText(/^PARKEA ©/);
        expect(within(copyright).getByText('·')).toHaveAttribute('aria-hidden', 'true');
    });

    test('the word "versión" before the release is only for screen readers, with a space on each side', () => {
        // Act
        renderFooter(null);

        // Assert
        const word = within(screen.getByText(/^PARKEA ©/)).getByText('versión');
        expect(word).toHaveClass('sr-only');
        expect(word.textContent).toBe(' versión ');
    });

    test('below 360 px the sides of the footer are narrower, so a release such as v0.5.1 fits with a bigger text', () => {
        // Act
        renderFooter(null);

        // Assert: jsdom does not lay out the page, so the rule is checked by its classes
        const box = screen.getByText(/^PARKEA ©/).closest('p').parentElement;
        expect(box).toHaveClass('px-4', 'max-[360px]:px-2', 'sm:px-6');
    });
});

describe('Footer separators (#541)', () => {
    test.each([['a visitor', null], ['an administrator', ADMIN]])(
        'the dots for %s depend on the space available at the current text size and spacing',
        (_who, user) => {
            // Arrange
            const year = new Date().getFullYear();

            // Act
            renderFooter(user);
            const copyright = screen.getByText(/^PARKEA ©/);
            const row = copyright.closest('p');
            const dots = within(row).getAllByText('·').filter((dot) => !copyright.contains(dot));

            // Assert
            expect(row).toHaveClass('@container', 'w-full', 'lg:flex-1', 'md:flex-wrap');
            expect(dots).toHaveLength(3);
            for (const dot of dots) {
                expect(dot).toHaveAttribute('aria-hidden', 'true');
                expect(dot).toHaveClass('hidden', 'md:@min-[99ch]:[html:not(.a11y-spacing)_&]:inline', 'md:@min-[124ch]:inline');
            }
            expect(textWithout(row, '[aria-hidden="true"]')).not.toContain('·');
            expect(textWithout(copyright, '[aria-hidden="true"]')).toBe(`PARKEA © ${year} versión ${RELEASE}`);
        },
    );
});

describe('releaseName (#508)', () => {
    test.each([
        ['0.5.0', 'v0.5'],
        ['0.5.1', 'v0.5.1'],
        ['0.5.10', 'v0.5.10'],
        ['0.10.0', 'v0.10'],
        ['1.0.0', 'v1.0'],
        ['1.0.5', 'v1.0.5'],
        ['1.20.0', 'v1.20'],
    ])('names the version %s as %s, like the tag of its release', (fullVersion, name) => {
        expect(releaseName(fullVersion)).toBe(name);
    });
});

describe('The version of the frontend (#508)', () => {
    test('has the form of a release, such as 0.5.0', () => {
        expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    });

    test('is the same in package-lock.json', () => {
        // Arrange
        const lock = readJson('package-lock.json');

        // Assert
        expect([lock.version, lock.packages[''].version]).toEqual([version, version]);
    });
});
