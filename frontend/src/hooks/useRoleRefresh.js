import { useEffect, useRef } from 'react';
import { useAuth } from './useAuth';
import { getProfile } from '../services/userService';
import { sessionOf } from '../utils/sessionKind';

// #482: the role of an account can change while it has a user session open,
// for example when its request to be a zone administrator is approved. When
// the tab comes back to the front, the role is read again from the API
// (GET /users/me), so the user menu shows "Mi parqueadero" without signing
// in again. The kind of session does not change: it is the one of the token.
export function useRoleRefresh() {
    const { user, updateUser } = useAuth();
    const accountId = user && sessionOf(user) === 'user' ? user.id : null;

    // The answer arrives later: it is compared with the account of then
    const latest = useRef({ user, updateUser });
    useEffect(() => {
        latest.current = { user, updateUser };
    });

    useEffect(() => {
        if (!accountId) return undefined;
        let active = true;
        let waiting = false;

        function handleVisibilityChange() {
            if (document.visibilityState !== 'visible' || waiting) return;
            waiting = true;
            getProfile()
                .then(({ data }) => {
                    const current = latest.current.user;
                    const role = data.user?.role;
                    // Another tab may have signed in with another account meanwhile
                    if (!active || current?.id !== accountId || data.user?.id !== accountId) return;
                    if (typeof role !== 'string' || role === '' || role === current.role) return;
                    // The session is saved with it, so a session saved before
                    // #481 stays a user session whatever the new role is
                    latest.current.updateUser({ role, session: sessionOf(current) });
                })
                // Session errors are handled by the api.js interceptor; without a
                // connection the role stays as it was until the next time
                .catch(() => {})
                .finally(() => {
                    waiting = false;
                });
        }

        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            active = false;
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [accountId]);
}
