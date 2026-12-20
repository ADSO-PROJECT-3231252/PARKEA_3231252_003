import { useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw, Send } from 'lucide-react';
import { getZoneAdminsForPanel, inviteFromPanel } from '../services/zoneInvitationService';
import { loadErrorText, loadFailure, translateError } from '../utils/errorMessages';
import { zoneInputClass as inputClass } from '../utils/zoneForm';
import { EMAIL_MAX_LENGTH, INVITE_SENT, inviteEmailError, invitationDate } from '../utils/zoneInvitations';

const ROW = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-neutral-100 py-3';

// HU-38 (#494): "Administradores" of a zone in "Mi parqueadero". The zone
// administrator sees who administers it and the invitations that were
// accepted and wait for the super admin, by short name (HU-34 AC-05: never an
// email), and invites another account. Only the super admin removes one.
export default function MyParkingAdmins({ zoneId }) {
    const [data, setData] = useState(null);
    const [failure, setFailure] = useState(false);
    const [version, setVersion] = useState(0);
    const [email, setEmail] = useState('');
    const [fieldError, setFieldError] = useState('');
    const [generalError, setGeneralError] = useState('');
    const [notice, setNotice] = useState('');
    const [noticeCount, setNoticeCount] = useState(0);
    const [sending, setSending] = useState(false);
    const busy = useRef(false);
    const titleRef = useRef(null);
    const inputRef = useRef(null);
    const feedbackRef = useRef(null);

    useEffect(() => {
        let active = true;
        getZoneAdminsForPanel(zoneId)
            .then(({ data: body }) => {
                if (active) setData(body);
            })
            .catch((error) => {
                if (active) setFailure(loadFailure(error));
            });
        return () => {
            active = false;
        };
    }, [zoneId, version]);

    useEffect(() => {
        if (notice || generalError) feedbackRef.current?.focus();
    }, [notice, generalError, noticeCount]);

    const retry = () => {
        setFailure(false);
        setData(null);
        titleRef.current?.focus();
        setVersion((value) => value + 1);
    };

    const showFieldError = (message) => {
        setFieldError(message);
        inputRef.current?.focus();
    };

    async function handleSubmit(event) {
        event.preventDefault();
        if (busy.current) return;
        setNotice('');
        setGeneralError('');
        const error = inviteEmailError(email);
        if (error) {
            showFieldError(error);
            return;
        }
        busy.current = true;
        setSending(true);
        try {
            await inviteFromPanel(zoneId, email.trim());
            setEmail('');
            setFieldError('');
            setNotice(INVITE_SENT);
            setNoticeCount((count) => count + 1);
        } catch (err) {
            const code = err.response?.data?.code;
            if (code === 'ZONE_INVITATION_SELF') showFieldError(translateError(code));
            else if (code === 'VALIDATION_ERROR') showFieldError('Escribe un correo válido.');
            else setGeneralError(translateError(code));
        } finally {
            busy.current = false;
            setSending(false);
        }
    }

    const admins = data?.admins ?? [];
    const waiting = data?.awaitingApproval ?? [];

    return (
        <section aria-labelledby="zone-admins-title" className="rounded-lg border border-neutral-200 bg-white p-5 sm:p-6">
            <h2 id="zone-admins-title" ref={titleRef} tabIndex={-1} className="text-subtitle font-display uppercase text-neutral-900">
                Administradores
            </h2>
            <p className="mt-1 text-body text-neutral-600">Las personas que administran esta zona con su propia cuenta.</p>

            {!data && !failure && <p role="status" className="mt-4 text-body text-neutral-600">Cargando los administradores…</p>}

            {failure && (
                <div role="alert" className="motion-safe:animate-fade-in mt-4 rounded-lg border border-danger-soft bg-danger-soft p-4">
                    <p className="flex items-center gap-2 text-body text-danger">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {loadErrorText('No pudimos cargar los administradores.', failure)}
                    </p>
                    <button
                        type="button"
                        onClick={retry}
                        className="mt-3 flex min-h-11 items-center gap-2 rounded-md border border-danger px-3 text-label text-danger"
                    >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Reintentar
                    </button>
                </div>
            )}

            {data && (
                <>
                    <ul className="mt-4" aria-label="Administradores de la zona">
                        {admins.map((admin) => (
                            <li key={admin.id} className={ROW}>
                                <span className="text-body font-medium text-neutral-900 wrap-anywhere">
                                    {admin.you ? `${admin.name} (tú)` : admin.name}
                                </span>
                                <span className="text-caption text-neutral-600">Desde el {invitationDate(admin.since)}</span>
                            </li>
                        ))}
                    </ul>

                    {waiting.length > 0 && (
                        <>
                            <h3 className="mt-4 text-label font-display uppercase text-neutral-900">Esperando aprobación</h3>
                            <ul className="mt-1" aria-label="Invitaciones esperando aprobación">
                                {waiting.map((invitation) => (
                                    <li key={invitation.id} className={ROW}>
                                        <span className="text-body font-medium text-neutral-900 wrap-anywhere">{invitation.name}</span>
                                        <span className="text-caption text-neutral-600">
                                            Aceptó la invitación el {invitationDate(invitation.acceptedAt)}. El administrador de PARKEA la revisará.
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </>
            )}

            <form onSubmit={handleSubmit} noValidate className="mt-5 border-t border-neutral-200 pt-4">
                <h3 className="text-label font-display uppercase text-neutral-900">Invitar a otra persona</h3>
                <label htmlFor="zone-invite-email" className="mt-3 block text-label font-medium text-neutral-900">
                    Correo de la persona <span className="text-danger" aria-hidden="true">*</span>
                </label>
                <div className="mt-1 flex flex-wrap gap-3">
                    <input
                        ref={inputRef}
                        id="zone-invite-email"
                        type="email"
                        autoComplete="off"
                        maxLength={EMAIL_MAX_LENGTH + 20}
                        required
                        readOnly={sending}
                        value={email}
                        onChange={(event) => {
                            setEmail(event.target.value);
                            setFieldError('');
                        }}
                        aria-invalid={Boolean(fieldError)}
                        aria-describedby={fieldError ? 'zone-invite-help zone-invite-error' : 'zone-invite-help'}
                        className={`min-w-0 flex-[1_1_16rem] ${inputClass(fieldError)}`}
                    />
                    <button
                        type="submit"
                        aria-disabled={sending || undefined}
                        className="press flex min-h-11 items-center gap-2 rounded-md bg-parkea-600 px-5 text-label font-medium text-white hover:bg-parkea-700 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
                    >
                        <Send className="h-4 w-4" aria-hidden="true" />
                        {sending ? 'Invitando…' : 'Invitar'}
                    </button>
                </div>
                <p id="zone-invite-help" className="mt-1 text-caption text-neutral-600">
                    Debe tener una cuenta en PARKEA. Tendrá 7 días para aceptar, y después el administrador de PARKEA revisará la invitación.
                </p>
                {fieldError && (
                    <p id="zone-invite-error" role="alert" className="mt-1 text-caption text-danger">{fieldError}</p>
                )}
                {generalError && (
                    <p role="alert" ref={feedbackRef} tabIndex={-1} className="motion-safe:animate-fade-in mt-3 rounded-md bg-danger-soft p-3 text-danger">{generalError}</p>
                )}
                {notice && (
                    <p role="status" ref={feedbackRef} tabIndex={-1} className="motion-safe:animate-fade-in mt-3 rounded-md bg-parkea-50 px-3 py-2 text-body text-parkea-700">
                        {notice}
                    </p>
                )}
            </form>

            <p className="mt-4 text-caption text-neutral-600">Solo el administrador de PARKEA puede quitar a un administrador de esta zona.</p>
        </section>
    );
}
