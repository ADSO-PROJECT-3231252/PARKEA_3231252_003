import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { getProfile } from '../services/userService';

// #376: a session saved before the terms existed does not know whether its
// account accepted them. GET /users/me answers it (it works before accepting),
// so it is asked once, before showing the page: otherwise a page that only
// reads the profile would open without the terms. If the API does not answer,
// the page opens, and its first request that needs the terms brings them
// (TERMS_REQUIRED_EVENT).
export default function TermsCheck() {
    const { user, setTermsAccepted } = useAuth();
    const accountId = user.id;
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let active = true;
        getProfile()
            .then(({ data }) => active && setTermsAccepted(accountId, data.user.termsAccepted === true))
            .catch(() => active && setFailed(true));
        return () => {
            active = false;
        };
        // setTermsAccepted is a new function on every render of AuthProvider
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [accountId]);

    if (failed) return <Outlet />;
    return (
        <p role="status" className="flex min-h-[60vh] items-center justify-center text-body text-neutral-600">
            Cargando…
        </p>
    );
}
