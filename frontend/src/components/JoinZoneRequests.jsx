import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Inbox } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import { approveJoinRequest, getJoinRequests, rejectJoinRequest } from '../services/zoneInvitationService';
import { loadErrorText, loadFailure, translateError } from '../utils/errorMessages';
import { invitationDate } from '../utils/zoneInvitations';

const PAGE_SIZE = 20;

// The filters of "Unirse a una zona". "Por aprobar" shows the count.
const FILTERS = [
    { status: 'Accepted', label: 'Por aprobar' },
    { status: 'Approved', label: 'Aprobadas' },
    { status: 'Rejected', label: 'Rechazadas' },
    { status: null, label: 'Todas' },
];

const EMPTY = {
    Accepted: { title: 'No hay solicitudes por aprobar.', hint: 'Cuando alguien acepte la invitación de un administrador de zona, aparecerá aquí.' },
    Approved: { title: 'Todavía no hay solicitudes aprobadas.' },
    Rejected: { title: 'Todavía no hay solicitudes rechazadas.' },
    all: { title: 'Todavía no hay solicitudes para unirse a una zona.' },
};

const BADGES = {
    Accepted: { label: 'Por aprobar', className: 'border-warning bg-warning-soft text-warning' },
    Approved: { label: 'Aprobada', className: 'border-parkea-600 bg-parkea-50 text-parkea-700' },
    Rejected: { label: 'Rechazada', className: 'border-danger bg-danger-soft text-danger' },
};

// After these answers the list is old: it is read again behind the dialog,
// which cannot try again
const DEAD_ENDS = ['ZONE_INVITATION_ALREADY_REVIEWED', 'ZONE_INVITATION_NOT_FOUND'];
// An account made super admin can only be rejected: "Aprobar" cannot try again
const APPROVE_DEAD_ENDS = [...DEAD_ENDS, 'ZONE_INVITATION_ACCOUNT_IS_ADMIN'];
// Here an invitation is a "solicitud", like in the other tab
const dialogErrorText = (code) => (code === 'ZONE_INVITATION_NOT_FOUND' ? 'Esta solicitud ya no existe.' : translateError(code));

const countLine = (count) => (count === 1
    ? '1 persona espera para unirse a una zona.'
    : `${count} personas esperan para unirse a una zona.`);

function JoinCard({ invitation, onAnswer }) {
    const badge = BADGES[invitation.status];
    const invitedBy = invitation.inviter?.fullName;
    return (
        <li className="flex flex-col gap-2 rounded-lg border border-neutral-200 bg-white p-5 wrap-anywhere">
            <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 break-words text-subtitle-sm font-semibold text-neutral-900">Unirse a {invitation.zone.name}</h2>
                <span className={`rounded-full border px-2.5 py-0.5 text-caption font-medium ${badge.className}`}>{badge.label}</span>
            </div>
            <p className="text-body text-neutral-800">
                <span className="font-medium">{invitation.invitedUser.fullName}</span> · {invitation.invitedUser.email}
            </p>
            <p className="text-caption text-neutral-600">
                {invitedBy ? `Invitación de ${invitedBy}` : 'Invitación de un administrador de la zona'} del {invitationDate(invitation.createdAt)}. Aceptó el {invitationDate(invitation.respondedAt)}.
            </p>
            {invitation.reviewedAt && (
                <p className="text-caption text-neutral-600">
                    {invitation.status === 'Approved' ? 'Aprobada' : 'Rechazada'} el {invitationDate(invitation.reviewedAt)}
                    {invitation.reviewer ? ` por ${invitation.reviewer.fullName}` : ''}.
                </p>
            )}
            {invitation.status === 'Accepted' && (
                <div className="mt-1 flex flex-wrap gap-3">
                    <button
                        type="button"
                        onClick={() => onAnswer(invitation, 'approve')}
                        aria-label={`Aprobar que ${invitation.invitedUser.fullName} administre ${invitation.zone.name}`}
                        className="press min-h-11 rounded-md bg-parkea-600 px-5 text-label font-medium text-white hover:bg-parkea-700"
                    >
                        Aprobar
                    </button>
                    <button
                        type="button"
                        onClick={() => onAnswer(invitation, 'reject')}
                        aria-label={`Rechazar que ${invitation.invitedUser.fullName} administre ${invitation.zone.name}`}
                        className="min-h-11 rounded-md border border-danger bg-white px-5 text-label font-medium text-danger hover:bg-danger-soft"
                    >
                        Rechazar
                    </button>
                </div>
            )}
        </li>
    );
}

