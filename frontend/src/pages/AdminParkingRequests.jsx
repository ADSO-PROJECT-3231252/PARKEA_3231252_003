import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronUp, Inbox } from 'lucide-react';
import ZoneRequestDetail from '../components/ZoneRequestDetail';
import ConfirmDialog from '../components/ConfirmDialog';
import JoinZoneRequests from '../components/JoinZoneRequests';
import usePendingFocus from '../hooks/usePendingFocus';
import { approveZoneRequest, getZoneRequests, rejectZoneRequest } from '../services/adminService';
import { getJoinRequests } from '../services/zoneInvitationService';
import { loadErrorText, loadFailure, translateError } from '../utils/errorMessages';
import { getPageWindow } from '../utils/adminUsersHelpers';
import { statusOf } from '../utils/zoneRequest';
import {
    APPROVE_DEAD_ENDS,
    DEFAULT_REQUEST_FILTER,
    EMPTY_TEXTS,
    PENDING_LEAD,
    REQUEST_FILTERS,
    LIST_IS_OLD,
    REASON_ERROR,
    REJECT_DEAD_ENDS,
    REQUEST_PAGE_SIZE,
    approveErrorText,
    approveMessage,
    approveSuccess,
    colombiaDateTime,
    filterLabel,
    isReasonValid,
    pendingLine,
    reasonCounter,
    rejectMessage,
    rejectSuccess,
    reviewedLine,
} from '../utils/zoneRequestReview';

// #485 (HU-33, HU-32 AC-09): "Solicitudes", where the super admin reads the
// requests to register a parking lot. Mockup approved by the Product Owner
// on December 12.

// HU-38 (#494): the two kinds of request. "Unirse a una zona" is chosen in
// the address (?tab=join), so a link or a reload keeps it.
const TABS = [
    { id: 'parking', label: 'Registrar parqueadero' },
    { id: 'join', label: 'Unirse a una zona' },
];

// "Unirse a una zona (2)", once the count is known
const tabLabel = (label, count) => (typeof count === 'number' ? `${label} (${count})` : label);

const PAGE_BUTTON =
    'flex h-7 w-7 items-center justify-center rounded-md text-neutral-600 hover:bg-neutral-100 ' +
    'aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent';

// The status, told by its icon and its text (the same badge as "Mi solicitud")
function StatusBadge({ request }) {
    const status = statusOf(request);
    const { Icon } = status;
    return (
        <span className={`flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-label font-medium ${status.badge}`}>
            <Icon className="h-4 w-4" aria-hidden="true" />
            {status.label}
        </span>
    );
}

// One request: what it is, where, who sent it and when. "Ver detalle" opens
// everything it carries inside the same card (there is no page of one request)
function RequestCard({ request, open, onToggle, onApprove, onReject }) {
    const reviewed = reviewedLine(request);
    const detailId = `request-detail-${request.id}`;
    const toggleText = open ? 'Ocultar detalle' : 'Ver detalle';
    const ToggleIcon = open ? ChevronUp : ChevronDown;
    return (
        <li className="rounded-lg border border-neutral-200 bg-white">
            <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-col items-start gap-2 min-[400px]:flex-row min-[400px]:flex-wrap min-[400px]:items-center">
                        <h2 className="min-w-0 break-words text-subtitle-sm font-semibold text-neutral-900">{request.name}</h2>
                        <StatusBadge request={request} />
                    </div>
                    <p className="break-words text-body text-neutral-600">{request.address}</p>
                    <p className="break-words text-caption text-neutral-600">
                        Enviada por <span className="font-medium text-neutral-800">{request.user?.fullName}</span>
                        {' · '}
                        {/* The same letter as "Aprobada el …" under it (#526) */}
                        <span className="tabular-nums">{colombiaDateTime(request.created_at)}</span>
                    </p>
                    {reviewed && <p className="text-caption text-neutral-600">{reviewed}</p>}
                </div>
                {/* Each one has its own name for a screen reader: "Ver detalle de …" */}
                <button
                    type="button"
                    onClick={onToggle}
                    aria-expanded={open}
                    aria-controls={detailId}
                    aria-label={`${toggleText} de ${request.name}`}
                    className="flex min-h-11 shrink-0 items-center justify-center gap-1.5 self-stretch whitespace-nowrap rounded-md border border-parkea-600 px-4 py-2 text-label text-parkea-600 transition-colors hover:bg-parkea-50 sm:self-start"
                >
                    {toggleText}
                    <ToggleIcon className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>
            {open && (
                <ZoneRequestDetail
                    id={detailId}
                    request={request}
                    actions={
                        // Only a Pending request is answered
                        request.status === 'Pending' && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => onApprove(request)}
                                    className="press min-h-11 rounded-md bg-parkea-600 px-5 py-2 text-label font-medium text-white transition-colors hover:bg-parkea-700"
                                >
                                    Aprobar
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onReject(request)}
                                    className="min-h-11 rounded-md border border-danger bg-white px-5 py-2 text-label font-medium text-danger transition-colors hover:bg-danger-soft"
                                >
                                    Rechazar
                                </button>
                            </>
                        )
                    }
                />
            )}
        </li>
    );
}

