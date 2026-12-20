import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Header from '../src/components/Header';
import { AuthProvider } from '../src/context/AuthContext';

// The first render, before AuthProvider reads the saved session, can be given
// here; every other test uses the real useAuth
let mockAuth = null;
jest.mock('../src/hooks/useAuth', () => {
    const actual = jest.requireActual('../src/hooks/useAuth');
    return { ...actual, useAuth: () => mockAuth ?? actual.useAuth() };
});

// #507: for visitors and administrator sessions the Header shows the mark
// (logo-mark.webp) below 400px and the full logo (logo.webp) from 400px. One
// <picture> lets the browser download only the one it shows. In the tests
// every imported image is this name (tests/mocks/file.js).
const IMAGE = 'test-file-stub';

const ADMIN = { id: 'admin-1', fullName: 'Administrador PARKEA', role: 'admin', session: 'admin' };
const ZONE_ADMIN = { id: 'zone-admin-1', fullName: 'Pedro Ruiz', role: 'zone_admin', session: 'admin' };
const USER = { id: 'user-1', fullName: 'Laura Gómez', role: 'user', session: 'user' };

function renderHeaderOf(user) {
    if (user) {
        localStorage.setItem('token', 'test-token');
        localStorage.setItem('user', JSON.stringify(user));
    }
    return render(<MemoryRouter><AuthProvider><Header /></AuthProvider></MemoryRouter>);
}

const logosOf = (container) => container.querySelectorAll('header img[alt="PARKEA"]');

describe('The header logo is downloaded only once (#507)', () => {
    beforeEach(() => {
        localStorage.clear();
        mockAuth = null;
    });

    test.each([
        ['a visitor', null],
        ['the super admin', ADMIN],
        ['a zone administrator in an administrator session', ZONE_ADMIN],
    ])('for %s, one <img> with the mark and a <source> with the full logo from 400px', (_who, user) => {
        // Act
        const { container } = renderHeaderOf(user);

        // Assert: a single logo, so the browser cannot download both
        const logos = logosOf(container);
        expect(logos).toHaveLength(1);
        const picture = logos[0].closest('picture');
        expect(picture).not.toBeNull();
        const sources = picture.querySelectorAll('source');
        expect(sources).toHaveLength(1);
        expect(sources[0]).toHaveAttribute('media', '(min-width: 400px)');
        expect(sources[0]).toHaveAttribute('srcset', IMAGE);
        expect(logos[0]).toHaveAttribute('src', IMAGE);
    });

    test('the media of the source and the classes of the <img> change at the same width', () => {
        // Act
        const { container } = renderHeaderOf(null);

        // Assert: square mark below 400px, the full logo (its own width) from 400px, taller from sm
        const [logo] = logosOf(container);
        expect([...logo.classList]).toEqual(['h-10', 'w-10', 'min-[400px]:w-auto', 'sm:h-15']);
        expect(logo.closest('picture')).toHaveClass('contents');
        expect(logo.closest('picture').querySelector('source')).toHaveClass('hidden');
    });

    test('while the saved session is read, the header asks for no logo', () => {
        // Arrange: in its first render a user session would ask for the mark of
        // a visitor, which it then hides
        mockAuth = { user: null, loading: true, logoutUser: jest.fn() };

        // Act
        const { container } = render(<MemoryRouter><Header /></MemoryRouter>);

        // Assert
        expect(logosOf(container)).toHaveLength(0);
        expect(container.querySelector('picture')).toBeNull();
    });

    test('a user session keeps its single full logo, without a <picture>', () => {
        // Act
        const { container } = renderHeaderOf(USER);

        // Assert
        const logos = logosOf(container);
        expect(logos).toHaveLength(1);
        expect(logos[0].closest('picture')).toBeNull();
        expect([...logos[0].classList]).toEqual(['h-10', 'w-auto', 'sm:h-15']);
    });
});
