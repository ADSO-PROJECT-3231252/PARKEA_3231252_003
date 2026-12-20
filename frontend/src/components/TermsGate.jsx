import { startTransition, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { acceptTerms, getProfile } from '../services/userService';
import { loadErrorText, loadFailure, translateError } from '../utils/errorMessages';
import { TERMS_CONSENT_MESSAGES, TERMS_VERSION } from '../constants/terms';
import TermsText from './TermsText';
import TermsConsent from './TermsConsent';

const BUTTON = 'rounded-md px-5 py-2 text-label transition-colors';

// #376: an account that has not accepted the current terms (one from before
// them, or after a new version) sees them before anything else, in place of
// the page. Until it accepts, the API refuses everything except reading the
// profile and accepting, so the only other way out is signing out.
export default function TermsGate() {
    const { user, logoutUser, setTermsAccepted } = useAuth();
    const navigate = useNavigate();
    const heading = useRef(null);
    const [minor, setMinor] = useState(null);
    // #488: the account had accepted another version before
    const [updated, setUpdated] = useState(false);
    const [loadError, setLoadError] = useState(null);
    const [attempt, setAttempt] = useState(0);
    const [consent, setConsent] = useState({ acceptTerms: false, guardianConsent: false });
    const [errors, setErrors] = useState({});
    const [serverError, setServerError] = useState('');
    const [saving, setSaving] = useState(false);

    // The focus moves to the heading, so a screen reader says why the page changed
    useEffect(() => {
        heading.current?.focus();
    }, []);

    // An account with TI also declares the authorization of the legal
    // representative; the document comes from the profile, and so does the
    // version it accepted before (#488)
    useEffect(() => {
        let active = true;
        getProfile()
            .then(({ data }) => {
                if (!active) return;
                setMinor(data.user.documentType === 'TI');
                setUpdated(Boolean(data.user.termsVersion));
            })
            .catch((err) => active && setLoadError(loadFailure(err)));
        return () => {
            active = false;
        };
    }, [attempt]);

    function retry() {
        setLoadError(null);
        setAttempt((n) => n + 1);
    }

    function handleConsent(name, checked) {
        setConsent((prev) => ({ ...prev, [name]: checked }));
        setErrors((prev) => ({ ...prev, [name]: undefined }));
    }

    async function handleSubmit(event) {
        event.preventDefault();
        // aria-disabled lets the button still send the form. Before the
        // account loads there is no checkbox, so nothing can be sent either
        if (saving) return;
        setServerError('');
        const newErrors = {};
        if (!consent.acceptTerms) newErrors.acceptTerms = TERMS_CONSENT_MESSAGES.acceptTerms;
        if (minor && !consent.guardianConsent) newErrors.guardianConsent = TERMS_CONSENT_MESSAGES.guardianConsent;
        setErrors(newErrors);
        if (Object.keys(newErrors).length > 0) return;

        setSaving(true);
        // The account that accepts: if another tab changes the account while
        // the answer is on its way, the answer is not for the new one
        const accountId = user.id;
        try {
            await acceptTerms({ termsVersion: TERMS_VERSION, ...(minor && { guardianConsent: true }) });
            // The page that was asked for opens now, and loads its data again
            setTermsAccepted(accountId, true);
        } catch (err) {
            setServerError(translateError(err.response?.data?.code));
            setSaving(false);
        }
    }

    // Like the Header (HU-24 AC-04): both in one transition, so no protected
    // page renders without a user on the way to the home
    function handleLogout() {
        startTransition(() => {
            navigate('/', { replace: true });
            logoutUser();
        });
    }

    return (
        <div className="mx-auto w-[92%] max-w-3xl px-4 py-8 sm:px-6">
            <title>Términos y política de datos | PARKEA</title>
            <h1 ref={heading} tabIndex={-1} className="mb-2 font-display text-title uppercase text-neutral-900 focus:outline-none">
                Antes de <span className="text-parkea-600">seguir</span>
            </h1>
            <p className="mb-6 text-body text-neutral-700">
                Para usar PARKEA necesitamos que leas y aceptes los términos y la política de tratamiento de tus datos personales.
                {updated && ' Los actualizamos desde la última vez que los aceptaste: lo nuevo está al final, en «Cambios en estos términos».'}
            </p>

            <TermsText />

            <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-4 rounded-lg border border-neutral-200 bg-white p-4 sm:p-6">
                {minor === null && !loadError && (
                    <p role="status" className="text-body text-neutral-600">
                        Cargando…
                    </p>
                )}
                {loadError && (
                    <div role="alert" className="space-y-2">
                        <p className="text-body text-danger">{loadErrorText('No pudimos cargar tu cuenta.', loadError)}</p>
                        <button
                            type="button"
                            onClick={retry}
                            className="flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-label text-neutral-900 transition-colors hover:border-parkea-600 hover:text-parkea-600"
                        >
                            <RefreshCw className="h-4 w-4" aria-hidden="true" />
                            Reintentar
                        </button>
                    </div>
                )}
                {minor !== null && (
                    <TermsConsent minor={minor} values={consent} onChange={handleConsent} errors={errors} showLink={false} />
                )}

                {serverError && (
                    <p role="alert" className="motion-safe:animate-fade-in rounded-md bg-danger-soft px-3 py-2 text-caption text-danger">
                        {serverError}
                    </p>
                )}

                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                    <button
                        type="button"
                        onClick={handleLogout}
                        className={`${BUTTON} border border-neutral-200 text-neutral-900 hover:border-parkea-600 hover:text-parkea-600`}
                    >
                        Cerrar sesión
                    </button>
                    <button
                        type="submit"
                        aria-disabled={saving || minor === null || undefined}
                        className={`press ${BUTTON} bg-parkea-600 text-white hover:bg-parkea-700 aria-disabled:opacity-60 aria-disabled:hover:bg-parkea-600`}
                    >
                        {saving ? 'Guardando…' : 'Aceptar'}
                    </button>
                </div>
            </form>
        </div>
    );
}