export default function AdminParkingRequests() {
    const [searchParams, setSearchParams] = useSearchParams();
    const tab = searchParams.get('tab') === 'join' ? 'join' : 'parking';
    const tabRefs = useRef([]);
    // How many wait in each tab, so the other tab says it too. "Unirse a una
    // zona" reads its count at once; its tab keeps it up to date after.
    const [joinPending, setJoinPending] = useState(null);
    // Opened on "Unirse a una zona", its own list already brings the count
    const openedOnJoin = useRef(tab === 'join');
    useEffect(() => {
        if (openedOnJoin.current) return undefined;
        let active = true;
        getJoinRequests({ status: 'Accepted', page: 1, limit: 1 })
            .then(({ data }) => {
                // A slow answer does not replace the count the tab already said
                if (active) setJoinPending((current) => current ?? data.pendingCount ?? null);
            })
            // Without the count the tab only shows its name
            .catch(() => {});
        return () => {
            active = false;
        };
    }, []);
    const chooseTab = (id) => {
        if (id === tab) return;
        setSearchParams(id === 'join' ? { tab: 'join' } : {}, { replace: true });
    };
    // The arrows move between the tabs, like any tab list
    const handleTabKey = (event, index) => {
        const moves = { ArrowRight: 1, ArrowLeft: -1 };
        let next = null;
        if (event.key in moves) next = (index + moves[event.key] + TABS.length) % TABS.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = TABS.length - 1;
        if (next === null) return;
        event.preventDefault();
        tabRefs.current[next]?.focus();
        chooseTab(TABS[next].id);
    };
    const [filter, setFilter] = useState(DEFAULT_REQUEST_FILTER);
    const [page, setPage] = useState(1);
    const [requests, setRequests] = useState([]);
    const [total, setTotal] = useState(0);
    // null until the API says how many there are (#526: a list that could not
    // be read said "Pendientes (0)" and "No hay pendientes por responder")
    const [pendingCount, setPendingCount] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    // Bumped by "Reintentar" (and, later, after approving or rejecting)
    const [reloadKey, setReloadKey] = useState(0);
    // The requests whose detail is open, by id
    const [openIds, setOpenIds] = useState(() => new Set());

    // "Aprobar" and "Rechazar": the request of the dialog, and how the answer
    // went (answerBlocked: the same answer would come again, so only
    // "Cancelar" is left)
    const [review, setReview] = useState(null);
    const [confirming, setConfirming] = useState(false);
    const [reviewError, setReviewError] = useState('');
    const [answerBlocked, setAnswerBlocked] = useState(false);
    // "Rechazar": the reason and its error
    const [reason, setReason] = useState('');
    const [reasonError, setReasonError] = useState('');
    const reasonRef = useRef(null);
    const [successMessage, setSuccessMessage] = useState('');
    // After an answer the focus goes to the message of success, so it is not
    // lost with the card that leaves the list
    const successRef = useRef(null);
    const pendingFocusRef = usePendingFocus(successRef);

    // After a change of page the focus goes to the range ("Mostrando…"), so it
    // is not lost with the buttons that change
    const rangeRef = useRef(null);
    const focusRangeAfterLoad = useRef(false);
    // The heading takes the focus when what had it is gone: the button that
    // opened a dialog of a request another admin answered meanwhile, or
    // "Reintentar" when the list comes back empty
    const headingRef = useRef(null);
    const focusAfterRetry = useRef(false);
    // The request of the open dialog was answered by another admin or is gone
    // (LIST_IS_OLD): its card will leave the list, maybe after the dialog
    // closes, so the focus goes to the heading and not back to its button
    const requestGoneRef = useRef(false);

    useEffect(() => {
        // A response that arrives after a newer request started is dropped
        let active = true;
        getZoneRequests({ status: filter || undefined, page, limit: REQUEST_PAGE_SIZE })
            .then(({ data }) => {
                if (!active) return;
                // The last request of a page was answered: that page no longer
                // exists, so the list goes to the last one that does
                const lastPage = Math.max(1, Math.ceil((data.total ?? 0) / REQUEST_PAGE_SIZE));
                if (page > lastPage) {
                    setPage(lastPage);
                    return;
                }
                setRequests(data.requests ?? []);
                setTotal(data.total ?? 0);
                setPendingCount(data.pendingCount ?? null);
                setError(false);
                setLoading(false);
            })
            .catch((err) => {
                if (!active) return;
                setError(loadFailure(err));
                setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [filter, page, reloadKey]);

    useEffect(() => {
        if (!loading && focusRangeAfterLoad.current) {
            focusRangeAfterLoad.current = false;
            // #526: a page that cannot be read has no range: the heading
            (rangeRef.current ?? headingRef.current)?.focus();
        }
        // After "Reintentar": the range when there is a list, else the heading
        if (!loading && focusAfterRetry.current) {
            focusAfterRetry.current = false;
            (rangeRef.current ?? headingRef.current)?.focus();
        }
    }, [loading]);

    const startLoading = () => {
        setLoading(true);
        setError(false);
    };

    const chooseFilter = (status) => {
        if (status === filter) return;
        // The focus asked by a change of page or a retry before no longer applies
        focusRangeAfterLoad.current = false;
        focusAfterRetry.current = false;
        startLoading();
        setFilter(status);
        setPage(1);
    };

    const goToPage = (target) => {
        if (target === page) return;
        focusRangeAfterLoad.current = true;
        startLoading();
        setPage(target);
    };

    const toggleDetail = (id) => {
        setOpenIds((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const openApprove = (request) => {
        setReviewError('');
        setAnswerBlocked(false);
        setReview({ type: 'approve', request });
    };

    const openReject = (request) => {
        setReviewError('');
        setAnswerBlocked(false);
        setReason('');
        setReasonError('');
        setReview({ type: 'reject', request });
    };

    const changeReason = (value) => {
        setReason(value);
        // The error goes away as soon as the reason is right
        if (reasonError && isReasonValid(value)) setReasonError('');
    };

    const closeReview = () => {
        setReview(null);
        setReviewError('');
    };

    // Runs after ConfirmDialog gives the focus back to the button that opened
    // it, so the heading wins when that button is about to leave (#526)
    useEffect(() => {
        if (review === null && requestGoneRef.current) {
            requestGoneRef.current = false;
            headingRef.current?.focus();
        }
    }, [review]);

    // After an answer: in "Pendientes" the card leaves the list; in the other
    // filters it stays with its new status. Then the page is read again, so it
    // shows 20 and the count is the one of the API.
    const afterReview = (answered, status) => {
        if (filter === 'Pending') {
            setRequests((current) => current.filter((r) => r.id !== answered.id));
            setTotal((t) => Math.max(0, t - 1));
        } else {
            setRequests((current) => current.map((r) => (r.id === answered.id ? { ...answered, status, reviewedAt: new Date().toISOString() } : r)));
        }
        setPendingCount((n) => (n === null ? null : Math.max(0, n - 1)));
        setReloadKey((k) => k + 1);
    };

    const handleApprove = async () => {
        const { request } = review;
        setConfirming(true);
        setReviewError('');
        try {
            await approveZoneRequest(request.id);
            pendingFocusRef.current = 'server';
            setSuccessMessage(approveSuccess(request));
            setReview(null);
            afterReview(request, 'Approved');
        } catch (err) {
            const code = err.response?.data?.code;
            setReviewError(approveErrorText(code));
            if (APPROVE_DEAD_ENDS.includes(code)) setAnswerBlocked(true);
            if (LIST_IS_OLD.includes(code)) {
                requestGoneRef.current = true;
                setReloadKey((k) => k + 1);
            }
        } finally {
            setConfirming(false);
        }
    };

    const handleReject = async () => {
        const { request } = review;
        if (!isReasonValid(reason)) {
            setReasonError(REASON_ERROR);
            reasonRef.current?.focus();
            return;
        }
        setConfirming(true);
        setReviewError('');
        try {
            await rejectZoneRequest(request.id, reason.trim());
            pendingFocusRef.current = 'server';
            setSuccessMessage(rejectSuccess(request));
            setReview(null);
            afterReview({ ...request, rejectionReason: reason.trim() }, 'Rejected');
        } catch (err) {
            const code = err.response?.data?.code;
            if (code === 'VALIDATION_ERROR') {
                // Keep an API validation error next to the reason
                setReasonError(REASON_ERROR);
            } else {
                setReviewError(translateError(code));
                if (REJECT_DEAD_ENDS.includes(code)) setAnswerBlocked(true);
                if (LIST_IS_OLD.includes(code)) {
                    requestGoneRef.current = true;
                    setReloadKey((k) => k + 1);
                }
            }
        } finally {
            setConfirming(false);
        }
    };

    const handleRetry = () => {
        focusAfterRetry.current = true;
        startLoading();
        setReloadKey((k) => k + 1);
    };

    const totalPages = Math.max(1, Math.ceil(total / REQUEST_PAGE_SIZE));
    const rangeStart = total === 0 ? 0 : (page - 1) * REQUEST_PAGE_SIZE + 1;
    const rangeEnd = Math.min(page * REQUEST_PAGE_SIZE, total);
    const pageWindow = getPageWindow(page, totalPages);
    const line = pendingLine(pendingCount);
    const empty = EMPTY_TEXTS[filter];

    return (
        <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
            {/* #196: the name of the tab (React puts it in <head>) */}
            <title>Solicitudes de parqueaderos | PARKEA</title>
            <h1 ref={headingRef} tabIndex={-1} className="text-title font-display uppercase text-neutral-900 focus:outline-none">
                Solicitudes de parqueaderos
            </h1>
            {/* HU-38 (#494): parking requests (HU-33) and, apart, the
                invitations of zone administrators that were accepted */}
            <div role="tablist" aria-label="Tipo de solicitud" className="mt-4 flex flex-wrap gap-1 border-b border-neutral-200">
                {TABS.map((option, index) => {
                    const selected = tab === option.id;
                    return (
                        <button
                            key={option.id}
                            ref={(element) => { tabRefs.current[index] = element; }}
                            type="button"
                            role="tab"
                            id={`requests-tab-${option.id}`}
                            aria-selected={selected}
                            aria-controls="requests-panel"
                            tabIndex={selected ? 0 : -1}
                            onClick={() => chooseTab(option.id)}
                            onKeyDown={(event) => handleTabKey(event, index)}
                            className={`-mb-px min-h-11 border-b-[3px] px-4 text-label transition-colors ${
                                selected ? 'border-parkea-600 font-semibold text-parkea-700' : 'border-transparent text-neutral-600 hover:text-parkea-600'
                            }`}
                        >
                            {tabLabel(option.label, option.id === 'join' ? joinPending : pendingCount)}
                        </button>
                    );
                })}
            </div>

            <div role="tabpanel" id="requests-panel" aria-labelledby={`requests-tab-${tab}`}>
                {tab === 'join' ? (
                    <JoinZoneRequests headingRef={headingRef} onPendingCount={setJoinPending} />
                ) : (
                    <>
                        <p className="mt-4 text-body text-neutral-600">
                            {PENDING_LEAD}
                            {line.count && ' '}
                            {line.count && <strong className="font-semibold text-neutral-900">{line.count}</strong>}
                            {line.rest && ` ${line.rest}`}
                        </p>

                        {/* The live region is always on the page, so a screen reader reads
                            the new message; the message gets the focus after an answer */}
                        <div role="status" aria-live="polite">
                            {successMessage && (
                                <p
                                    ref={successRef}
                                    tabIndex={-1}
                                    className="motion-safe:animate-fade-in mt-4 flex items-center gap-2 rounded-md bg-parkea-50 px-3 py-2 text-caption text-parkea-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-parkea-600"
                                >
                                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    {successMessage}
                                </p>
                            )}
                        </div>

                        <div role="group" aria-label="Filtrar solicitudes por estado" className="mt-6 flex flex-wrap gap-2">
                            {REQUEST_FILTERS.map((option) => {
                                const selected = filter === option.status;
                                return (
                                    <button
                                        key={option.label}
                                        type="button"
                                        onClick={() => chooseFilter(option.status)}
                                        aria-pressed={selected}
                                        className={`min-h-11 rounded-full border px-4 py-2 text-label transition-colors ${
                                            selected
                                                ? 'border-parkea-600 bg-parkea-600 font-medium text-white'
                                                : 'border-neutral-300 bg-white text-neutral-800 hover:border-parkea-600 hover:text-parkea-600'
                                        }`}
                                    >
                                        {filterLabel(option, pendingCount)}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="mt-6">
                            {loading && (
                                <p role="status" aria-live="polite" className="rounded-lg border border-neutral-200 bg-white p-6 text-body text-neutral-600">
                                    Cargando solicitudes…
                                </p>
                            )}

                            {!loading && error && (
                                <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-neutral-200 bg-white p-6">
                                    <p className="flex items-center gap-2 text-body text-danger">
                                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                                        {loadErrorText('No pudimos cargar las solicitudes.', error)}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={handleRetry}
                                        className="rounded-md border border-danger px-3 py-1.5 text-label text-danger transition-colors hover:bg-danger-soft"
                                    >
                                        Reintentar
                                    </button>
                                </div>
                            )}

                            {!loading && !error && requests.length === 0 && (
                                <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-neutral-300 bg-white px-6 py-12 text-center">
                                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-parkea-50 text-parkea-600">
                                        <Inbox className="h-6 w-6" aria-hidden="true" />
                                    </span>
                                    <p className="text-subtitle-sm font-semibold text-neutral-900">{empty.title}</p>
                                    {empty.hint && <p className="text-body text-neutral-600">{empty.hint}</p>}
                                </div>
                            )}

                            {!loading && !error && requests.length > 0 && (
                                <>
                                    <ul className="flex flex-col gap-4">
                                        {requests.map((request) => (
                                            <RequestCard
                                                key={request.id}
                                                request={request}
                                                open={openIds.has(request.id)}
                                                onToggle={() => toggleDetail(request.id)}
                                                onApprove={openApprove}
                                                onReject={openReject}
                                            />
                                        ))}
                                    </ul>

                                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white px-4 py-3">
                                        <p ref={rangeRef} tabIndex={-1} className="text-caption text-neutral-600 focus:outline-none">
                                            Mostrando {rangeStart} a {rangeEnd} de {total} solicitudes
                                        </p>
                                        <nav aria-label="Paginación de solicitudes" className="flex flex-wrap items-center gap-0.5 sm:gap-1">
                                            <button
                                                type="button"
                                                onClick={() => goToPage(1)}
                                                aria-disabled={page === 1 || undefined}
                                                aria-label="Primera página"
                                                className={`${PAGE_BUTTON} max-sm:hidden`}
                                            >
                                                <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (page > 1) goToPage(page - 1);
                                                }}
                                                aria-disabled={page === 1 || undefined}
                                                aria-label="Página anterior"
                                                className={PAGE_BUTTON}
                                            >
                                                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                                            </button>
                                            {pageWindow.map((item) =>
                                                typeof item === 'number' ? (
                                                    <button
                                                        key={item}
                                                        type="button"
                                                        onClick={() => goToPage(item)}
                                                        aria-label={`Página ${item}`}
                                                        aria-current={item === page ? 'page' : undefined}
                                                        className={`flex h-7 w-6 items-center justify-center rounded-md text-label transition-colors sm:w-7 ${item === page ? 'bg-parkea-600 font-medium text-white' : 'text-neutral-600 hover:bg-neutral-100'}`}
                                                    >
                                                        {item}
                                                    </button>
                                                ) : (
                                                    <span key={item} className="px-0.5 text-neutral-600 sm:px-1" aria-hidden="true">
                                                        …
                                                    </span>
                                                ),
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (page < totalPages) goToPage(page + 1);
                                                }}
                                                aria-disabled={page === totalPages || undefined}
                                                aria-label="Página siguiente"
                                                className={PAGE_BUTTON}
                                            >
                                                <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => goToPage(totalPages)}
                                                aria-disabled={page === totalPages || undefined}
                                                aria-label="Última página"
                                                className={`${PAGE_BUTTON} max-sm:hidden`}
                                            >
                                                <ChevronsRight className="h-4 w-4" aria-hidden="true" />
                                            </button>
                                        </nav>
                                    </div>
                                </>
                            )}
                        </div>
                    </>
                )}
            </div>

            <ConfirmDialog
                open={review?.type === 'approve'}
                title="Aprobar solicitud"
                message={review?.type === 'approve' ? approveMessage(review.request) : ''}
                confirmLabel="Aprobar solicitud"
                cancelLabel="Cancelar"
                confirming={confirming}
                confirmDisabled={answerBlocked}
                error={reviewError}
                onConfirm={handleApprove}
                onCancel={closeReview}
                fallbackFocusRef={headingRef}
            />

            <ConfirmDialog
                open={review?.type === 'reject'}
                variant="danger"
                title="Rechazar solicitud"
                message={review?.type === 'reject' ? rejectMessage(review.request) : ''}
                confirmLabel="Rechazar solicitud"
                cancelLabel="Cancelar"
                confirming={confirming}
                confirmDisabled={answerBlocked}
                error={reviewError}
                onConfirm={handleReject}
                onCancel={closeReview}
                fallbackFocusRef={headingRef}
            >
                <div className="flex flex-col gap-1.5">
                    <label htmlFor="reject-reason" className="text-label text-neutral-900">
                        Motivo del rechazo <span className="text-danger" aria-hidden="true">*</span>
                    </label>
                    <p id="reject-reason-help" className="text-caption text-neutral-600">
                        Entre 20 y 500 caracteres. La persona lo verá en el correo y en "Mi solicitud".
                    </p>
                    {/* The counter is joined to the field, and is not read aloud
                        with each key; no maxLength, so nothing is cut (#388) */}
                    <textarea
                        ref={reasonRef}
                        id="reject-reason"
                        rows={4}
                        required
                        // #526: the request already left with this reason
                        readOnly={confirming || answerBlocked}
                        value={reason}
                        onChange={(e) => changeReason(e.target.value)}
                        aria-invalid={Boolean(reasonError) || undefined}
                        aria-describedby={`reject-reason-help reject-reason-count${reasonError ? ' reject-reason-error' : ''}`}
                        className={`w-full resize-y rounded-md border px-3 py-2 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-parkea-600 ${reasonError ? 'border-danger' : 'border-neutral-300'}`}
                    />
                    <p id="reject-reason-count" className="text-right font-mono text-caption tabular-nums text-neutral-600">
                        {reasonCounter(reason)}
                    </p>
                    {reasonError && (
                        <p id="reject-reason-error" className="flex items-center gap-1.5 text-caption text-danger">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {reasonError}
                        </p>
                    )}
                </div>
            </ConfirmDialog>
        </div>
    );
}
