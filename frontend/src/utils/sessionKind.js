// #482 (HU-32): one account can have two kinds of session, depending on the
// login it used: a user session (/login) and an administrator session
// (/admin/login). The API sends it as `session` with the user (#481). What
// the app shows depends on the role and the session together:
//
// - 'user': a user session, of a user or of a zone administrator, who
//   reserves like any user;
// - 'admin': an administrator session of the super admin (role admin);
// - 'zoneAdmin': an administrator session of a zone administrator, who only
//   sees "Mi parqueadero".

export const MY_PARKING_PATH = '/my-parking';

const HOME_OF = {
    user: '/',
    admin: '/admin/dashboard',
    zoneAdmin: MY_PARKING_PATH,
};

// The kind of session. A session saved before #481 has no `session`: it is
// an administrator session for the role admin and a user session for the
// others, as the API counts the tokens of then.
export function sessionOf(user) {
    if (!user) return null;
    if (user.session === 'user' || user.session === 'admin') return user.session;
    return user.role === 'admin' ? 'admin' : 'user';
}

// What the app shows to this account, or 'visitor' without one
export function sessionView(user) {
    if (!user) return 'visitor';
    if (sessionOf(user) === 'admin') {
        if (user.role === 'admin') return 'admin';
        if (user.role === 'zone_admin') return 'zoneAdmin';
    }
    return 'user';
}

// Where the account starts
export function homeOf(user) {
    return HOME_OF[sessionView(user)] ?? '/';
}

// The login of a kind of session
export function loginOf(session) {
    return session === 'admin' ? '/admin/login' : '/login';
}

// Whether the role of the account lets it sign in with that kind of session
// (#481): the super admin only signs in as administrator, a user only as
// user, and a zone administrator in both.
export function canSignInAs(user, session) {
    if (!user) return false;
    if (session === 'admin') return user.role === 'admin' || user.role === 'zone_admin';
    return user.role !== 'admin';
}

// Whether a screen is one this view can open. Used to send someone back to
// the screen they were sent away from, or where their session expired
// (#307): a screen of another kind of session goes to their home instead.
export function canOpen(view, path) {
    // Only an address of this app: '//' would be another site
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return false;
    const pathname = path.split(/[?#]/)[0];
    const isAdminScreen = pathname.startsWith('/admin/') && pathname !== '/admin/login';
    const isMyParking = pathname === MY_PARKING_PATH || pathname.startsWith(`${MY_PARKING_PATH}/`);
    // Every account has a profile
    if (pathname === '/profile') return view !== 'visitor';
    if (view === 'admin') return isAdminScreen;
    if (view === 'zoneAdmin') return isMyParking;
    return !isAdminScreen && !isMyParking;
}
