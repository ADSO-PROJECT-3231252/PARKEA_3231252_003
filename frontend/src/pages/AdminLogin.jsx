import { startTransition, useState } from 'react';
import { useLocation, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Eye, EyeOff, ShieldCheck, UserRound, ArrowLeft } from 'lucide-react';
import { isValidEmail, isNotEmpty } from '../utils/validators';
import { loginAdmin } from '../services/authService';
import { translateError } from '../utils/errorMessages';
import { useAuth } from '../hooks/useAuth';
import { takeExpiredSessionReturn } from '../utils/expiredSessionReturn';
import { canOpen, homeOf, sessionView } from '../utils/sessionKind';
import { sessionEndedMessage } from '../utils/sessionEndedMessage';
import logo from '../assets/logo.webp';

export default function AdminLogin() {
    // #307: sent by "Iniciar sesión como administrador" of the user login
    const { state } = useLocation();
    // #482: the email of the account that comes from the other login
    const [form, setForm] = useState(() => ({ email: state?.email ?? '', password: '' }));
    const [errors, setErrors] = useState({});
    const [serverError, setServerError] = useState('');
    // #482: NOT_ADMIN_ACCOUNT shows a link to the login of users
    const [serverErrorCode, setServerErrorCode] = useState('');
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    const { loginUser } = useAuth();
    const navigate = useNavigate();
    // #482: an administrator session that ends comes back to this login, with
    // the reason in the address, as the user login (api.js)
    const [searchParams] = useSearchParams();
    const sessionEnded = sessionEndedMessage(searchParams);
    const sessionExpired =
        state?.sessionExpired === true ||
        searchParams.get('expired') === '1' ||
        searchParams.get('wrongSession') === '1';

    const handleChange = (e) => {
        const { name, value } = e.target;
        setForm((prev) => ({ ...prev, [name]: value }));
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
        if (!validate()) return;

        setLoading(true);
        try {
            const { data } = await loginAdmin(form);
            const savedReturn = takeExpiredSessionReturn(data.user.id);
            // #307: the screen it was sent away from, or the one where its
            // session expired, like Login.jsx, only if this session opens it.
            // #482: otherwise the super admin starts on its dashboard and a zone
            // administrator on "Mi parqueadero".
            const from = state?.from || (sessionExpired ? savedReturn : null);
            const destination = canOpen(sessionView(data.user), from) ? from : homeOf(data.user);
            startTransition(() => {
                navigate(destination);
                loginUser(data.token, data.user);
            });
        } catch (err) {
            // AC-06: NOT_ADMIN_ACCOUNT tells the reason on purpose, unlike
            // the invalid credentials
            const code = err.response?.data?.code;
            setServerError(translateError(code));
            setServerErrorCode(code ?? '');
        } finally {
            setLoading(false);
        }
    };

    // #431: pb-20 leaves room at the end of the page for the button of the
    // accessibility panel, which has no footer to sit over here
    return (
        <main className="min-h-screen flex items-center justify-center bg-neutral-50 px-4 pt-10 pb-20">
            <title>Acceso administrador | PARKEA</title>
            <div className="motion-safe:animate-fade-up w-full max-w-sm bg-white rounded-lg shadow-sm border border-neutral-200
                overflow-hidden">

                <div className="bg-parkea-700 h-12 flex items-center justify-center">
                    <ShieldCheck className="h-6 w-6 text-white" aria-hidden="true" />
                </div>

                <div className="p-8">
                    <div className="flex flex-col items-center mb-6">
                        <img src={logo} alt="PARKEA" className="h-15 w-auto object-contain" />
                        <p className="font-sans text-caption text-parkea-600 mt-1">
                            Reserva tu parqueo, simplifica tu día.
                        </p>
                    </div>

                    <form onSubmit={handleSubmit} noValidate className="space-y-5">
                        <div className="text-center">
                            <div className="flex items-center justify-center gap-2">
                                <UserRound className="h-5 w-5 text-neutral-900" aria-hidden="true" />
                                <h1 className="font-display text-title text-neutral-900 uppercase">
                                    Acceso administrador
                                </h1>
                            </div>
                            <p className="font-sans text-body text-neutral-600 mt-1">
                                Ingresa tus credenciales para acceder al panel administrativo.
                            </p>
                        </div>

                        {sessionEnded && !serverError && (
                            <p
                                role="alert"
                                className="motion-safe:animate-fade-in text-caption text-danger bg-danger-soft rounded-md px-3 py-2 text-center"
                            >
                                {sessionEnded}
                            </p>
                        )}
                        {serverError && (
                            <p
                                role="alert"
                                className="motion-safe:animate-fade-in text-caption text-danger bg-danger-soft rounded-md px-3 py-2 text-center"
                            >
                                {serverError}
                                {/* #482: the account signs in on the login of users */}
                                {serverErrorCode === 'NOT_ADMIN_ACCOUNT' && (
                                    <Link
                                        to={sessionExpired ? '/login?expired=1' : '/login'}
                                        state={{ from: state?.from, email: form.email.trim() }}
                                        className="mt-1 block font-medium underline hover:no-underline"
                                    >
                                        Ir al login de usuarios
                                    </Link>
                                )}
                            </p>
                        )}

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
                                placeholder="Ej: administrador@parkea.gov.co"
                                value={form.email}
                                onChange={handleChange}
                                aria-invalid={Boolean(errors.email)}
                                aria-describedby={errors.email ? 'email-error' : undefined}
                                className={`w-full rounded-md border px-3 py-2.5 font-sans text-body
                                    text-neutral-900 placeholder:text-neutral-500 focus:outline-none
                                    focus:ring-2 focus:ring-parkea-600 ${errors.email
                                        ? 'border-danger'
                                        : 'border-neutral-200'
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
                                    className={`w-full rounded-md border px-3 py-2.5 pr-9 font-sans text-body
                                        text-neutral-900 placeholder:text-neutral-500 focus:outline-none
                                        focus:ring-2 focus:ring-parkea-600
                                        ${errors.password
                                            ? 'border-danger'
                                            : 'border-neutral-200'
                                        }`}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword((v) => !v)}
                                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-600
                                        hover:text-neutral-700"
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
                            className="press w-full rounded-md bg-parkea-700 text-white font-sans font-medium py-2.5
                                hover:bg-parkea-800 focus:outline-none focus:ring-2 focus:ring-offset-2
                                focus:ring-parkea-700 transition aria-disabled:opacity-60 aria-disabled:hover:bg-parkea-700"
                        >
                            {loading ? 'Ingresando...' : 'Iniciar sesión'}
                        </button>

                        <div className="text-center">
                            <Link
                                to={sessionExpired ? '/login?expired=1' : '/login'}
                                state={{ from: state?.from }}
                                className="inline-flex min-h-6 items-center gap-1 text-caption text-parkea-600 underline
                                    hover:text-parkea-700"
                            >
                                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                                Volver al inicio de sesión de usuario
                            </Link>
                        </div>
                    </form>
                </div>
            </div>
        </main>
    );
}
