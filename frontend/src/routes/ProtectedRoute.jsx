import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { getProfile } from '../services/userService';
import { endSession } from '../services/api';
import { canSignInAs, homeOf, loginOf, sessionOf, sessionView } from '../utils/sessionKind';

// #482: the role that each screen of an administrator session needs
const ROLE_OF_VIEW = {
    admin: 'admin',
    zoneAdmin: 'zone_admin',
};

// `view` is who the screen is for (see utils/sessionKind.js): 'user' for the
// screens of a user session, 'admin' for the admin panel and 'zoneAdmin' for
// "Mi parqueadero". Without it, any signed-in account can open the screen.
export default function ProtectedRoute({ children, view }) {
    const { user, loading } = useAuth();
    const location = useLocation();
    const currentView = sessionView(user);
    const roleToCheck = currentView === view ? ROLE_OF_VIEW[view] : undefined;

    // DEF-010: the role saved in the browser can be out of date if another admin
    // removed it. Screens like "Inicio" or "Crear zona" make no admin request, so
    // the api.js interceptor never sees FORBIDDEN_ROLE there. Each screen of an
    // administrator session reads the current role from the backend and ends
    // the session if it changed.
    useEffect(() => {
        if (!roleToCheck) return undefined;
        let active = true;
        getProfile()
            .then(({ data }) => {
                if (active && data.user?.role !== roleToCheck) endSession('roleChanged');
            })
            // Session errors are already handled by the api.js interceptor; a network
            // error here must not sign the admin out.
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [roleToCheck, location.pathname]);

    if (loading) return null;

    const from = location.pathname + location.search;
    // #482: the session the screen needs, to send each one to its own login
    const neededSession = view === 'admin' || view === 'zoneAdmin' ? 'admin' : 'user';

    if (!user) {
        return <Navigate to={loginOf(neededSession)} state={{ from }} replace />;
    }

    if (view && currentView !== view) {
        // #482: an account that sees this screen with the other login goes to
        // that login, and then back here: a zone administrator in a user
        // session on "Mi parqueadero", or in an administrator session on
        // "Mis reservas"
        const otherLoginOpensIt =
            sessionOf(user) !== neededSession &&
            canSignInAs(user, neededSession) &&
            sessionView({ ...user, session: neededSession }) === view;
        if (otherLoginOpensIt) {
            return <Navigate to={loginOf(neededSession)} state={{ from, email: user.email }} replace />;
        }
        // #316: a screen that no login opens for this account sends it to its
        // own start: an administrator on "Mis vehículos" goes to its
        // dashboard, and a user on an admin screen to the home page
        return <Navigate to={homeOf(user)} replace />;
    }

    return children;
}
