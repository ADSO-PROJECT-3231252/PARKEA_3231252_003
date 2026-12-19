import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { isValidEmail, isNotEmpty, isValidPassword, normalizePhone, PASSWORD_MESSAGE } from '../utils/validators';
import { canSubmitName, isValidPhone, NAME_RULE_MESSAGE, PHONE_RULE_MESSAGE } from '../utils/personRules';
import { register } from '../services/authService';
import logo from '../assets/logo.webp';
import carImage from '../assets/car_register.webp';
import DecorativeImage from '../components/DecorativeImage';
import { Eye, EyeOff } from 'lucide-react';
import { translateError } from '../utils/errorMessages';
import TermsConsent from '../components/TermsConsent';
import { TERMS_CONSENT_MESSAGES, TERMS_VERSION } from '../constants/terms';

const DOCUMENT_TYPES = [
    { value: 'CC', label: 'CC' },
    { value: 'TI', label: 'TI' },
    { value: 'CE', label: 'CE' },
    { value: 'PASSPORT', label: 'Pasaporte' },
];

// Length limits agreed with the team. The inputs enforce them with maxLength,
// which counts the same as the backend for these two fields. The password has
// no maxLength: isValidPassword counts it like the backend (#388).
const MAX_LENGTH = {
    documentNumber: 15,
    email: 100,
};

// When the backend rejects a field that passed the checks here (e.g. an email like
// "juan..perez@gmail.com"), it answers VALIDATION_ERROR with the failing fields in
// errors[].path. Each one is shown inline on its own field, so the user knows what
// to fix instead of seeing only the general message.
const SERVER_FIELD_MESSAGES = {
    documentNumber: 'El documento solo debe contener letras y números.',
    fullName: NAME_RULE_MESSAGE,
    email: 'Ingresa un correo válido.',
    password: PASSWORD_MESSAGE,
    confirmPassword: 'Las contraseñas no coinciden.',
    phone: PHONE_RULE_MESSAGE,
    ...TERMS_CONSENT_MESSAGES,
};

const EMAIL_TAKEN = translateError('EMAIL_ALREADY_REGISTERED');

