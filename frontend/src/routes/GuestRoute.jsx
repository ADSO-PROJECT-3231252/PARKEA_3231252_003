import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { canSignInAs, homeOf, sessionOf } from '../utils/sessionKind';

// The screens of visitors: a signed-in account goes to its start. `session`
// marks a login (#482): an account can still open the login of the other
// kind of session when its role signs in there, as a zone administrator
// going from its user session to "Mi parqueadero". Signing in there replaces
// the session it has.
export default function GuestRoute({ session }) {
    const { user, loading } = useAuth();

    if (loading) return null;

    if (user) {
        const switchesSession = session && session !== sessionOf(user) && canSignInAs(user, session);
        if (!switchesSession) return <Navigate to={homeOf(user)} replace />;
    }

    return <Outlet />;
}
