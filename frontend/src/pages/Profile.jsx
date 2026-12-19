import { getInitials } from '../utils/format';
import { useState, useEffect } from 'react';
import { User, Lock, Eye, EyeOff, Info, Calendar, Save, AlertCircle, RefreshCw } from 'lucide-react';
import { isNotEmpty, isValidPassword, normalizePhone, PASSWORD_MESSAGE } from '../utils/validators';
import { canSubmitName, isValidPhone, NAME_RULE_MESSAGE, PHONE_RULE_MESSAGE } from '../utils/personRules';
import { getProfile, updateProfile, changePassword } from '../services/userService';
import { loadErrorText, loadFailure, translateError } from '../utils/errorMessages';
import { useAuth } from '../hooks/useAuth';

const DOCUMENT_LABELS = {
    CC: 'Cédula de ciudadanía',
    TI: 'Tarjeta de identidad',
    CE: 'Cédula de extranjería',
    PASSPORT: 'Pasaporte',
};

const EMPTY_PASSWORD_FORM = { currentPassword: '', newPassword: '', confirmNewPassword: '' };

// #312: when the backend rejects a field (VALIDATION_ERROR with errors[].path),
// its message goes under that field, as in the registration form.
const SERVER_FIELD_MESSAGES = {
    fullName: NAME_RULE_MESSAGE,
    phone: PHONE_RULE_MESSAGE,
};

