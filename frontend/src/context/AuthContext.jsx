import { useState, useEffect } from 'react';
import { AuthContext } from './authContextValue';
import { readSavedSession } from '../utils/session';
import { TERMS_REQUIRED_EVENT } from '../utils/termsEvent';

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // A broken saved session is dropped here instead of crashing the app
        const savedSession = readSavedSession();
        if (savedSession) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setUser(savedSession);
        }
        setLoading(false);

        // #307: this tab follows the session of the other tabs. Signing out
        // there signs out here, and signing in there (maybe with another
        // account) signs in here, so a tab never shows one account while its
        // requests use the token of another.
        function handleStorage(event) {
            if (event.storageArea !== localStorage) return;
            if (event.key !== 'token' && event.key !== 'user' && event.key !== null) return;

            setUser(readSavedSession({ clearBroken: false }));
        }

        // #376: the API says the account has not accepted the current terms
        // (a session saved before them, or a new version): the app shows them
        function handleTermsRequired() {
            setUser((prev) => {
                if (!prev || prev.termsAccepted === false) return prev;
                const next = { ...prev, termsAccepted: false };
                localStorage.setItem('user', JSON.stringify({ ...next, token: undefined }));
                return next;
            });
        }

        window.addEventListener('storage', handleStorage);
        window.addEventListener(TERMS_REQUIRED_EVENT, handleTermsRequired);
        return () => {
            window.removeEventListener('storage', handleStorage);
            window.removeEventListener(TERMS_REQUIRED_EVENT, handleTermsRequired);
        };
    }, []);

    const loginUser = (token, userData) => {
        localStorage.setItem('token', token);
        localStorage.setItem('user', JSON.stringify(userData));
        setUser({ token, ...userData });
    };

    const updateUser = (updatedFields) => {
        setUser((prev) => {
            const newUser = { ...prev, ...updatedFields };
            localStorage.setItem('user', JSON.stringify({ ...newUser, token: undefined }));
            return newUser;
        });
    };

    // #199: after a password change the API answers with a new token, because
    // the old one stops working. The session goes on with the new one.
    const updateToken = (token) => {
        localStorage.setItem('token', token);
        setUser((prev) => (prev ? { ...prev, token } : prev));
    };

    // #376: whether the account accepted the current terms, only if it is still
    // the account that asked: another tab may have signed in with another one
    // while the answer was on its way, and its terms are its own
    const setTermsAccepted = (accountId, termsAccepted) => {
        setUser((prev) => {
            if (!prev || prev.id !== accountId) return prev;
            const next = { ...prev, termsAccepted };
            localStorage.setItem('user', JSON.stringify({ ...next, token: undefined }));
            return next;
        });
    };

    const logoutUser = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setUser(null);
    };

    return (
        <AuthContext.Provider value={{ user, loginUser, updateUser, updateToken, setTermsAccepted, logoutUser, loading }}>
            {children}
        </AuthContext.Provider>
    );
}
