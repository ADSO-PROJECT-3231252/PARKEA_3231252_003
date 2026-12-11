import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { homeOf, sessionView } from '../utils/sessionKind';

// #316: a screen of users that also visitors can open, like the zones list. An
// administrator does not reserve, so it goes to its own version of the screen.
// #482: a zone administrator in an administrator session goes to "Mi
// parqueadero"; in a user session it reserves like any user.
export default function NotForAdminRoute({ children, adminPath }) {
    const { user, loading } = useAuth();

    if (loading) return null;

    const view = sessionView(user);
    if (view === 'admin') return <Navigate to={adminPath} replace />;
    if (view === 'zoneAdmin') return <Navigate to={homeOf(user)} replace />;

    return children;
}