export default function Register() {
    const [form, setForm] = useState({
        documentType: 'CC',
        documentNumber: '',
        fullName: '',
        email: '',
        password: '',
        confirmPassword: '',
        phone: '',
    });
    // #376: the checkboxes of the terms, unchecked until the person checks them
    const [consent, setConsent] = useState({ acceptTerms: false, guardianConsent: false });
    const [errors, setErrors] = useState({});
    const [serverError, setServerError] = useState('');
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    const navigate = useNavigate();

    const handleChange = (e) => {
        const { name, value } = e.target;
        // #376: between TI and another document the checkboxes declare
        // something else (being of age, or the authorization of the legal
        // representative), so they are unchecked again: a box is never left
        // checked with a text the person did not read
        if (name === 'documentType' && (value === 'TI') !== (form.documentType === 'TI')) {
            setConsent({ acceptTerms: false, guardianConsent: false });
        }
        setForm((prev) => ({ ...prev, [name]: value }));
        // The field's error goes away as soon as the user starts correcting it.
        // Everything is validated again on submit.
        setErrors((prev) => {
            if (!prev[name]) return prev;
            const next = { ...prev };
            delete next[name];
            return next;
        });
    };

    const handleConsent = (name, checked) => {
        setConsent((prev) => ({ ...prev, [name]: checked }));
        setErrors((prev) => {
            if (!prev[name]) return prev;
            const next = { ...prev };
            delete next[name];
            return next;
        });
    };

    // #376: a person with TI is a minor, who also declares the authorization
    // of the legal representative
    const minor = form.documentType === 'TI';

    const validate = () => {
        const newErrors = {};

        if (!isNotEmpty(form.documentNumber)) {
            newErrors.documentNumber = 'El número de documento es obligatorio.';
        } else if (!/^[a-zA-Z0-9]+$/.test(form.documentNumber)) {
            newErrors.documentNumber = 'El documento solo debe contener letras y números.';
        }

        if (!isNotEmpty(form.fullName)) {
            newErrors.fullName = 'El nombre completo es obligatorio.';
        } else if (!canSubmitName(form.fullName)) {
            newErrors.fullName = NAME_RULE_MESSAGE;
        }

        if (!isNotEmpty(form.email)) {
            newErrors.email = 'El correo es obligatorio.';
        } else if (!isValidEmail(form.email)) {
            newErrors.email = 'Ingresa un correo válido.';
        }

        if (!isNotEmpty(form.password)) {
            newErrors.password = 'La contraseña es obligatoria.';
        } else if (!isValidPassword(form.password)) {
            newErrors.password = PASSWORD_MESSAGE;
        }

        if (!isNotEmpty(form.confirmPassword)) {
            newErrors.confirmPassword = 'Confirma tu contraseña.';
        } else if (form.password !== form.confirmPassword) {
            newErrors.confirmPassword = 'Las contraseñas no coinciden.';
        }

        if (!isNotEmpty(form.phone)) {
            newErrors.phone = 'El teléfono es obligatorio.';
        } else if (!isValidPhone(normalizePhone(form.phone))) {
            newErrors.phone = PHONE_RULE_MESSAGE;
        }

        if (!consent.acceptTerms) {
            newErrors.acceptTerms = TERMS_CONSENT_MESSAGES.acceptTerms;
        }
        if (minor && !consent.guardianConsent) {
            newErrors.guardianConsent = TERMS_CONSENT_MESSAGES.guardianConsent;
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
            await register({
                documentType: form.documentType,
                documentNumber: form.documentNumber,
                fullName: form.fullName,
                email: form.email,
                phone: normalizePhone(form.phone),
                password: form.password,
                confirmPassword: form.confirmPassword,
                // #376: the version this page shows, so the API knows which
                // text was accepted
                acceptTerms: consent.acceptTerms,
                termsVersion: TERMS_VERSION,
                ...(minor && { guardianConsent: consent.guardianConsent }),
            });
            // HU-30 (AC-01): the account is not verified yet, so the next
            // screen asks to open the email instead of signing in
            navigate('/verify-email/sent', { state: { email: form.email.trim() } });
        } catch (err) {
            const code = err.response?.data?.code;

            if (code === 'NAME_NOT_ALLOWED') {
                setErrors((prev) => ({ ...prev, fullName: translateError(code) }));
            } else if (code === 'EMAIL_ALREADY_REGISTERED') {
                setErrors((prev) => ({ ...prev, email: translateError(code) }));
            } else if (code === 'DOCUMENT_ALREADY_REGISTERED') {
                setErrors((prev) => ({ ...prev, documentNumber: translateError(code) }));
            } else if (code === 'VALIDATION_ERROR') {
                const fieldErrors = {};
                for (const { path } of err.response.data.errors ?? []) {
                    if (SERVER_FIELD_MESSAGES[path]) fieldErrors[path] = SERVER_FIELD_MESSAGES[path];
                }
                const markedAny = Object.keys(fieldErrors).length > 0;
                setErrors((prev) => ({ ...prev, ...fieldErrors }));
                // "Revisa los campos marcados" only makes sense if a field was marked.
                setServerError(translateError(markedAny ? code : 'INTERNAL_ERROR'));
            } else {
                setServerError(translateError(code));
            }
        } finally {
            setLoading(false);
        }
    };

    // #431: pb-20 leaves room at the end of the page for the button of the
    // accessibility panel, which has no footer to sit over here
    return (
        <main className="min-h-screen flex items-center justify-center bg-neutral-50 px-4 pt-3 pb-20">
            <title>Crear cuenta | PARKEA</title>
            <div className="motion-safe:animate-fade-up w-full max-w-5xl bg-white rounded-lg shadow-sm border border-neutral-200 flex flex-col md:flex-row overflow-hidden">
                {/* Form column */}
                <div className="flex-1 px-5 py-4">
                    <div className="flex flex-col items-center mb-1">
                        <img src={logo} alt="PARKEA" className="h-15 w-auto object-contain" />
                    </div>

                    <div className="text-center mb-1.5">
                        <h1 className="font-display text-title text-neutral-900 uppercase">
                            Crear <span className="text-parkea-600">cuenta</span>
                        </h1>
                        <p className="font-sans text-body text-neutral-600 mt-1">
                            Completa tus datos para comenzar a usar PARKEA
                        </p>
                    </div>

                    {serverError && (
                        <p role="alert" className="motion-safe:animate-fade-in mb-2 text-caption text-danger bg-danger-soft rounded-md px-3 py-2 text-center">
                            {serverError}
                        </p>
                    )}

                    <form onSubmit={handleSubmit} noValidate className="space-y-1.5">
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label htmlFor="documentType" className="flex min-h-10 items-end font-sans text-label text-neutral-700 mb-0.5 sm:min-h-0 sm:block">
                                    Tipo de documento
                                </label>
                                <select
                                    id="documentType"
                                    name="documentType"
                                    value={form.documentType}
                                    onChange={handleChange}
                                    className="w-full rounded-md border border-neutral-200 px-3 py-1.5 font-sans text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600"
                                >
                                    {DOCUMENT_TYPES.map((opt) => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label htmlFor="documentNumber" className="flex min-h-10 items-end font-sans text-label text-neutral-700 mb-0.5 sm:min-h-0 sm:block">
                                    Número de documento
                                </label>
                                <input
                                    id="documentNumber"
                                    name="documentNumber"
                                    maxLength={MAX_LENGTH.documentNumber}
                                    type="text"
                                    aria-required="true"
                                    placeholder="1234567890"
                                    value={form.documentNumber}
                                    onChange={handleChange}
                                    aria-invalid={Boolean(errors.documentNumber)}
                                    aria-describedby={errors.documentNumber ? 'documentNumber-error' : undefined}
                                    className={`w-full rounded-md border px-3 py-1.5 font-sans text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.documentNumber ? 'border-danger' : 'border-neutral-200'
                                        }`}
                                />
                                {errors.documentNumber && (
                                    <p id="documentNumber-error" role="alert" className="mt-0.5 text-caption text-danger">
                                        {errors.documentNumber}
                                    </p>
                                )}
                            </div>
                        </div>

                        <div>
                            <label htmlFor="fullName" className="block font-sans text-label text-neutral-700 mb-0.5">
                                Nombre completo
                            </label>
                            <input
                                id="fullName"
                                name="fullName"
                                type="text"
                                autoComplete="name"
                                aria-required="true"
                                placeholder="Ej. Juan Pérez"
                                value={form.fullName}
                                onChange={handleChange}
                                aria-invalid={Boolean(errors.fullName)}
                                aria-describedby={errors.fullName ? 'fullName-error' : undefined}
                                className={`w-full rounded-md border px-3 py-1.5 font-sans text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.fullName ? 'border-danger' : 'border-neutral-200'
                                    }`}
                            />
                            {errors.fullName && (
                                <p id="fullName-error" role="alert" className="mt-0.5 text-caption text-danger">
                                    {errors.fullName}
                                </p>
                            )}
                        </div>

                        <div>
                            <label htmlFor="email" className="block font-sans text-label text-neutral-700 mb-0.5">
                                Correo electrónico
                            </label>
                            <input
                                id="email"
                                name="email"
                                maxLength={MAX_LENGTH.email}
                                type="email"
                                autoComplete="email"
                                aria-required="true"
                                placeholder="ejemplo@correo.com"
                                value={form.email}
                                onChange={handleChange}
                                aria-invalid={Boolean(errors.email)}
                                aria-describedby={errors.email ? 'email-error' : undefined}
                                className={`w-full rounded-md border px-3 py-1.5 font-sans text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.email ? 'border-danger' : 'border-neutral-200'
                                    }`}
                            />
                            {errors.email && (
                                <p id="email-error" role="alert" className="mt-0.5 text-caption text-danger">
                                    {errors.email}
                                </p>
                            )}
                            {/* HU-30: the email may belong to an account that is still waiting to be confirmed */}
                            {errors.email === EMAIL_TAKEN && (
                                <p className="mt-0.5 text-caption text-neutral-600">
                                    ¿Aún no confirmas tu correo?{' '}
                                    <Link to="/verify-email/resend" className="text-parkea-600 underline hover:text-parkea-700">
                                        Pide un nuevo enlace
                                    </Link>
                                </p>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label htmlFor="password" className="flex min-h-10 items-end font-sans text-label text-neutral-700 mb-0.5 sm:min-h-0 sm:block">
                                    Contraseña
                                </label>
                                <div className="relative">
                                    <input
                                        id="password"
                                        name="password"
                                        type={showPassword ? 'text' : 'password'}
                                        autoComplete="new-password"
                                        aria-required="true"
                                        value={form.password}
                                        onChange={handleChange}
                                        aria-invalid={Boolean(errors.password)}
                                        aria-describedby={errors.password ? 'password-error' : 'password-hint'}
                                        className={`w-full rounded-md border px-3 py-1.5 pr-9 font-sans text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.password ? 'border-danger' : 'border-neutral-200'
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
                                    <p id="password-error" role="alert" className="mt-0.5 text-caption text-danger">
                                        {errors.password}
                                    </p>
                                )}
                            </div>

                            <div>
                                <label htmlFor="confirmPassword" className="flex min-h-10 items-end font-sans text-label text-neutral-700 mb-0.5 sm:min-h-0 sm:block">
                                    Confirmar contraseña
                                </label>
                                <div className="relative">
                                    <input
                                        id="confirmPassword"
                                        name="confirmPassword"
                                        type={showConfirmPassword ? 'text' : 'password'}
                                        autoComplete="new-password"
                                        aria-required="true"
                                        value={form.confirmPassword}
                                        onChange={handleChange}
                                        aria-invalid={Boolean(errors.confirmPassword)}
                                        aria-describedby={errors.confirmPassword ? 'confirmPassword-error' : undefined}
                                        className={`w-full rounded-md border px-3 py-1.5 pr-9 font-sans text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.confirmPassword ? 'border-danger' : 'border-neutral-200'
                                            }`}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowConfirmPassword((v) => !v)}
                                        aria-label={showConfirmPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-600 hover:text-neutral-700"
                                    >
                                        {showConfirmPassword ? (
                                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                                        ) : (
                                            <Eye className="h-4 w-4" aria-hidden="true" />
                                        )}
                                    </button>
                                </div>
                                {errors.confirmPassword && (
                                    <p id="confirmPassword-error" role="alert" className="mt-0.5 text-caption text-danger">
                                        {errors.confirmPassword}
                                    </p>
                                )}
                            </div>
                        </div>

                        {!errors.password && !errors.confirmPassword && (
                            <p id="password-hint" className="-mt-1 text-caption text-neutral-600">
                                {PASSWORD_MESSAGE}
                            </p>
                        )}

                        <div>
                            <label htmlFor="phone" className="block font-sans text-label text-neutral-700 mb-0.5">
                                Teléfono
                            </label>
                            <input
                                id="phone"
                                name="phone"
                                type="tel"
                                autoComplete="tel"
                                aria-required="true"
                                placeholder="300 123 4567"
                                value={form.phone}
                                onChange={handleChange}
                                aria-invalid={Boolean(errors.phone)}
                                aria-describedby={errors.phone ? 'phone-error' : undefined}
                                className={`w-full rounded-md border px-3 py-1.5 font-sans text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${errors.phone ? 'border-danger' : 'border-neutral-200'
                                    }`}
                            />
                            {errors.phone && (
                                <p id="phone-error" role="alert" className="mt-0.5 text-caption text-danger">
                                    {errors.phone}
                                </p>
                            )}
                        </div>

                        <TermsConsent minor={minor} values={consent} onChange={handleConsent} errors={errors} />

                        <button
                            type="submit"
                            aria-disabled={loading || undefined}
                            className="press w-full rounded-md bg-parkea-600 text-white font-sans font-medium py-2 hover:bg-parkea-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-parkea-600 transition aria-disabled:opacity-60 aria-disabled:hover:bg-parkea-600"
                        >
                            {loading ? 'Creando cuenta...' : 'Crear cuenta'}
                        </button>

                        <p className="text-center text-body text-neutral-600">
                            ¿Ya tienes cuenta?{' '}
                            <Link to="/login" className="text-parkea-600 font-medium underline hover:text-parkea-700">
                                Inicia sesión
                            </Link>
                        </p>
                    </form>
                </div>
                {/* Decorative column, hidden on phones (AC-04) */}
                <div className="hidden md:flex md:w-[380px] flex-col items-center justify-center gap-4 bg-parkea-50 p-6 text-center">
                    <DecorativeImage src={carImage} minWidth="48rem" className="w-full max-w-[280px] object-contain" />
                    <h2 className="font-display text-subtitle text-neutral-900">
                        Reserva tu espacio al instante
                    </h2>
                    <p className="font-sans text-caption text-neutral-600">
                        Evita vueltas innecesarias, asegura tu parqueadero antes de salir de casa y paga de forma digital.
                    </p>
                    <div className="flex gap-2">
                        <span className="text-caption text-parkea-700 bg-parkea-100 rounded-full px-3 py-1">100% Seguro</span>
                        <span className="text-caption text-parkea-700 bg-parkea-100 rounded-full px-3 py-1">Acceso Rápido</span>
                    </div>
                </div>
            </div>
        </main>
    );
}
