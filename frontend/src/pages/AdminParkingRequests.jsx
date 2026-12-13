import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronUp, Inbox } from 'lucide-react';
import ZoneRequestDetail from '../components/ZoneRequestDetail';
import { getZoneRequests } from '../services/adminService';
import { loadErrorText, loadFailure } from '../utils/errorMessages';
import { getPageWindow } from '../utils/adminUsersHelpers';
import { statusOf } from '../utils/zoneRequest';
import {
    DEFAULT_REQUEST_FILTER,
    EMPTY_TEXTS,
    PENDING_LEAD,
    REQUEST_FILTERS,
    REQUEST_PAGE_SIZE,
    colombiaDateTime,
    filterLabel,
    pendingLine,
    reviewedLine,
} from '../utils/zoneRequestReview';

// #485 (HU-33, HU-32 AC-09): "Solicitudes", where the super admin reads the
// requests to register a parking lot. Mockup approved by the Product Owner
// on December 12.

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
function RequestCard({ request, open, onToggle }) {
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
                        <span className="font-mono tabular-nums">{colombiaDateTime(request.created_at)}</span>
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
            {open && <ZoneRequestDetail id={detailId} request={request} />}
        </li>
    );
}

export default function AdminParkingRequests() {
    const [filter, setFilter] = useState(DEFAULT_REQUEST_FILTER);
    const [page, setPage] = useState(1);
    const [requests, setRequests] = useState([]);
    const [total, setTotal] = useState(0);
    const [pendingCount, setPendingCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    // Bumped by "Reintentar" (and, later, after approving or rejecting)
    const [reloadKey, setReloadKey] = useState(0);
    // The requests whose detail is open, by id
    const [openIds, setOpenIds] = useState(() => new Set());

    // After a change of page the focus goes to the range ("Mostrando…"), so it
    // is not lost with the buttons that change
    const rangeRef = useRef(null);
    const focusRangeAfterLoad = useRef(false);

    useEffect(() => {
        // A response that arrives after a newer request started is dropped
        let active = true;
        getZoneRequests({ status: filter || undefined, page, limit: REQUEST_PAGE_SIZE })
            .then(({ data }) => {
                if (!active) return;
                setRequests(data.requests ?? []);
                setTotal(data.total ?? 0);
                setPendingCount(data.pendingCount ?? 0);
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
            rangeRef.current?.focus();
        }
    }, [loading]);

    const startLoading = () => {
        setLoading(true);
        setError(false);
    };

    const chooseFilter = (status) => {
        if (status === filter) return;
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

    const handleRetry = () => {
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
            <h1 className="text-title font-display uppercase text-neutral-900">Solicitudes de parqueaderos</h1>
            <p className="mt-1 text-body text-neutral-600">
                {PENDING_LEAD}{' '}
                {line.count && <strong className="font-semibold text-neutral-900">{line.count}</strong>}
                {line.count && ' '}
                {line.rest}
            </p>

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
        </div>
    );
}
