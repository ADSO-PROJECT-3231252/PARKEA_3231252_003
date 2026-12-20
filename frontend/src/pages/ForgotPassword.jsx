import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, ArrowLeft } from 'lucide-react';
import { isValidEmail, isNotEmpty } from '../utils/validators';
import { forgotPassword } from '../services/authService';
import { isNoResponse, translateError } from '../utils/errorMessages';
import logo from '../assets/logo.webp';
export default function ForgotPassword() {
    const [email, setEmail] = useState('');
    const [errors, setErrors] = useState({});
    const [sent, setSent] = useState(false);
    // #311: the form disappears when the message appears, so the focus goes to the message
    const sentRef = useRef(null);
    useEffect(() => {
        if (sent) sentRef.current?.focus();
    }, [sent]);
    const [loading, setLoading] = useState(false);
    const [serverError, setServerError] = useState('');
    const handleChange = (e) => {
        setEmail(e.target.value);
        if (errors.email) setErrors({});
        if (serverError) setServerError('');
    };
    const validate = () => {
        const newErrors = {};
        if (!isNotEmpty(email)) {
            newErrors.email = 'El correo es obligatorio.';
        } else if (!isValidEmail(email)) {
            newErrors.email = 'Ingresa un correo válido.';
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
            // AC-04: the backend always responds the same way, whether or not the email exists.
            await forgotPassword({ email });
            setSent(true);
        } catch (err) {
            if (isNoResponse(err)) {
                // No answer of the API (network down, server off, the timeout or
                // a page of the hosting, #385): the request never reached the
                // backend, so showing an error reveals nothing about the account.
                setServerError(translateError('NO_RESPONSE'));
            } else if (err.response.data?.code === 'TOO_MANY_REQUESTS') {
                // Card #191: too many requests from this visitor. The limit counts
                // visitors, not emails, so the message reveals nothing about the
                // account (AC-04).
                setServerError(translateError('TOO_MANY_REQUESTS'));
            } else {
                // The server did respond (e.g. a 500 while sending the email):
                // show the same generic message as on success, so it never
                // reveals whether the account exists (AC-04).
                setSent(true);
            }
        } finally {
            setLoading(false);
        }
    };
    // #431: pb-20 leaves room at the end of the page for the button of the
    // accessibility panel, which has no footer to sit over here
    return (
        <main className="min-h-screen flex items-center justify-center bg-neutral-50 px-4 pt-10 pb-20">
            <title>Recuperar contraseña | PARKEA</title>
            <div className="motion-safe:animate-fade-up w-full max-w-sm bg-white rounded-lg shadow-sm border border-neutral-200 p-8">
                <div className="flex flex-col items-center mb-6">
                    <img src={logo} alt="PARKEA" className="h-15 w-auto object-contain" />
                    <p className="font-sans text-caption text-parkea-600 mt-1">
                        Reserva tu parqueo, simplifica tu día.
                    </p>
                </div>
                <div className="text-center mb-2">
                    <h1 className="font-display text-title text-neutral-900 uppercase">
                        Recuperar contraseña
                    </h1>
                </div>
                <div className="flex items-center gap-3 my-4">
                    <div className="h-px flex-1 bg-neutral-200" />
                    <span className="flex items-center justify-center w-8 h-8 rounded-full bg-parkea-50">
                        <Lock className="h-4 w-4 text-parkea-600" aria-hidden="true" />
                    </span>
                    <div className="h-px flex-1 bg-neutral-200" />
                </div>
                {sent ? (
                    <p
                        ref={sentRef}
                        tabIndex={-1}
                        role="status"
                        className="motion-safe:animate-fade-in text-caption text-parkea-700 bg-parkea-50 rounded-md px-3 py-2 text-center focus:outline-none"
                    >
                        Si existe una cuenta con ese correo, te hemos enviado un enlace de recuperación.
                    </p>
                ) : (
                    <>
                        <p className="font-sans text-body text-neutral-600 text-center mb-4">
                            Ingresa tu correo electrónico y te enviaremos un enlace para que puedas
                            restablecer tu contraseña.
                        </p>
                        {serverError && (
                            <p
                                role="alert"
                                className="motion-safe:animate-fade-in mb-4 text-caption text-danger bg-danger-soft rounded-md px-3 py-2 text-center"
                            >
                                {serverError}
                            </p>
                        )}
                        <form onSubmit={handleSubmit} noValidate className="space-y-5">
                            <div>
                                <label
                                    htmlFor="email"
                                    className="block font-sans text-label text-neutral-700 mb-1"
                                >
                                    Correo electrónico
                                </label>
                                <input
                                    id="email"
                                    name="email"
                                    type="email"
                                    autoComplete="email"
                                    aria-required="true"
                                    placeholder="Ej: correo@ejemplo.com"
                                    value={email}
                                    onChange={handleChange}
                                    aria-invalid={Boolean(errors.email)}
                                    aria-describedby={errors.email ? 'email-error' : undefined}
                                    className={`w-full rounded-md border px-3 py-2.5 font-sans text-body
text-neutral-900 placeholder:text-neutral-500 focus:outline-none
focus:ring-2 focus:ring-parkea-600 ${errors.email ? 'border-danger' : 'border-neutral-200'}`}
                                />
                                {errors.email && (
                                    <p
                                        id="email-error"
                                        role="alert"
                                        className="mt-1 text-caption text-danger"
                                    >
                                        {errors.email}
                                    </p>
                                )}
                            </div>
                            <button
                                type="submit"
                                aria-disabled={loading || undefined}
                                className="press w-full rounded-md bg-parkea-600 text-white font-sans font-medium
py-2.5 hover:bg-parkea-700 focus:outline-none focus:ring-2
focus:ring-offset-2 focus:ring-parkea-600 transition aria-disabled:opacity-60 aria-disabled:hover:bg-parkea-600"
                            >
                                {loading ? 'Enviando...' : 'Enviar enlace de recuperación'}
                            </button>
                        </form>
                    </>
                )}
                <div className="flex items-center gap-3 my-4">
                    <div className="h-px flex-1 bg-neutral-200" />
                    <span className="w-1.5 h-1.5 rounded-full bg-parkea-600" />
                    <div className="h-px flex-1 bg-neutral-200" />
                </div>
                <div className="text-center">
                    <Link
                        to="/login"
                        className="inline-flex min-h-6 items-center gap-1 text-caption text-parkea-600 underline
hover:text-parkea-700"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        Volver a iniciar sesión
                    </Link>
                </div>
            </div>
        </main>
    );
}
