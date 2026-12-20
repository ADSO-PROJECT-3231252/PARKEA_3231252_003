import { useState, useRef, useEffect, startTransition } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';

import {
    MapPin,
    Calendar,
    Car,
    LayoutDashboard,
    Users,
    LogIn,
    UserPlus,
    ChevronDown,
    LogOut,
    User,
    Menu,
    X,
    Home,
    SquareParking,
    ClipboardList,
    MessageSquare,
    Inbox,
    MailPlus,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { getInitials } from '../utils/format';
import { homeOf, MY_PARKING_PATH, sessionOf, sessionView } from '../utils/sessionKind';
import { useRoleRefresh } from '../hooks/useRoleRefresh';
import logo from '../assets/logo.webp';
import logoMark from '../assets/logo-mark.webp';

const NAV_ITEMS_USER = [
    { to: '/', label: 'Inicio', icon: Home, end: true },
    { to: '/zones', label: 'Zonas', icon: MapPin },
    { to: '/reservations', label: 'Mis reservas', icon: Calendar },
    { to: '/vehicles', label: 'Mis vehículos', icon: Car },
];

const NAV_ITEMS_ADMIN = [
    { to: '/admin/dashboard', label: 'Inicio', icon: Home, end: true },
    { to: '/admin/panel', label: 'Panel', icon: LayoutDashboard },
    { to: '/admin/zones', label: 'Zonas', icon: MapPin },
    { to: '/admin/users', label: 'Usuarios', icon: Users },
    // #485 (HU-33): the requests to register a parking lot
    { to: '/admin/parking-requests', label: 'Solicitudes', icon: Inbox },
    { to: '/admin/pqrs', label: 'PQRS', icon: MessageSquare },
];

// #482: a zone administrator in an administrator session only sees its parking
const NAV_ITEMS_ZONE_ADMIN = [
    { to: MY_PARKING_PATH, label: 'Mi parqueadero', icon: SquareParking },
];

const NAV_ITEMS = {
    user: NAV_ITEMS_USER,
    admin: NAV_ITEMS_ADMIN,
    zoneAdmin: NAV_ITEMS_ZONE_ADMIN,
};

const FOCUS_RING =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600 focus-visible:ring-offset-2';

export default function Header() {
    const { user, loading, logoutUser } = useAuth();
    const navigate = useNavigate();
    const [menuOpen, setMenuOpen] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const menuRef = useRef(null);
    const menuButtonRef = useRef(null);

    // #482: what the header shows depends on the role and the kind of session
    const view = sessionView(user);
    const isAdminSession = sessionOf(user) === 'admin';
    const homeLink = homeOf(user);
    const navItems = NAV_ITEMS[view] ?? NAV_ITEMS_USER;
    // #482: a zone administrator in a user session reaches its parking through
    // the login of administrators. The role is read again when the tab comes
    // back to the front, so the link shows after a request is approved.
    const showsMyParkingLink = view === 'user' && user?.role === 'zone_admin';
    useRoleRefresh();

    useEffect(() => {
        if (!menuOpen) return;

        function handleClickOutside(event) {
            if (
                menuRef.current &&
                !menuRef.current.contains(event.target) &&
                menuButtonRef.current &&
                !menuButtonRef.current.contains(event.target)
            ) {
                setMenuOpen(false);
            }
        }

        function handleEscape(event) {
            if (event.key === 'Escape') {
                setMenuOpen(false);
                menuButtonRef.current?.focus();
            }
        }

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleEscape);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [menuOpen]);

    function handleLogout() {
        // HU-24 AC-04: signing out always lands on the public home. navigate()
        // runs as a low-priority transition while logoutUser() clears the user
        // at normal priority, done separately, React first re-renders the
        // current (possibly protected) page with no user, so ProtectedRoute
        // bounces to /login and saves that page as the post-login destination,
        // before the navigate to '/' ever takes effect. Wrapping both in the
        // same startTransition makes React apply them together in one render,
        // so a protected page never renders without a user in the first place.
        setMenuOpen(false);
        startTransition(() => {
            navigate('/', { replace: true });
            logoutUser();
        });
    }

    // #431: self-stretch and not h-full, so the link still reaches the bottom
    // of the header when the header grows with a bigger text (min-h-16)
    const desktopNavLinkClass = ({ isActive }) =>
        `flex self-stretch items-center gap-1.5 border-b-2 px-1 text-label transition-colors ${FOCUS_RING} ${isActive
            ? 'border-parkea-600 text-parkea-600'
            : 'border-transparent text-neutral-600 hover:text-parkea-600'
        }`;

    const mobileNavLinkClass = ({ isActive }) =>
        `flex items-center gap-2 rounded-md px-3 py-2 text-label transition-colors ${FOCUS_RING} ${isActive ? 'bg-parkea-50 text-parkea-600' : 'text-neutral-900 hover:bg-neutral-50'
        }`;

    return (
        // #493: the menu of the super admin has six items, and only it needs
        // the rules of data-admin-header in index.css
        <header className="sticky top-0 z-50 border-b border-neutral-200 bg-white" data-admin-header={view === 'admin' || undefined}>
            {/* #431: at least 64 px, and taller when a bigger text needs two lines */}
            <div className="mx-auto flex min-h-16 w-[92%] max-w-[1800px] items-center gap-3 px-4 sm:gap-4 sm:px-6">
                <NavLink
                    to={homeLink}
                    className={`flex shrink-0 items-center rounded-md ${FOCUS_RING}`}
                    aria-label="Ir al inicio"
                >
                    {/* #507: no logo until the saved session is read, so the first render
                        does not ask for the logo of a visitor that a user session hides */}
                    {loading ? null : user && !isAdminSession ? (
                        <img src={logo} alt="PARKEA" className="h-10 w-auto sm:h-15" />
                    ) : (
                        // HU-02 and HU-04 AC-08: below 400px the full logo leaves no room
                        // for the visitor actions or the administrator badge, so only
                        // the mark is shown there. #507: one <picture>, so the browser
                        // downloads only the logo it shows (hiding an <img> with CSS
                        // does not stop its download), as DecorativeImage does (#337).
                        // The picture has display: contents and the source is hidden,
                        // so the img keeps its place in the flex link.
                        <picture className="contents">
                            <source media="(min-width: 400px)" srcSet={logo} className="hidden" />
                            <img src={logoMark} alt="PARKEA" className="h-10 w-10 min-[400px]:w-auto sm:h-15" />
                        </picture>
                    )}
                </NavLink>

                <div className="hidden h-8 w-px bg-neutral-200 sm:block" aria-hidden="true" />

                {/* #431: the data-header-* attributes let index.css show the menu of a
                    phone on tablets. The six super admin links also use it below 1360 px with larger text or more spacing */}
                {user && (
                    <nav
                        className={`hidden min-h-16 flex-1 items-center self-stretch md:flex lg:gap-6 ${
                            // #493: only the six links of the super admin use the smaller gap
                            view === 'admin' ? 'gap-3' : 'gap-4'
                        }`}
                        aria-label="Navegación principal"
                        data-header-nav
                    >
                        {navItems.map(({ to, label, icon: Icon, end }) => (
                            <NavLink key={to} to={to} end={end} className={desktopNavLinkClass}>
                                <Icon className="hidden h-4 w-4 lg:block" aria-hidden="true" />
                                {label}
                            </NavLink>
                        ))}
                    </nav>
                )}

                {!user && <div className="flex-1" />}

                <div className="ml-auto flex items-center gap-2 sm:gap-3">
                    {!user && (
                        <>
                            <NavLink
                                to="/login"
                                className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border border-neutral-200 px-2.5 py-1.5 text-label text-neutral-900 sm:px-3 transition-colors hover:border-parkea-600 hover:text-parkea-600 ${FOCUS_RING}`}
                            >
                                <LogIn className="hidden h-4 w-4 sm:block" aria-hidden="true" />
                                Iniciar sesión
                            </NavLink>
                            <NavLink
                                to="/register"
                                className={`press flex items-center gap-1.5 whitespace-nowrap rounded-md bg-parkea-600 px-2.5 py-1.5 text-label text-white sm:px-3 transition-colors hover:bg-parkea-700 ${FOCUS_RING}`}
                            >
                                <UserPlus className="hidden h-4 w-4 sm:block" aria-hidden="true" />
                                Crear cuenta
                            </NavLink>
                        </>
                    )}

                    {user && (
                        <>
                            {/* HU-04 AC-03: the badge stays visible on every screen size,
                                smaller on phones so it fits next to the user menu. */}
                            {view === 'admin' && (
                                <span className="inline-block whitespace-nowrap rounded-full border border-parkea-600 bg-parkea-50 px-2 py-0.5 text-caption text-parkea-600 sm:px-3 sm:py-1 sm:text-label">
                                    Administrador
                                </span>
                            )}
                            {/* #482: on a phone the short name leaves room for the menus */}
                            {view === 'zoneAdmin' && (
                                <span className="inline-block whitespace-nowrap rounded-full border border-parkea-600 bg-parkea-50 px-2 py-0.5 text-caption text-parkea-600 sm:px-3 sm:py-1 sm:text-label">
                                    <span className="sm:hidden">
                                        Administrador
                                        {/* A screen reader hears the whole name */}
                                        <span className="sr-only"> de zona</span>
                                    </span>
                                    <span className="hidden sm:inline">Administrador de zona</span>
                                </span>
                            )}

                            <div className="relative">
                                <button
                                    ref={menuButtonRef}
                                    type="button"
                                    onClick={() => setMenuOpen((open) => !open)}
                                    aria-haspopup="true"
                                    aria-expanded={menuOpen}
                                    // #311 (WCAG 2.5.3): the name starts with the initials the
                                    // button shows, so a person using voice control can say them
                                    aria-label={`${getInitials(user.fullName)}, abrir menú de usuario`}
                                    className={`flex items-center gap-1 rounded-full ${FOCUS_RING}`}
                                >
                                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-parkea-600 text-label text-white">
                                        {getInitials(user.fullName)}
                                    </span>
                                    <ChevronDown
                                        className={`h-4 w-4 text-neutral-600 transition-transform ${menuOpen ? 'rotate-180' : ''
                                            }`}
                                        aria-hidden="true"
                                    />
                                </button>

                                {menuOpen && (
                                    <div
                                        ref={menuRef}
                                        className="motion-safe:animate-fade-in absolute right-0 top-full mt-2 w-56 rounded-lg border border-neutral-200 bg-white py-1 shadow-lg"
                                    >
                                        <NavLink
                                            to="/profile"
                                            onClick={() => setMenuOpen(false)}
                                            className={`flex items-center gap-2 px-4 py-2 text-label text-neutral-900 hover:bg-neutral-50 ${FOCUS_RING}`}
                                        >
                                            <User className="h-4 w-4" aria-hidden="true" />
                                            Mi perfil
                                        </NavLink>

                                        {view === 'user' && (
                                            <NavLink
                                                to="/vehicles"
                                                onClick={() => setMenuOpen(false)}
                                                className={`flex items-center gap-2 px-4 py-2 text-label text-neutral-900 hover:bg-neutral-50 ${FOCUS_RING}`}
                                            >
                                                <Car className="h-4 w-4" aria-hidden="true" />
                                                Mis vehículos
                                            </NavLink>
                                        )}

                                        {/* HU-33: a user session asks to register a parking lot */}
                                        {view === 'user' && (
                                            <NavLink
                                                to="/parking-request"
                                                onClick={() => setMenuOpen(false)}
                                                className={`flex items-center gap-2 px-4 py-2 text-label text-neutral-900 hover:bg-neutral-50 ${FOCUS_RING}`}
                                            >
                                                <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
                                                Registrar mi parqueadero
                                            </NavLink>
                                        )}
                                        {/* HU-38 (#494): the invitations to administer a zone */}
                                        {view === 'user' && (
                                            <NavLink
                                                to="/zone-invitations"
                                                onClick={() => setMenuOpen(false)}
                                                className={`flex items-center gap-2 px-4 py-2 text-label text-neutral-900 hover:bg-neutral-50 ${FOCUS_RING}`}
                                            >
                                                <MailPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                                                Mis invitaciones
                                            </NavLink>
                                        )}
                                        {view === 'user' && (
                                            <NavLink
                                                to="/pqrs"
                                                onClick={() => setMenuOpen(false)}
                                                className={`flex items-center gap-2 px-4 py-2 text-label text-neutral-900 hover:bg-neutral-50 ${FOCUS_RING}`}
                                            >
                                                <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                                                PQRS
                                            </NavLink>
                                        )}

                                        {showsMyParkingLink && (
                                            <NavLink
                                                to="/admin/login"
                                                state={{ email: user.email }}
                                                onClick={() => setMenuOpen(false)}
                                                className={`flex items-center gap-2 px-4 py-2 text-label text-neutral-900 hover:bg-neutral-50 ${FOCUS_RING}`}
                                            >
                                                <SquareParking className="h-4 w-4" aria-hidden="true" />
                                                Mi parqueadero
                                            </NavLink>
                                        )}

                                        <div className="my-1 border-t border-neutral-200" />

                                        <button
                                            type="button"
                                            onClick={handleLogout}
                                            className={`flex w-full items-center gap-2 px-4 py-2 text-left text-label text-danger hover:bg-danger-soft ${FOCUS_RING}`}
                                        >
                                            <LogOut className="h-4 w-4" aria-hidden="true" />
                                            Cerrar sesión
                                        </button>
                                    </div>
                                )}
                            </div>

                            <button
                                type="button"
                                onClick={() => setMobileOpen((open) => !open)}
                                aria-label={mobileOpen ? 'Cerrar menú' : 'Abrir menú'}
                                aria-expanded={mobileOpen}
                                data-header-menu-button
                                className={`flex h-9 w-9 items-center justify-center rounded-md text-neutral-900 hover:bg-neutral-50 md:hidden ${FOCUS_RING}`}
                            >
                                {mobileOpen ? (
                                    <X className="h-5 w-5" aria-hidden="true" />
                                ) : (
                                    <Menu className="h-5 w-5" aria-hidden="true" />
                                )}
                            </button>
                        </>
                    )}
                </div>
            </div>

            {user && mobileOpen && (
                <nav
                    className="motion-safe:animate-fade-in border-t border-neutral-200 bg-white px-4 py-3 md:hidden"
                    aria-label="Navegación principal (móvil)"
                    data-header-mobile-nav
                >
                    <div className="flex flex-col gap-1">
                        {navItems.map(({ to, label, icon: Icon, end }) => (
                            <NavLink
                                key={to}
                                to={to}
                                end={end}
                                onClick={() => setMobileOpen(false)}
                                className={mobileNavLinkClass}
                            >
                                <Icon className="h-4 w-4" aria-hidden="true" />
                                {label}
                            </NavLink>
                        ))}
                    </div>
                </nav>
            )}
        </header>
    );
}
