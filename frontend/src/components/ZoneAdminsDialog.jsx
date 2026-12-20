import { useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw, Send, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { getZoneAdmins, inviteToZone, removeZoneAdmin } from '../services/zoneInvitationService';
import { loadErrorText, loadFailure, translateError } from '../utils/errorMessages';
import { zoneInputClass as inputClass } from '../utils/zoneForm';
import { EMAIL_MAX_LENGTH, INVITE_SENT, inviteEmailError, invitationDate, invitationDateTime } from '../utils/zoneInvitations';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), a[href]';
const ROW = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-neutral-100 py-3';

// HU-38 (#494): "Administradores" of a zone for the super admin, from
// "Zonas": who administers it (full name and email), its open invitations,
// inviting someone (the acceptance is enough) and removing an administrator
// from this zone only (AC-05).
export default function ZoneAdminsDialog({ zone, onClose }) {
    const dialogRef = useRef(null);
    const titleRef = useRef(null);
    const inputRef = useRef(null);
    const feedbackRef = useRef(null);
    const previous = useRef(null);
    const onCloseRef = useRef(onClose);
    const [data, setData] = useState(null);
    const [failure, setFailure] = useState(false);
    const [version, setVersion] = useState(0);
    const [email, setEmail] = useState('');
    const [fieldError, setFieldError] = useState('');
    const [notice, setNotice] = useState(null);
    const [noticeCount, setNoticeCount] = useState(0);
    const [sending, setSending] = useState(false);
    // The administrator being removed: the dialog asks first, in place
    const [removing, setRemoving] = useState(null);
    const [removeError, setRemoveError] = useState('');
    const busy = useRef(false);
    const confirmTitleRef = useRef(null);
    const reloadTimer = useRef(null);

    useBodyScrollLock(Boolean(zone));

    useEffect(() => {
        onCloseRef.current = onClose;
    });

    useEffect(() => {
        if (!zone) return undefined;
        previous.current = document.activeElement;
        titleRef.current?.focus();
        function handleKeyDown(event) {
            if (event.key === 'Escape') {
                if (!busy.current) onCloseRef.current();
                return;
            }
            if (event.key !== 'Tab') return;
            const focusable = dialogRef.current?.querySelectorAll(FOCUSABLE);
            if (!focusable || focusable.length === 0) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            // The focus never leaves the dialog, also when the button that
            // had it is gone
            if (!dialogRef.current.contains(document.activeElement)) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            } else if (event.shiftKey && (document.activeElement === first || document.activeElement === titleRef.current)) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            clearTimeout(reloadTimer.current);
            previous.current?.focus();
        };
    }, [zone]);

    useEffect(() => {
        if (!zone) return undefined;
        let active = true;
        getZoneAdmins(zone.id)
            .then(({ data: body }) => {
                if (active) {
                    setData(body);
                    setFailure(false);
                }
            })
            .catch((error) => {
                if (active) setFailure(loadFailure(error));
            });
        return () => {
            active = false;
        };
    }, [zone, version]);

    useEffect(() => {
        if (notice) feedbackRef.current?.focus();
    }, [notice, noticeCount]);

    // Asking before removing replaces the list: the focus goes to the question
    useEffect(() => {
        if (removing) confirmTitleRef.current?.focus();
    }, [removing]);

    if (!zone) return null;

    const reload = () => setVersion((value) => value + 1);
    const close = () => {
        if (!busy.current) onClose();
    };
    const cancelRemove = () => {
        setRemoving(null);
        setRemoveError('');
        // The list comes back; the focus goes to the title
        titleRef.current?.focus();
    };
    const say = (text, kind = 'status') => {
        setNotice({ text, kind });
        setNoticeCount((count) => count + 1);
    };

    async function handleInvite(event) {
        event.preventDefault();
        if (busy.current) return;
        setNotice(null);
        const error = inviteEmailError(email);
        if (error) {
            setFieldError(error);
            inputRef.current?.focus();
            return;
        }
        busy.current = true;
        setSending(true);
        try {
            await inviteToZone(zone.id, email.trim());
            setEmail('');
            setFieldError('');
            say(INVITE_SENT);
            // The API saves the invitation just after its answer: the list is
            // read again a moment later, to show it among the Pending ones
            clearTimeout(reloadTimer.current);
            reloadTimer.current = setTimeout(reload, 1500);
        } catch (err) {
            const code = err.response?.data?.code;
            if (code === 'ZONE_INVITATION_SELF' || code === 'VALIDATION_ERROR') {
                setFieldError(code === 'VALIDATION_ERROR' ? 'Escribe un correo válido.' : translateError(code));
                inputRef.current?.focus();
            } else {
                say(translateError(code), 'alert');
            }
        } finally {
            busy.current = false;
            setSending(false);
        }
    }

    async function confirmRemove() {
        if (busy.current || !removing) return;
        busy.current = true;
        setSending(true);
        setRemoveError('');
        try {
            await removeZoneAdmin(zone.id, removing.id);
            say(`Quitaste a ${removing.fullName} como administrador de ${zone.name}.`);
            setRemoving(null);
            reload();
        } catch (err) {
            const code = err.response?.data?.code;
            if (code === 'ZONE_ADMIN_NOT_FOUND') {
                say(translateError(code), 'alert');
                setRemoving(null);
                reload();
            } else {
                setRemoveError(translateError(code));
            }
        } finally {
            busy.current = false;
            setSending(false);
        }
    }

    const admins = data?.admins ?? [];
    const invitations = data?.invitations ?? [];

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
            <div className="motion-safe:animate-fade-in absolute inset-0 bg-neutral-900/50" aria-hidden="true" onClick={close} />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="zone-admins-dialog-title"
                className="motion-safe:animate-dialog-in relative flex max-h-full w-full max-w-2xl flex-col overflow-y-auto rounded-lg bg-white p-6 shadow-lg wrap-anywhere"
            >
                <div className="flex items-start justify-between gap-3">
                    <h2 id="zone-admins-dialog-title" ref={titleRef} tabIndex={-1} className="text-title font-display uppercase text-neutral-900 focus:outline-none">
                        Administradores de {zone.name}
                    </h2>
                    <button
                        type="button"
                        onClick={close}
                        aria-label="Cerrar"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                </div>

                {notice && (
                    <p
                        role={notice.kind}
                        ref={feedbackRef}
                        tabIndex={-1}
                        className={`motion-safe:animate-fade-in mt-3 rounded-md px-3 py-2 text-body ${notice.kind === 'alert' ? 'bg-danger-soft text-danger' : 'bg-parkea-50 text-parkea-700'}`}
                    >
                        {notice.text}
                    </p>
                )}

                {removing ? (
                    <section aria-labelledby="remove-admin-title" className="mt-4 rounded-md border border-danger-soft bg-white p-4">
                        <h3 id="remove-admin-title" ref={confirmTitleRef} tabIndex={-1} className="text-subtitle font-display uppercase text-neutral-900 focus:outline-none">Quitar administrador</h3>
                        <p className="mt-2 text-body text-neutral-800">
                            Vas a quitar a {removing.fullName} como administrador de {zone.name}. Si no le quedan zonas, sigue siendo administrador de zona y verá su panel vacío. Sus vehículos y reservas no cambian.
                        </p>
                        {removeError && <p role="alert" className="mt-2 text-body text-danger">{removeError}</p>}
                        <div className="mt-4 flex flex-wrap justify-end gap-3">
                            <button
                                type="button"
                                onClick={cancelRemove}
                                className="min-h-11 rounded-md border border-neutral-300 px-4 text-label text-neutral-800"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={confirmRemove}
                                aria-disabled={sending || undefined}
                                className="min-h-11 rounded-md bg-danger px-4 text-label font-medium text-white aria-disabled:opacity-60"
                            >
                                {sending ? 'Quitando…' : 'Quitar administrador'}
                            </button>
                        </div>
                    </section>
                ) : (
                    <>
                        {!data && !failure && <p role="status" className="mt-4 text-body text-neutral-600">Cargando los administradores…</p>}
                        {failure && (
                            <div role="alert" className="motion-safe:animate-fade-in mt-4 rounded-lg border border-danger-soft bg-danger-soft p-4">
                                <p className="flex items-center gap-2 text-body text-danger">
                                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    {loadErrorText('No pudimos cargar los administradores.', failure)}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => {
                                        titleRef.current?.focus();
                                        reload();
                                    }}
                                    className="mt-3 flex min-h-11 items-center gap-2 rounded-md border border-danger px-3 text-label text-danger"
                                >
                                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                                    Reintentar
                                </button>
                            </div>
                        )}

                        {data && admins.length === 0 && (
                            <p className="mt-4 text-body text-neutral-600">Esta zona no tiene administradores: la maneja PARKEA.</p>
                        )}
                        {data && admins.length > 0 && (
                            <ul className="mt-4" aria-label="Administradores de la zona">
                                {admins.map((admin) => (
                                    <li key={admin.id} className={ROW}>
                                        <div className="min-w-0">
                                            <p className="text-body font-medium text-neutral-900">{admin.fullName}</p>
                                            <p className="text-caption text-neutral-600">{admin.email} · Desde el {invitationDate(admin.since)}</p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setNotice(null);
                                                setRemoving(admin);
                                            }}
                                            aria-label={`Quitar a ${admin.fullName}`}
                                            className="min-h-11 rounded-md border border-danger bg-white px-4 text-label text-danger hover:bg-danger-soft"
                                        >
                                            Quitar
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}

                        {data && invitations.length > 0 && (
                            <>
                                <h3 className="mt-4 text-label font-display uppercase text-neutral-900">Invitaciones</h3>
                                <ul aria-label="Invitaciones de la zona">
                                    {invitations.map((invitation) => (
                                        <li key={invitation.id} className={ROW}>
                                            <div className="min-w-0">
                                                <p className="text-body font-medium text-neutral-900">{invitation.invitedUser.fullName}</p>
                                                <p className="text-caption text-neutral-600">
                                                    {invitation.invitedUser.email} · {invitation.inviter ? `Invitación de ${invitation.inviter.fullName}` : 'Invitación de una cuenta borrada'}
                                                </p>
                                            </div>
                                            <span className={`text-caption ${invitation.status === 'Accepted' ? 'text-warning' : 'text-info'}`}>
                                                {invitation.status === 'Accepted'
                                                    ? 'Aceptada, por aprobar en "Solicitudes"'
                                                    : `Pendiente · vence el ${invitationDateTime(invitation.expiresAt)}`}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        )}

                        <form onSubmit={handleInvite} noValidate className="mt-4 border-t border-neutral-200 pt-4">
                            <label htmlFor="zone-admins-email" className="block text-label font-medium text-neutral-900">
                                Invitar por correo <span className="text-danger" aria-hidden="true">*</span>
                            </label>
                            <div className="mt-1 flex flex-wrap gap-3">
                                <input
                                    ref={inputRef}
                                    id="zone-admins-email"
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
                                    aria-describedby={fieldError ? 'zone-admins-help zone-admins-error' : 'zone-admins-help'}
                                    className={`min-w-0 flex-[1_1_16rem] ${inputClass(fieldError)}`}
                                />
                                <button
                                    type="submit"
                                    aria-disabled={sending || undefined}
                                    className="press flex min-h-11 items-center gap-2 rounded-md bg-parkea-600 px-5 text-label font-medium text-white hover:bg-parkea-700 aria-disabled:opacity-60"
                                >
                                    <Send className="h-4 w-4" aria-hidden="true" />
                                    {sending ? 'Invitando…' : 'Invitar'}
                                </button>
                            </div>
                            <p id="zone-admins-help" className="mt-1 text-caption text-neutral-600">
                                Debe tener una cuenta en PARKEA. Tendrá 7 días para aceptar y, como la invitas tú, no necesita otra aprobación.
                            </p>
                            {fieldError && <p id="zone-admins-error" role="alert" className="mt-1 text-caption text-danger">{fieldError}</p>}
                        </form>
                    </>
                )}

                <div className="mt-6 flex justify-end">
                    <button
                        type="button"
                        onClick={close}
                        className="min-h-11 rounded-md border border-neutral-300 px-4 text-label text-neutral-800"
                    >
                        Cerrar
                    </button>
                </div>
            </div>
        </div>
    );
}
