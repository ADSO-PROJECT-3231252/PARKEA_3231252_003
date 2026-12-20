import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';
import { useAuth } from '../hooks/useAuth';
import { sessionOf } from '../utils/sessionKind';
import { getMyInvitations, acceptInvitation, rejectInvitation } from '../services/zoneInvitationService';
import { loadErrorText, loadFailure, translateError } from '../utils/errorMessages';
import { invitationDate, invitationDateTime, inviterText } from '../utils/zoneInvitations';

const PAGE_CLASS = 'mx-auto w-[92%] max-w-[880px] px-4 py-8 sm:px-6';

// The answers after which the list changed: it is read again behind the dialog
const STALE = ['ZONE_INVITATION_EXPIRED', 'ZONE_INVITATION_ALREADY_ANSWERED', 'ZONE_INVITATION_NOT_FOUND'];

function InvitationCard({ invitation, onAnswer }) {
    const waiting = invitation.status === 'Accepted';
    return (
        <li className="rounded-lg border border-neutral-200 bg-white p-5 wrap-anywhere">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <h2 className="text-subtitle font-display uppercase text-neutral-900 wrap-anywhere">{invitation.zone.name}</h2>
                <span
                    className={`rounded-full border px-3 py-0.5 text-caption font-medium ${waiting
                        ? 'border-warning bg-warning-soft text-warning'
                        : 'border-info bg-info-soft text-info'}`}
                >
                    {waiting ? 'Esperando aprobación' : 'Pendiente'}
                </span>
            </div>
            <p className="mt-2 text-body text-neutral-700">{invitation.zone.address}</p>
            {waiting ? (
                <>
                    <p className="mt-2 text-body text-neutral-700">
                        Te invitó: {inviterText(invitation)} · Aceptaste el {invitationDate(invitation.respondedAt)}.
                    </p>
                    <p className="mt-1 text-body text-neutral-700">El administrador de PARKEA la revisará. No vence mientras espera.</p>
                </>
            ) : (
                <>
                    <p className="mt-2 text-body text-neutral-700">
                        Te invitó: {inviterText(invitation)} · Vence el {invitationDateTime(invitation.expiresAt)}
                    </p>
                    <p className="mt-1 text-body text-neutral-700">
                        {invitation.requiresApproval
                            ? 'Si aceptas, el administrador de PARKEA revisará la invitación antes de que puedas administrar esta zona.'
                            : 'Si aceptas, administrarás esta zona desde el login de administradores.'}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-3">
                        <button
                            type="button"
                            onClick={() => onAnswer(invitation, 'accept')}
                            aria-label={`Aceptar la invitación a ${invitation.zone.name}`}
                            className="press min-h-11 rounded-md bg-parkea-600 px-5 text-label font-medium text-white hover:bg-parkea-700"
                        >
                            Aceptar
                        </button>
                        <button
                            type="button"
                            onClick={() => onAnswer(invitation, 'reject')}
                            aria-label={`Rechazar la invitación a ${invitation.zone.name}`}
                            className="min-h-11 rounded-md border border-danger bg-white px-5 text-label font-medium text-danger hover:bg-danger-soft"
                        >
                            Rechazar
                        </button>
                    </div>
                </>
            )}
        </li>
    );
}