export default function Profile() {
    const { updateUser, updateToken } = useAuth();

    const [profile, setProfile] = useState(null);
    const [loadingProfile, setLoadingProfile] = useState(true);
    // #385: why the profile could not be read (see loadFailure), and the
    // counter that "Reintentar" bumps to read it again
    const [loadError, setLoadError] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);
    const [saving, setSaving] = useState(false);

    const [form, setForm] = useState({ fullName: '', phone: '' });
    const [profileErrors, setProfileErrors] = useState({});
    const [profileServerError, setProfileServerError] = useState('');
    const [profileSuccess, setProfileSuccess] = useState('');

    const [pwForm, setPwForm] = useState(EMPTY_PASSWORD_FORM);
    const [pwErrors, setPwErrors] = useState({});
    const [pwServerError, setPwServerError] = useState('');
    const [pwSuccess, setPwSuccess] = useState('');
    const [showCurrent, setShowCurrent] = useState(false);
    const [showNew, setShowNew] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);

    useEffect(() => {
        let active = true;
        getProfile()
            .then(({ data }) => {
                if (!active) return;
                setProfile(data.user);
                setForm({ fullName: data.user.fullName || '', phone: data.user.phone || '' });
            })
            .catch((err) => active && setLoadError(loadFailure(err)))
            .finally(() => active && setLoadingProfile(false));
        return () => {
            active = false;
        };
    }, [reloadKey]);

    const handleRetry = () => {
        setLoadingProfile(true);
        setLoadError(false);
        setReloadKey((key) => key + 1);
    };

    // Tracked separately (not just a combined "did anything change") so validation
    // and the save payload can each act only on the field that actually changed —
    // an account created before the 10-digit phone rule can have a legacy phone
    // that no longer matches it; editing just the name must not get blocked by,
    // or resend, a phone field nobody touched.
    const nameChanged = profile !== null && form.fullName !== (profile.fullName || '');
    const phoneChanged = profile !== null && normalizePhone(form.phone) !== normalizePhone(profile.phone);
    const profileChanged = nameChanged || phoneChanged;
    const passwordTouched = Boolean(
        pwForm.currentPassword || pwForm.newPassword || pwForm.confirmNewPassword
    );
    const hasChanges = profileChanged || passwordTouched;

    const handleProfileChange = (e) => {
        const { name, value } = e.target;
        setForm((prev) => ({ ...prev, [name]: value }));
    };

    const handlePwChange = (e) => {
        const { name, value } = e.target;
        setPwForm((prev) => ({ ...prev, [name]: value }));
    };

    // Only validates the field(s) that actually changed — an untouched field
    // (e.g. a legacy phone that predates the 10-digit rule) must not block
    // saving a change to the other one.
    const validateProfile = () => {
        const errors = {};
        if (nameChanged) {
            if (!isNotEmpty(form.fullName)) {
                errors.fullName = 'El nombre completo es obligatorio.';
            } else if (!canSubmitName(form.fullName)) {
                errors.fullName = NAME_RULE_MESSAGE;
            }
        }
        if (phoneChanged) {
            if (!isNotEmpty(form.phone)) {
                errors.phone = 'El teléfono es obligatorio.';
            } else if (!isValidPhone(normalizePhone(form.phone))) {
                errors.phone = PHONE_RULE_MESSAGE;
            }
        }
        setProfileErrors(errors);
        return Object.keys(errors).length === 0;
    };

    const validatePassword = () => {
        const errors = {};
        if (!isNotEmpty(pwForm.currentPassword)) {
            errors.currentPassword = 'La contraseña actual es obligatoria.';
        }
        if (!isNotEmpty(pwForm.newPassword)) {
            errors.newPassword = 'La nueva contraseña es obligatoria.';
        } else if (!isValidPassword(pwForm.newPassword)) {
            errors.newPassword = PASSWORD_MESSAGE;
        }
        if (!isNotEmpty(pwForm.confirmNewPassword)) {
            errors.confirmNewPassword = 'Confirma tu nueva contraseña.';
        } else if (pwForm.newPassword !== pwForm.confirmNewPassword) {
            errors.confirmNewPassword = 'Las contraseñas no coinciden.';
        }
        setPwErrors(errors);
        return Object.keys(errors).length === 0;
    };

    const handleSaveAll = async (e) => {
        e.preventDefault();
        // #412: the button is aria-disabled while it waits and while nothing changed,
        // so it keeps the focus after saving, and Enter or a click still arrives here
        if (saving || !hasChanges) return;
        setProfileServerError('');
        setProfileSuccess('');
        setPwServerError('');
        setPwSuccess('');

        // Validate both sections before sending anything, so every error shows at once
        // and nothing gets saved halfway.
        const profileValid = profileChanged ? validateProfile() : true;
        const passwordValid = passwordTouched ? validatePassword() : true;
        if (!profileValid || !passwordValid) return;

        setSaving(true);

        // AC-07: the password goes first. If it is rejected (e.g. the current
        // password is wrong), the profile is not saved either, so a failed
        // attempt never leaves the account half-updated.
        if (passwordTouched) {
            try {
                const { data } = await changePassword(pwForm);
                // #199: the token used until now stopped working with the
                // password change; the answer brings the new one
                if (data?.token) updateToken(data.token);
                setPwSuccess('Contraseña actualizada correctamente.');
                setPwForm(EMPTY_PASSWORD_FORM);
            } catch (err) {
                const code = err.response?.data?.code;
                if (code === 'CURRENT_PASSWORD_INCORRECT') {
                    setPwErrors((prev) => ({ ...prev, currentPassword: translateError(code) }));
                } else if (code === 'PASSWORD_UNCHANGED') {
                    setPwErrors((prev) => ({ ...prev, newPassword: translateError(code) }));
                } else {
                    setPwServerError(translateError(code));
                }
                setSaving(false);
                return;
            }
        }

        if (profileChanged) {
            try {
                // Only the field(s) that changed go in the request — sending an
                // untouched, legacy-invalid phone back would make the backend's own
                // validator reject the whole update for a field nobody edited.
                const payload = {};
                if (nameChanged) payload.fullName = form.fullName;
                if (phoneChanged) payload.phone = normalizePhone(form.phone);
                const { data } = await updateProfile(payload);
                setProfile((prev) => ({ ...prev, ...data.user }));
                setForm({ fullName: data.user.fullName || '', phone: data.user.phone || '' });
                updateUser({ fullName: data.user.fullName, phone: data.user.phone });
                setProfileSuccess('Perfil actualizado correctamente.');
            } catch (err) {
                const code = err.response?.data?.code;
                if (code === 'NAME_NOT_ALLOWED') {
                    setProfileErrors((prev) => ({ ...prev, fullName: translateError(code) }));
                } else if (code === 'VALIDATION_ERROR') {
                    const fieldErrors = {};
                    for (const { path } of err.response.data.errors ?? []) {
                        if (SERVER_FIELD_MESSAGES[path]) fieldErrors[path] = SERVER_FIELD_MESSAGES[path];
                    }
                    const markedAny = Object.keys(fieldErrors).length > 0;
                    setProfileErrors((prev) => ({ ...prev, ...fieldErrors }));
                    // "Revisa los campos marcados" only makes sense if a field was marked
                    setProfileServerError(translateError(markedAny ? code : 'INTERNAL_ERROR'));
                } else {
                    setProfileServerError(translateError(code));
                }
            }
        }

        setSaving(false);
    };

    if (loadingProfile) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-neutral-50">
                <title>Mi perfil | PARKEA</title>
                <p className="text-body text-neutral-600">Cargando perfil...</p>
            </div>
        );
    }

    // #385: without the profile there is nothing to edit, so the form is not shown
    if (loadError) {
        return (
            <div className="min-h-screen bg-neutral-50 px-4 py-8">
                <title>Mi perfil | PARKEA</title>
                <div className="max-w-4xl mx-auto">
                    <h1 className="font-display text-title text-neutral-900 uppercase">Mi perfil</h1>
                    <div role="alert" className="motion-safe:animate-fade-in mt-6 flex flex-col items-start gap-3 rounded-lg border border-danger-soft bg-danger-soft p-5">
                        <p className="flex items-center gap-2 text-body text-danger">
                            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {loadErrorText('No pudimos cargar tu perfil.', loadError)}
                        </p>
                        <button
                            type="button"
                            onClick={handleRetry}
                            className="flex items-center gap-1.5 rounded-md border border-danger px-3 py-1.5 text-label text-danger transition-colors hover:bg-white"
                        >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            Reintentar
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    const memberSince = profile?.createdAt
        ? new Date(profile.createdAt).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })
        : null;

    return (
        <div className="min-h-screen bg-neutral-50 px-4 py-8">
            <title>Mi perfil | PARKEA</title>
            <div className="max-w-4xl mx-auto">

                <h1 className="font-display text-title text-neutral-900 uppercase">Mi perfil</h1>
                <p className="font-sans text-body text-neutral-600 mb-6">
                    Consulta y actualiza tu información personal.
                </p>

                <form onSubmit={handleSaveAll} noValidate>
                    {/* #465: minmax(0, 1fr), so a long email never widens its column. With
                        a bigger text from 1024 px the panel keeps whole words, and a 1fr
                        column grew to the whole email: the box went up to 302 px out of
                        the card and the page scrolled sideways */}
                    <div className="bg-white rounded-lg shadow-sm border border-neutral-200 p-6 mb-6 grid grid-cols-1
                        md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] gap-6">

                        <div className="flex flex-col items-center text-center md:w-40">
                            <div className="w-20 h-20 rounded-full bg-parkea-600 text-white flex items-center
                                justify-center font-display text-title">
                                {getInitials(profile?.fullName)}
                            </div>
                            <p className="font-sans font-medium text-body text-neutral-900 mt-3">
                                {profile?.fullName}
                            </p>
                            {memberSince && (
                                <p className="flex items-center gap-1 text-caption text-neutral-600 mt-3">
                                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                                    Miembro desde {memberSince}
                                </p>
                            )}
                        </div>

                        <div className="space-y-4">
                            <div className="flex items-center gap-2 text-label font-medium text-neutral-700">
                                <User className="h-4 w-4" aria-hidden="true" />
                                Información personal
                            </div>

                            {profileServerError && (
                                <p role="alert" className="motion-safe:animate-fade-in text-caption text-danger bg-danger-soft rounded-md px-3 py-2">
                                    {profileServerError}
                                </p>
                            )}
                            {profileSuccess && (
                                <p role="status" className="motion-safe:animate-fade-in text-caption text-parkea-700 bg-parkea-50 rounded-md px-3 py-2">
                                    {profileSuccess}
                                </p>
                            )}

                            <div>
                                <label htmlFor="fullName" className="block text-label text-neutral-700 mb-1">
                                    Nombre completo
                                </label>
                                <input
                                    id="fullName"
                                    name="fullName"
                                    type="text"
                                    autoComplete="name"
                                    aria-required="true"
                                    value={form.fullName}
                                    onChange={handleProfileChange}
                                    aria-invalid={Boolean(profileErrors.fullName)}
                                    aria-describedby={profileErrors.fullName ? 'fullName-error' : undefined}
                                    className={`w-full rounded-md border px-3 py-2 text-body text-neutral-900
                                        focus:outline-none focus:ring-2 focus:ring-parkea-600 ${profileErrors.fullName
                                            ? 'border-danger'
                                            : 'border-neutral-200'
                                        }`}
                                />
                                {profileErrors.fullName && (
                                    <p id="fullName-error" role="alert" className="mt-1 text-caption text-danger">
                                        {profileErrors.fullName}
                                    </p>
                                )}
                            </div>

                            <div>
                                <label htmlFor="phone" className="block text-label text-neutral-700 mb-1">
                                    Teléfono
                                </label>
                                <input
                                    id="phone"
                                    name="phone"
                                    type="tel"
                                    autoComplete="tel"
                                    aria-required="true"
                                    value={form.phone}
                                    onChange={handleProfileChange}
                                    aria-invalid={Boolean(profileErrors.phone)}
                                    aria-describedby={profileErrors.phone ? 'phone-error' : undefined}
                                    className={`w-full rounded-md border px-3 py-2 text-body text-neutral-900
                                        focus:outline-none focus:ring-2 focus:ring-parkea-600 ${profileErrors.phone
                                            ? 'border-danger'
                                            : 'border-neutral-200'
                                        }`}
                                />
                                {profileErrors.phone && (
                                    <p id="phone-error" role="alert" className="mt-1 text-caption text-danger">
                                        {profileErrors.phone}
                                    </p>
                                )}
                            </div>
                        </div>

                        <div className="bg-parkea-50 rounded-md p-4 space-y-3 h-fit">
                            <div className="flex items-center gap-2 text-label font-medium text-parkea-700">
                                <Lock className="h-4 w-4" aria-hidden="true" />
                                Información no editable
                            </div>

                            <div>
                                <p className="text-label text-neutral-700 mb-1">Correo electrónico</p>
                                <p className="text-body text-neutral-600 bg-neutral-100 rounded-md px-3 py-2 wrap-anywhere">
                                    {profile?.email}
                                </p>
                            </div>
                            <div>
                                <p className="text-label text-neutral-700 mb-1">Tipo de documento</p>
                                <p className="text-body text-neutral-600 bg-neutral-100 rounded-md px-3 py-2">
                                    {DOCUMENT_LABELS[profile?.documentType] || profile?.documentType}
                                </p>
                            </div>
                            <div>
                                <p className="text-label text-neutral-700 mb-1">Número de documento</p>
                                <p className="text-body text-neutral-600 bg-neutral-100 rounded-md px-3 py-2">
                                    {profile?.documentNumber}
                                </p>
                            </div>

                            <p className="flex items-start gap-1.5 text-caption text-neutral-600">
                                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                Por seguridad, esta información no se puede editar.
                            </p>
                        </div>
                    </div>

                    <div className="bg-white rounded-lg shadow-sm border border-neutral-200 p-6 space-y-4">
                        <div className="flex items-center gap-2 text-label font-medium text-neutral-700">
                            <Lock className="h-4 w-4" aria-hidden="true" />
                            Cambiar contraseña
                        </div>
                        <p className="text-caption text-neutral-600 -mt-2">
                            Asegúrate de usar una contraseña segura que solo tú conozcas.
                        </p>

                        {pwServerError && (
                            <p role="alert" className="motion-safe:animate-fade-in text-caption text-danger bg-danger-soft rounded-md px-3 py-2">
                                {pwServerError}
                            </p>
                        )}
                        {pwSuccess && (
                            <p role="status" className="motion-safe:animate-fade-in text-caption text-parkea-700 bg-parkea-50 rounded-md px-3 py-2">
                                {pwSuccess}
                            </p>
                        )}

                        <div>
                            <label htmlFor="currentPassword" className="block text-label text-neutral-700 mb-1">
                                Contraseña actual
                            </label>
                            <div className="relative">
                                <input
                                    id="currentPassword"
                                    name="currentPassword"
                                    type={showCurrent ? 'text' : 'password'}
                                    autoComplete="current-password"
                                    placeholder="Ingresa tu contraseña actual"
                                    value={pwForm.currentPassword}
                                    onChange={handlePwChange}
                                    aria-invalid={Boolean(pwErrors.currentPassword)}
                                    aria-describedby={pwErrors.currentPassword ? 'currentPassword-error' : undefined}
                                    className={`w-full rounded-md border px-3 py-2 pr-9 text-body text-neutral-900
                                        placeholder:text-neutral-500 focus:outline-none focus:ring-2
                                        focus:ring-parkea-600 ${pwErrors.currentPassword
                                            ? 'border-danger'
                                            : 'border-neutral-200'
                                        }`}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowCurrent((v) => !v)}
                                    aria-label={showCurrent ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-600
                                        hover:text-neutral-700"
                                >
                                    {showCurrent ? <EyeOff className="h-4.5 w-4.5" aria-hidden="true" /> : <Eye className="h-4.5 w-4.5" aria-hidden="true" />}
                                </button>
                            </div>
                            {pwErrors.currentPassword && (
                                <p id="currentPassword-error" role="alert" className="mt-1 text-caption text-danger">
                                    {pwErrors.currentPassword}
                                </p>
                            )}
                        </div>

                        <div>
                            <label htmlFor="newPassword" className="block text-label text-neutral-700 mb-1">
                                Nueva contraseña
                            </label>
                            <div className="relative">
                                <input
                                    id="newPassword"
                                    name="newPassword"
                                    type={showNew ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    placeholder="Ingresa tu nueva contraseña"
                                    value={pwForm.newPassword}
                                    onChange={handlePwChange}
                                    aria-invalid={Boolean(pwErrors.newPassword)}
                                    aria-describedby={pwErrors.newPassword ? 'newPassword-error' : 'newPassword-hint'}
                                    className={`w-full rounded-md border px-3 py-2 pr-9 text-body text-neutral-900
                                        placeholder:text-neutral-500 focus:outline-none focus:ring-2
                                        focus:ring-parkea-600 ${pwErrors.newPassword
                                            ? 'border-danger'
                                            : 'border-neutral-200'
                                        }`}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowNew((v) => !v)}
                                    aria-label={showNew ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-600
                                        hover:text-neutral-700"
                                >
                                    {showNew ? <EyeOff className="h-4.5 w-4.5" aria-hidden="true" /> : <Eye className="h-4.5 w-4.5" aria-hidden="true" />}
                                </button>
                            </div>
                            {pwErrors.newPassword ? (
                                <p id="newPassword-error" role="alert" className="mt-1 text-caption text-danger">
                                    {pwErrors.newPassword}
                                </p>
                            ) : (
                                <p id="newPassword-hint" className="mt-1 text-caption text-neutral-600">
                                    {PASSWORD_MESSAGE}
                                </p>
                            )}
                        </div>

                        <div>
                            <label htmlFor="confirmNewPassword" className="block text-label text-neutral-700 mb-1">
                                Confirmar nueva contraseña
                            </label>
                            <div className="relative">
                                <input
                                    id="confirmNewPassword"
                                    name="confirmNewPassword"
                                    type={showConfirm ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    placeholder="Confirma tu nueva contraseña"
                                    value={pwForm.confirmNewPassword}
                                    onChange={handlePwChange}
                                    aria-invalid={Boolean(pwErrors.confirmNewPassword)}
                                    aria-describedby={
                                        pwErrors.confirmNewPassword ? 'confirmNewPassword-error' : undefined
                                    }
                                    className={`w-full rounded-md border px-3 py-2 pr-9 text-body text-neutral-900
                                        placeholder:text-neutral-500 focus:outline-none focus:ring-2
                                        focus:ring-parkea-600 ${pwErrors.confirmNewPassword
                                            ? 'border-danger'
                                            : 'border-neutral-200'
                                        }`}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowConfirm((v) => !v)}
                                    aria-label={showConfirm ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-600
                                        hover:text-neutral-700"
                                >
                                    {showConfirm ? <EyeOff className="h-4.5 w-4.5" aria-hidden="true" /> : <Eye className="h-4.5 w-4.5" aria-hidden="true" />}
                                </button>
                            </div>
                            {pwErrors.confirmNewPassword && (
                                <p id="confirmNewPassword-error" role="alert" className="mt-1 text-caption text-danger">
                                    {pwErrors.confirmNewPassword}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="flex justify-center mt-6">
                        <button
                            type="submit"
                            aria-disabled={saving || !hasChanges || undefined}
                            className="press inline-flex items-center justify-center gap-2 w-full max-w-md rounded-md
                                bg-parkea-600 text-white text-label font-medium px-6 py-2.5 hover:bg-parkea-700
                                aria-disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:hover:bg-parkea-600"
                        >
                            <Save className="h-4 w-4" aria-hidden="true" />
                            {saving ? 'Guardando...' : 'Guardar cambios'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
