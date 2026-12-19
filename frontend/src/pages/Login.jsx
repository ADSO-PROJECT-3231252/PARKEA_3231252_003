import { startTransition, useState, useEffect } from 'react';
import logo from '../assets/logo.webp';
import { useNavigate, useLocation, useSearchParams, Link } from 'react-router-dom';
import { isValidEmail, isNotEmpty } from '../utils/validators';
import { login } from '../services/authService';
import { useAuth } from '../hooks/useAuth';
import { Eye, EyeOff, Shield } from 'lucide-react';
import { translateError } from '../utils/errorMessages';
import { takeExpiredSessionReturn } from '../utils/expiredSessionReturn';
import { canOpen, homeOf, sessionView } from '../utils/sessionKind';
import { sessionEndedMessage } from '../utils/sessionEndedMessage';
import ResendEmailButton from '../components/ResendEmailButton';

// Confirmation messages handed over by other screens through router state.
const FLASH_MESSAGES = {
    passwordReset: 'Tu contraseña fue actualizada. Por favor inicia sesión.',
};

export default function Login() {
    const location = useLocation();
    // #482: the email of the account that comes from the other login
    const [form, setForm] = useState(() => ({ email: location.state?.email ?? '', password: '' }));
    const [errors, setErrors] = useState({});
    const [serverError, setServerError] = useState('');
    // #482: USE_ADMIN_LOGIN shows a link to the login of administrators
    const [serverErrorCode, setServerErrorCode] = useState('');
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    // HU-30 (AC-04): the email of an account that is not verified yet, for
    // the "Reenviar correo" action
    const [unverifiedEmail, setUnverifiedEmail] = useState('');

    const { loginUser } = useAuth();
    const navigate = useNavigate();
    const [flash, setFlash] = useState(() => {
        if (location.state?.passwordReset) return FLASH_MESSAGES.passwordReset;
        return '';
    });
    const [searchParams] = useSearchParams();
    // Why api.js ended the session (expired, deactivated, roleChanged or
    // wrongSession), for the message above the form
    const sessionEnded = sessionEndedMessage(searchParams);
    // #307: an expired session, and #482 a screen that needs this login,
    // return to the screen where it was
    const sessionExpired = searchParams.get('expired') === '1' || searchParams.get('wrongSession') === '1';

    useEffect(() => {
        if (!flash) return;
        navigate(location.pathname + location.search, { replace: true, state: null });
        const timer = setTimeout(() => setFlash(''), 3000);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [flash]);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setForm((prev) => ({ ...prev, [name]: value }));
        // HU-30: "Reenviar correo" belongs to the email that was just tried,
        // so it goes away when the email changes
        if (name === 'email') setUnverifiedEmail('');
    };

    const validate = () => {
        const newErrors = {};
        if (!isNotEmpty(form.email)) {
            newErrors.email = 'El correo es obligatorio.';
        } else if (!isValidEmail(form.email)) {
            newErrors.email = 'Ingresa un correo válido.';
        }
        if (!isNotEmpty(form.password)) {
            newErrors.password = 'La contraseña es obligatoria.';
        }
        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        // #311: the button is aria-disabled while it waits, so a second Enter or click still arrives here
        if (loading) return;
        setServerError('');
        setUnverifiedEmail('');
        if (!validate()) return;

        setLoading(true);
        try {
            const { data } = await login(form);
            // #307: the screen where the session of this same account expired
            const savedReturn = takeExpiredSessionReturn(data.user.id);
            // #482: the screen it was sent away from, or the one where its session
            // expired, only if this session opens it. Any other one would send it
            // away again, so it starts on its home.
            const from = location.state?.from || (sessionExpired ? savedReturn : null);
            const destination = canOpen(sessionView(data.user), from) ? from : homeOf(data.user);
            // #307: GuestRoute sends a signed-in account away from /login. navigate()
            // runs as a low-priority transition, so with loginUser() done apart React
            // would first render /login with the user, and GuestRoute would send it to
            // the home before the navigate to `from` takes effect. In the same
            // transition both apply in one render, as in handleLogout of Header.jsx.
            startTransition(() => {
                navigate(destination);
                loginUser(data.token, data.user);
            });
        } catch (err) {
            const code = err.response?.data?.code;
            setServerError(translateError(code));
            setServerErrorCode(code ?? '');
            if (code === 'EMAIL_NOT_VERIFIED') setUnverifiedEmail(form.email.trim());
        } finally {
            setLoading(false);
        }
    };

    // #431: pb-20 leaves room at the end of the page for the button of the
    // accessibility panel, which has no footer to sit over here
    return (
        <main className="min-h-screen flex items-center justify-center bg-neutral-50 px-4 pt-10 pb-20">
            <title>Iniciar sesión | PARKEA</title>
            <div className="motion-safe:animate-fade-up w-full max-w-sm bg-white rounded-lg shadow-sm border border-neutral-200 p-8">

                {/* Logo */}
                <div className="flex flex-col items-center mb-6">
                    <img src={logo} alt="PARKEA" className="h-15 w-auto object-contain" />
                    <p className="font-sans text-caption text-parkea-600 mt-1">
                        Reserva tu parqueo, simplifica tu día.
                    </p>
                </div>

                <form onSubmit={handleSubmit} noValidate className="space-y-5">
                    <div className="text-center">
                        <h1 className="font-display text-title text-neutral-900 uppercase">
                            <span className="text-parkea-600">Iniciar</span> sesión
                        </h1>
                        <p className="font-sans text-body text-neutral-600 mt-1">
                            Ingresa tus datos para acceder a tu cuenta.
                        </p>
                    </div>

                    {flash && !serverError && (
                        <p role="status" className="motion-safe:animate-fade-in text-caption text-parkea-700 bg-parkea-50 rounded-md px-3 py-2 text-center">
                            {flash}
                        </p>
                    )}
                    {sessionEnded && !serverError && (
                        <p role="alert" className="motion-safe:animate-fade-in text-caption text-danger bg-danger-soft rounded-md px-3 py-2 text-center">
                            {sessionEnded}
                        </p>
                    )}
                    {serverError && (
                        <p role="alert" className="motion-safe:animate-fade-in text-caption text-danger bg-danger-soft rounded-md px-3 py-2 text-center">
                            {serverError}
                            {/* #482: the account signs in on the login of administrators */}
                            {serverErrorCode === 'USE_ADMIN_LOGIN' && (
                                <Link
                                    to="/admin/login"
                                    state={{ sessionExpired, from: location.state?.from, email: form.email.trim() }}
                                    className="mt-1 block font-medium underline hover:no-underline"
                                >
                                    Ir al login de administradores
                                </Link>
                            )}
                        </p>
                    )}
                    {unverifiedEmail && <ResendEmailButton email={unverifiedEmail} />}

                    <div>
                        <label htmlFor="email" className="block font-sans text-label text-neutral-700 mb-1">
                            Correo electrónico
                        </label>
                        <input
                            id="email"
                            name="email"
                            type="email"
                            autoComplete="username"
                            aria-required="true"
                            placeholder="Ej: correo@ejemplo.com"
                            value={form.email}
                            onChange={handleChange}
                            aria-invalid={Boolean(errors.email)}
                            aria-describedby={errors.email ? 'email-error' : undefined}
                            className={`w-full rounded-md border px-3 py-2.5 font-sans text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.email ? 'border-danger' : 'border-neutral-200'
                                }`}
                        />
                        {errors.email && (
                            <p id="email-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.email}
                            </p>
                        )}
                    </div>

                    <div>
                        <label htmlFor="password" className="block font-sans text-label text-neutral-700 mb-1">
                            Contraseña
                        </label>
                        <div className="relative">
                            <input
                                id="password"
                                name="password"
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="current-password"
                                aria-required="true"
                                placeholder="Ingresa tu contraseña"
                                value={form.password}
                                onChange={handleChange}
                                aria-invalid={Boolean(errors.password)}
                                aria-describedby={errors.password ? 'password-error' : undefined}
                                className={`w-full rounded-md border px-3 py-2.5 pr-10 font-sans text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.password ? 'border-danger' : 'border-neutral-200'
                                    }`}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword((v) => !v)}
                                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-600 hover:text-neutral-700"
                            >
                                {showPassword ? (
                                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                                ) : (
                                    <Eye className="h-4 w-4" aria-hidden="true" />
                                )}
                            </button>
                        </div>
                        {errors.password && (
                            <p id="password-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.password}
                            </p>
                        )}
                    </div>

                    <button
                        type="submit"
                        aria-disabled={loading || undefined}
                        className="press w-full rounded-md bg-parkea-600 text-white font-sans font-medium py-2.5 hover:bg-parkea-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-parkea-600 transition aria-disabled:opacity-60 aria-disabled:hover:bg-parkea-600"
                    >
                        {loading ? 'Ingresando...' : 'Iniciar sesión'}
                    </button>

                    <div className="text-center">
                        <Link to="/forgot-password" className="text-label text-neutral-600 underline hover:text-neutral-800">
                            ¿Olvidaste tu contraseña?
                        </Link>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="h-px flex-1 bg-neutral-200" />
                        <span className="w-1.5 h-1.5 rounded-full bg-parkea-600" />
                        <div className="h-px flex-1 bg-neutral-200" />
                    </div>

                    <Link
                        to="/admin/login"
                        state={{ sessionExpired, from: location.state?.from }}
                        className="flex items-center justify-center gap-2 text-label text-parkea-700 hover:text-parkea-800"
                    >
                        <span className="flex items-center justify-center w-6 h-6 rounded-full bg-parkea-50">
                            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        Iniciar sesión como administrador
                    </Link>

                    <p className="text-center text-body text-neutral-600">
                        ¿No tienes cuenta?{' '}
                        <Link to="/register" className="text-parkea-600 font-medium underline hover:text-parkea-700">
                            Regístrate aquí
                        </Link>
                    </p>
                </form>
            </div>
        </main>
    );
}