// HU-38 (#494) AC-02 to AC-04: "Mis invitaciones" (user session). The account
// accepts or rejects the invitations to administer a zone that it can still
// answer, and sees the accepted ones that wait for the super admin.
export default function ZoneInvitations() {
    const { user, updateUser } = useAuth();
    const [invitations, setInvitations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [failure, setFailure] = useState(false);
    // The open dialog: { invitation, what: 'accept' | 'reject' }
    const [answering, setAnswering] = useState(null);
    const [sending, setSending] = useState(false);
    const [dialogError, setDialogError] = useState('');
    const [final, setFinal] = useState(false);
    const [notice, setNotice] = useState('');
    const [noticeCount, setNoticeCount] = useState(0);
    const noticeRef = useRef(null);
    const titleRef = useRef(null);

    // Each new value reads the list again
    const [version, setVersion] = useState(0);
    const load = useCallback(() => {
        setLoading(true);
        setFailure(false);
        setVersion((value) => value + 1);
    }, []);

    useEffect(() => {
        let active = true;
        getMyInvitations()
            .then(({ data }) => {
                if (active) setInvitations(data.invitations ?? []);
            })
            .catch((error) => {
                if (active) setFailure(loadFailure(error));
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [version]);

    useEffect(() => {
        if (notice) noticeRef.current?.focus();
    }, [notice, noticeCount]);

    const open = (invitation, what) => {
        setNotice('');
        setDialogError('');
        setFinal(false);
        setAnswering({ invitation, what });
    };

    const close = () => {
        if (sending) return;
        setAnswering(null);
        setDialogError('');
    };

    const confirm = () => {
        if (sending || final || !answering) return;
        const { invitation, what } = answering;
        setSending(true);
        setDialogError('');
        (what === 'accept' ? acceptInvitation : rejectInvitation)(invitation.id)
            .then(({ data }) => {
                const zone = invitation.zone.name;
                const status = data.invitation?.status;
                setAnswering(null);
                if (status === 'Approved') {
                    // AC-04: the account is now a zone administrator. The
                    // session stays a user session (#481); the menu shows "Mi
                    // parqueadero" at once (#482).
                    if (user?.role !== 'zone_admin') updateUser({ role: 'zone_admin', session: sessionOf(user) });
                    setNotice(`Aceptaste la invitación. Ya administras ${zone}: entra por el login de administradores para verla en "Mi parqueadero".`);
                } else if (status === 'Accepted') {
                    setNotice(`Aceptaste la invitación a ${zone}. Cuando el administrador de PARKEA la apruebe, la verás en "Mi parqueadero" desde el login de administradores.`);
                } else {
                    setNotice(`Rechazaste la invitación a ${zone}.`);
                }
                setNoticeCount((count) => count + 1);
                load();
            })
            .catch((error) => {
                const code = error.response?.data?.code;
                setDialogError(translateError(code));
                if (STALE.includes(code)) {
                    setFinal(true);
                    load();
                }
            })
            .finally(() => setSending(false));
    };

    const dialog = answering?.what === 'accept'
        ? {
            title: '¿Aceptar la invitación?',
            message: `Vas a aceptar la invitación para administrar ${answering.invitation.zone.name}. ${answering.invitation.requiresApproval
                ? 'El administrador de PARKEA la revisará antes de que puedas administrar esta zona.'
                : 'Administrarás esta zona desde el login de administradores.'}`,
            confirmLabel: 'Aceptar invitación',
            variant: 'default',
        }
        : {
            title: '¿Rechazar la invitación?',
            message: answering
                ? `Vas a rechazar la invitación para administrar ${answering.invitation.zone.name}. Si cambias de opinión, pídele a quien te invitó que te invite de nuevo.`
                : '',
            confirmLabel: 'Rechazar invitación',
            variant: 'danger',
        };

    return (
        <div className={PAGE_CLASS}>
            <title>Mis invitaciones | PARKEA</title>

            <h1 ref={titleRef} tabIndex={-1} className="text-title font-display uppercase text-neutral-900">Mis invitaciones</h1>
            <p className="mt-1 text-body text-neutral-600">Invitaciones para administrar un parqueadero en PARKEA.</p>

            {notice && (
                <p
                    role="status"
                    ref={noticeRef}
                    tabIndex={-1}
                    className="motion-safe:animate-fade-in mt-4 rounded-md bg-parkea-50 px-3 py-2 text-body text-parkea-700"
                >
                    {notice}
                </p>
            )}

            {loading && invitations.length === 0 && (
                <p role="status" className="mt-6 text-body text-neutral-600">Cargando tus invitaciones…</p>
            )}

            {failure && (
                <div role="alert" className="motion-safe:animate-fade-in mt-6 rounded-lg border border-danger-soft bg-danger-soft p-5">
                    <p className="flex items-center gap-2 text-body text-danger">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {loadErrorText('No pudimos cargar tus invitaciones.', failure)}
                    </p>
                    <button
                        type="button"
                        onClick={() => {
                            titleRef.current?.focus();
                            load();
                        }}
                        className="mt-3 flex min-h-11 items-center gap-2 rounded-md border border-danger px-3 text-label text-danger"
                    >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Reintentar
                    </button>
                </div>
            )}

            {!loading && !failure && invitations.length === 0 && (
                <div className="mt-6 rounded-lg border border-neutral-200 bg-white p-8 text-center">
                    <h2 className="text-subtitle font-display uppercase text-neutral-900">No tienes invitaciones</h2>
                    <p className="mt-2 text-body text-neutral-600">
                        Cuando alguien te invite a administrar un parqueadero, la verás aquí y te llegará un correo.
                    </p>
                </div>
            )}

            {!failure && invitations.length > 0 && (
                <ul className="mt-6 space-y-4" aria-label="Invitaciones">
                    {invitations.map((invitation) => (
                        <InvitationCard key={invitation.id} invitation={invitation} onAnswer={open} />
                    ))}
                </ul>
            )}

            <ConfirmDialog
                open={Boolean(answering)}
                title={dialog.title}
                message={dialog.message}
                confirmLabel={dialog.confirmLabel}
                cancelLabel={final ? 'Cerrar' : 'Cancelar'}
                variant={dialog.variant}
                onConfirm={confirm}
                onCancel={close}
                confirming={sending}
                error={dialogError}
                confirmDisabled={final}
                fallbackFocusRef={titleRef}
            />
        </div>
    );
}
