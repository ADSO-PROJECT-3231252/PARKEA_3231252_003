import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Footer from '../src/components/Footer';
import { AuthProvider } from '../src/context/AuthContext';

// #508: the footer must take its release from package.json, never from a copy
// written by hand that would stay old after the next release. Here
// package.json says a version that no release has had.
jest.mock('../package.json', () => ({ version: '9.8.0' }));

test('the footer follows the version written in package.json (#508)', () => {
    // Act
    render(
        <MemoryRouter>
            <AuthProvider>
                <Footer />
            </AuthProvider>
        </MemoryRouter>,
    );

    // Assert
    expect(screen.getByText(/^PARKEA ©/).textContent).toBe(`PARKEA © ${new Date().getFullYear()}· versión v9.8`);
});