// HU-38 (#494) AC-03: "Unirse a una zona" in "Solicitudes". The super admin
// approves or rejects the invitations of zone administrators that the
// invited account accepted.
export default function JoinZoneRequests({ headingRef, onPendingCount }) {
    const [filter, setFilter] = useState('Accepted');
    const [page, setPage] = useState(1);
    const [version, setVersion] = useState(0);
    const [data, setData] = useState(null);
    const [failure, setFailure] = useState(false);
    const [answering, setAnswering] = useState(null);
    const [sending, setSending] = useState(false);
    const [dialogError, setDialogError] = useState('');
    const [final, setFinal] = useState(false);
    const [success, setSuccess] = useState('');
    const [successCount, setSuccessCount] = useState(0);
    const successRef = useRef(null);
    // The latest callback, so a new one from the page does not read the list again
    const onPendingCountRef = useRef(onPendingCount);
    useEffect(() => {
        onPendingCountRef.current = onPendingCount;
    });

    useEffect(() => {
        let active = true;
        const params = { page, limit: PAGE_SIZE, ...(filter ? { status: filter } : {}) };
        getJoinRequests(params)
            .then(({ data: body }) => {
                if (!active) return;
                // The last card of a page was answered: the last page that
                // still has cards is shown
                const lastPage = Math.max(1, Math.ceil((body.total ?? 0) / PAGE_SIZE));
                if ((body.invitations ?? []).length === 0 && page > lastPage) {
                    setPage(lastPage);
                    return;
                }
                setData(body);
                setFailure(false);
                // The tab "Unirse a una zona (n)" says the same count
                if (typeof body.pendingCount === 'number') onPendingCountRef.current?.(body.pendingCount);
            })
            .catch((error) => {
                if (active) setFailure(loadFailure(error));
            });
        return () => {
            active = false;
        };
    }, [filter, page, version]);

    useEffect(() => {
        if (success) successRef.current?.focus();
    }, [success, successCount]);

    const reload = () => setVersion((value) => value + 1);

    const choose = (status) => {
        if (status === filter) return;
        setData(null);
        setFailure(false);
        setSuccess('');
        setPage(1);
        setFilter(status);
    };

    // The page buttons go away while the next page loads: the focus goes to
    // the title, like after "Reintentar"
    const goTo = (next) => {
        headingRef?.current?.focus();
        setData(null);
        setPage(next);
    };

    const open = (invitation, what) => {
        setSuccess('');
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
        const name = invitation.invitedUser.fullName;
        const zone = invitation.zone.name;
        setSending(true);
        setDialogError('');
        (what === 'approve' ? approveJoinRequest : rejectJoinRequest)(invitation.id)
            .then(() => {
                setAnswering(null);
                setSuccess(what === 'approve'
                    ? `Aprobaste que ${name} administre la zona ${zone}.`
                    : `Rechazaste que ${name} administre la zona ${zone}.`);
                setSuccessCount((count) => count + 1);
                reload();
            })
            .catch((error) => {
                const code = error.response?.data?.code;
                setDialogError(dialogErrorText(code));
                if ((what === 'approve' ? APPROVE_DEAD_ENDS : DEAD_ENDS).includes(code)) {
                    setFinal(true);
                    reload();
                }
            })
            .finally(() => setSending(false));
    };

    const invitations = data?.invitations ?? [];
    const pendingCount = data?.pendingCount ?? 0;
    const total = data?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const empty = EMPTY[filter ?? 'all'];
    const dialog = answering && (answering.what === 'approve'
        ? {
            title: 'Aprobar solicitud',
            message: `Vas a aprobar que ${answering.invitation.invitedUser.fullName} administre la zona ${answering.invitation.zone.name}. Podrá entrar por el login de administradores. Si era usuario, pasa a ser administrador de zona.`,
            confirmLabel: 'Aprobar solicitud',
            variant: 'default',
        }
        : {
            title: 'Rechazar solicitud',
            message: `Vas a rechazar que ${answering.invitation.invitedUser.fullName} administre la zona ${answering.invitation.zone.name}. La invitación queda rechazada; la zona puede volver a invitar a esta persona.`,
            confirmLabel: 'Rechazar solicitud',
            variant: 'danger',
        });

    return (
        <div>
            {data && <p className="mt-4 text-body text-neutral-600">{countLine(pendingCount)}</p>}

            <div role="status" aria-live="polite">
                {success && (
                    <p
                        ref={successRef}
                        tabIndex={-1}
                        className="motion-safe:animate-fade-in mt-4 flex items-center gap-2 rounded-md bg-parkea-50 px-3 py-2 text-caption text-parkea-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600"
                    >
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {success}
                    </p>
                )}
            </div>

            <div role="group" aria-label="Filtrar solicitudes para unirse a una zona por estado" className="mt-6 flex flex-wrap gap-2">
                {FILTERS.map((option) => {
                    const selected = filter === option.status;
                    return (
                        <button
                            key={option.label}
                            type="button"
                            onClick={() => choose(option.status)}
                            aria-pressed={selected}
                            className={`min-h-11 rounded-full border px-4 py-2 text-label transition-colors ${
                                selected
                                    ? 'border-parkea-600 bg-parkea-600 font-medium text-white'
                                    : 'border-neutral-300 bg-white text-neutral-800 hover:border-parkea-600 hover:text-parkea-600'
                            }`}
                        >
                            {option.status === 'Accepted' && data ? `${option.label} (${pendingCount})` : option.label}
                        </button>
                    );
                })}
            </div>

            <div className="mt-6">
                {!data && !failure && (
                    <p role="status" className="rounded-lg border border-neutral-200 bg-white p-6 text-body text-neutral-600">Cargando solicitudes…</p>
                )}

                {failure && (
                    <div role="alert" className="motion-safe:animate-fade-in flex flex-col items-start gap-3 rounded-lg border border-neutral-200 bg-white p-6">
                        <p className="flex items-center gap-2 text-body text-danger">
                            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {loadErrorText('No pudimos cargar las solicitudes.', failure)}
                        </p>
                        <button
                            type="button"
                            onClick={() => {
                                headingRef?.current?.focus();
                                reload();
                            }}
                            className="min-h-11 rounded-md border border-danger px-3 text-label text-danger transition-colors hover:bg-danger-soft"
                        >
                            Reintentar
                        </button>
                    </div>
                )}

                {data && !failure && invitations.length === 0 && (
                    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-neutral-300 bg-white px-6 py-12 text-center">
                        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-parkea-50 text-parkea-600">
                            <Inbox className="h-6 w-6" aria-hidden="true" />
                        </span>
                        <p className="text-subtitle-sm font-semibold text-neutral-900">{empty.title}</p>
                        {empty.hint && <p className="text-body text-neutral-600">{empty.hint}</p>}
                    </div>
                )}

                {data && !failure && invitations.length > 0 && (
                    <>
                        <ul className="flex flex-col gap-4" aria-label="Solicitudes para unirse a una zona">
                            {invitations.map((invitation) => (
                                <JoinCard key={invitation.id} invitation={invitation} onAnswer={open} />
                            ))}
                        </ul>
                        {totalPages > 1 && (
                            <nav aria-label="Paginación de solicitudes para unirse a una zona" className="mt-4 flex flex-wrap items-center justify-between gap-3">
                                <button
                                    type="button"
                                    onClick={() => page > 1 && goTo(page - 1)}
                                    aria-disabled={page === 1 || undefined}
                                    className="min-h-11 rounded-md border border-neutral-300 px-4 text-label text-neutral-800 aria-disabled:opacity-40"
                                >
                                    Anterior
                                </button>
                                <span className="text-caption text-neutral-600">Página {page} de {totalPages}</span>
                                <button
                                    type="button"
                                    onClick={() => page < totalPages && goTo(page + 1)}
                                    aria-disabled={page === totalPages || undefined}
                                    className="min-h-11 rounded-md border border-neutral-300 px-4 text-label text-neutral-800 aria-disabled:opacity-40"
                                >
                                    Siguiente
                                </button>
                            </nav>
                        )}
                    </>
                )}
            </div>

            <ConfirmDialog
                open={Boolean(answering)}
                title={dialog?.title ?? ''}
                message={dialog?.message ?? ''}
                confirmLabel={dialog?.confirmLabel}
                cancelLabel={final ? 'Cerrar' : 'Cancelar'}
                variant={dialog?.variant}
                onConfirm={confirm}
                onCancel={close}
                confirming={sending}
                error={dialogError}
                confirmDisabled={final}
                fallbackFocusRef={headingRef}
            />
        </div>
    );
}
