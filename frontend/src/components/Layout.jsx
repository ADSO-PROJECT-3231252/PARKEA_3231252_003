import { Outlet, useLocation } from 'react-router-dom';
import Header from './Header';
import Footer from './Footer';
import TermsGate from './TermsGate';
import TermsCheck from './TermsCheck';
import { useAuth } from '../hooks/useAuth';

// The homes have their own motion (#330, Home.jsx)
const HOMES = ['/', '/admin/dashboard'];

export default function Layout() {
    const { user } = useAuth();
    const { pathname } = useLocation();
    return (
        <div className="flex min-h-screen flex-col">
            {/* #311 (WCAG 2.4.1): the first thing the Tab key reaches. It is only
                seen while it has the focus. */}
            <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-60 focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:text-label focus:text-parkea-700 focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-parkea-600"
            >
                Saltar al contenido
            </a>
            <Header />
            {/* tabIndex -1: the link above can put the focus here */}
            <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
                {/* #376: an account without the current terms sees them in place
                    of the page; a session saved before the terms asks first
                    (TermsCheck). The key starts them again for another account. */}
                {/* #529: the screen rises once when it opens. The key is the
                    address without its query, so another screen plays it
                    again, while a reload of the data, a field, a filter in
                    the query or a message cleared from the history do not. */}
                <div
                    key={pathname}
                    data-screen
                    className={`relative top-0 ${HOMES.includes(pathname) ? '' : 'motion-safe:animate-screen-in'}`}
                >
                    {user && user.termsAccepted === false && <TermsGate key={user.id} />}
                    {user && user.termsAccepted === undefined && <TermsCheck key={user.id} />}
                    {(!user || user.termsAccepted === true) && <Outlet />}
                </div>
            </main>
            <footer>
                <Footer />
            </footer>
        </div>
    );
}
