import axios from 'axios';
import { API_URL } from '../config';
import { saveExpiredSessionReturn } from '../utils/expiredSessionReturn';
import { readSavedSession } from '../utils/session';
import { TERMS_REQUIRED_EVENT } from '../utils/termsEvent';
import { startRequest, settleRequest } from './slowRequests';

const api = axios.create({
    baseURL: API_URL,
    // #385: a request that gets no answer fails after 60 seconds instead of
    // waiting forever. The sleeping API takes 30 to 60 seconds to wake up.
    timeout: 60000,
    headers: {
        'Content-Type': 'application/json',
    },
});

api.interceptors.request.use((config) => {
    const token = localStorage.getItem('token');
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    // #385: counted for the notice of a slow server, unless the request asks
    // not to be (slowNotice: false)
    if (config.slowNotice !== false) {
        config.slowRequestId = startRequest();
    }
    return config;
});

// Clears the stored session and opens the login page with the reason, so the
// user is told why (expired, deactivated, roleChanged). Used by the interceptor
// below and by ProtectedRoute (DEF-010). Several requests can end the session at
// the same time; only the first one redirects, because setting location.href
// again while the first redirect is in progress can cancel it.
let redirecting = false;

export function endSession(reason) {
    // #307: the account whose session ends, read before it is cleared
    const userId = readSavedSession()?.id;
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    if (redirecting || window.location.pathname === '/login') return;
    redirecting = true;
    if (reason === 'expired') {
        saveExpiredSessionReturn(userId);
    }
    window.location.href = `/login?${reason}=1`;
}

api.interceptors.response.use(
    (response) => {
        settleRequest(response.config.slowRequestId);
        return response;
    },
    (error) => {
        settleRequest(error.config?.slowRequestId);
        const code = error.response?.data?.code;
        const sessionEndingCodes = ['NO_TOKEN', 'INVALID_TOKEN', 'ACCOUNT_DEACTIVATED', 'FORBIDDEN_ROLE'];
        const hadSession = Boolean(localStorage.getItem('token'));

        // Only a session that actually existed can expire. A failed login attempt
        // returns the same codes but must stay inline on its own form (HU-05 AC-10,
        // HU-06 AC-10), so it must not be treated as an expired session.
        if (hadSession && sessionEndingCodes.includes(code)) {
            // HU-23 AC-11: a deactivated account is told why its session ended.
            // DEF-010: an admin who lost the role is told their permissions changed.
            const reasons = {
                ACCOUNT_DEACTIVATED: 'deactivated',
                FORBIDDEN_ROLE: 'roleChanged',
            };
            endSession(reasons[code] || 'expired');
        }
        // #376: the session goes on, but the app shows the terms before
        // anything else, instead of ending it
        if (hadSession && code === 'TERMS_NOT_ACCEPTED') {
            window.dispatchEvent(new Event(TERMS_REQUIRED_EVENT));
        }
        return Promise.reject(error);
    }
);

// #385: called once when the app opens. The API wakes up while the visitor is
// still reading or typing, so the first real request does not have to wait
// for it. It shows no notice and its result does not matter.
export function wakeUpApi() {
    return api.get('/health', { slowNotice: false }).catch(() => {});
}

export default api;
