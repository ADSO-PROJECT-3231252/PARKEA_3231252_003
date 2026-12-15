import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import {
    answerPqrs,
    getAdminPqrs,
    markPqrsInReview,
} from '../services/pqrsService';
import {
    PQRS_STATUSES,
    pqrsStatusLabel,
    pqrsTypeLabel,
} from '../utils/pqrs';
import {
    loadErrorText,
    loadFailure,
    translateError,
} from '../utils/errorMessages';
import { formatDateTime } from '../utils/format';

const PAGE_CLASS = 'mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6';

function PqrsAdminCard({
    item,
    answer,
    actionError,
    onAnswerChange,
    onReview,
    onAnswer,
}) {
    return (
        <li className="rounded-lg border border-neutral-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-caption text-neutral-600">
                        {pqrsTypeLabel(item.type)}
                    </p>

                    <h2 className="mt-1 text-subtitle font-display uppercase text-neutral-900 wrap-anywhere">
                        {item.subject}
                    </h2>

                    <p className="mt-1 text-caption text-neutral-600">
                        Usuario: {item.user?.fullName ?? item.userId}
                    </p>

                    <p className="text-caption text-neutral-600">
                        {item.user?.email ?? ''}
                    </p>
                </div>

                <span className="rounded-md bg-parkea-50 px-2.5 py-1 text-caption font-medium text-parkea-700">
                    {pqrsStatusLabel(item.status)}
                </span>
            </div>

            <p className="mt-4 whitespace-pre-wrap break-words text-body text-neutral-800">
                {item.message}
            </p>

            {item.zoneId && (
                <p className="mt-3 text-caption text-neutral-600">
                    Zona relacionada: {item.zone?.name ?? item.zoneId}
                </p>
            )}

            <p className="mt-3 text-caption text-neutral-500">
                Enviada: {formatDateTime(item.createdAt)}
            </p>

            {item.answer && (
                <div className="mt-4 rounded-md bg-neutral-50 p-4">
                    <h3 className="text-label font-medium text-neutral-900">
                        Respuesta enviada
                    </h3>

                    <p className="mt-1 whitespace-pre-wrap break-words text-body text-neutral-800">
                        {item.answer}
                    </p>
                </div>
            )}

            {item.status !== 'Answered' && (
                <div className="mt-5 border-t border-neutral-100 pt-4">
                    {item.status === 'New' && (
                        <button
                            type="button"
                            onClick={() => onReview(item.id)}
                            className="rounded-md border border-parkea-600 px-4 py-2 text-label text-parkea-600 hover:bg-parkea-50"
                        >
                            Marcar en revisión
                        </button>
                    )}

                    <label
                        htmlFor={`answer-${item.id}`}
                        className="mt-4 block text-label font-medium text-neutral-900"
                    >
                        Respuesta
                    </label>

                    <textarea
                        id={`answer-${item.id}`}
                        value={answer}
                        onChange={(event) => onAnswerChange(item.id, event.target.value)}
                        rows={4}
                        className="mt-1 w-full resize-y rounded-md border border-neutral-300 px-3 py-2 text-body"
                        aria-describedby={
                            actionError ? `answer-error-${item.id}` : undefined
                        }
                    />

                    {actionError && (
                        <p
                            id={`answer-error-${item.id}`}
                            role="alert"
                            className="mt-1 text-caption text-danger"
                        >
                            {actionError}
                        </p>
                    )}

                    <button
                        type="button"
                        onClick={() => onAnswer(item.id)}
                        className="mt-3 rounded-md bg-parkea-600 px-4 py-2 text-label font-medium text-white hover:bg-parkea-700"
                    >
                        Responder
                    </button>
                </div>
            )}
        </li>
    );
}

export default function AdminPqrs() {
    const [items, setItems] = useState([]);
    const [selectedStatus, setSelectedStatus] = useState('');
    const [answers, setAnswers] = useState({});
    const [loading, setLoading] = useState(true);
    const [failure, setFailure] = useState(null);
    const [actionError, setActionError] = useState(null);
    const [notice, setNotice] = useState('');

    const loadPqrs = useCallback(
        () =>
            getAdminPqrs(selectedStatus)
                .then(({ data }) => {
                    setItems(data.pqrs ?? []);
                    setFailure(null);
                })
                .catch((error) => {
                    setFailure(loadFailure(error));
                })
                .finally(() => {
                    setLoading(false);
                }),
        [selectedStatus],
    );

    useEffect(() => {
        loadPqrs();
    }, [loadPqrs]);

    const handleStatusChange = (event) => {
        setLoading(true);
        setSelectedStatus(event.target.value);
        setNotice('');
        setActionError(null);
    };

    const handleAnswerChange = (id, value) => {
        setAnswers((current) => ({
            ...current,
            [id]: value,
        }));

        setActionError(null);
    };

    const handleReview = async (id) => {
        setActionError(null);
        setNotice('');

        try {
            await markPqrsInReview(id);
            setNotice('La PQRS fue marcada en revisión.');
            await loadPqrs();
        } catch (error) {
            setActionError({
                id,
                text: translateError(error.response?.data?.code),
            });
        }
    };

    const handleAnswer = async (id) => {
        const answer = answers[id]?.trim() ?? '';

        if (!answer) {
            setActionError({
                id,
                text: 'Escribe una respuesta antes de enviarla.',
            });
            return;
        }

        setActionError(null);
        setNotice('');

        try {
            await answerPqrs(id, answer);

            setAnswers((current) => ({
                ...current,
                [id]: '',
            }));

            setNotice('La respuesta fue enviada correctamente.');
            await loadPqrs();
        } catch (error) {
            setActionError({
                id,
                text: translateError(error.response?.data?.code),
            });
        }
    };

    const handleRetry = () => {
        setLoading(true);
        loadPqrs();
    };

    return (
        <div className={PAGE_CLASS}>
            <title>Gestión de PQRS | PARKEA</title>

            <h1 className="text-title font-display uppercase text-neutral-900">
                Gestión de PQRS
            </h1>

            <p className="mt-1 text-body text-neutral-600">
                Revisa y responde las solicitudes de los usuarios.
            </p>

            <div className="mt-6 rounded-lg border border-neutral-200 bg-white p-5 sm:p-8">
                <label
                    htmlFor="pqrs-status-filter"
                    className="block text-label font-medium text-neutral-900"
                >
                    Filtrar por estado
                </label>

                <select
                    id="pqrs-status-filter"
                    value={selectedStatus}
                    onChange={handleStatusChange}
                    className="mt-1 w-full max-w-sm rounded-md border border-neutral-300 bg-white px-3 py-2 text-body"
                >
                    <option value="">Todas</option>

                    {PQRS_STATUSES.map((status) => (
                        <option key={status.value} value={status.value}>
                            {status.label}
                        </option>
                    ))}
                </select>

                {notice && (
                    <p
                        role="status"
                        className="mt-4 rounded-md bg-parkea-50 px-3 py-2 text-body text-parkea-700"
                    >
                        {notice}
                    </p>
                )}

                {loading && (
                    <p role="status" className="mt-6 text-body text-neutral-600">
                        Cargando PQRS…
                    </p>
                )}

                {failure && (
                    <div
                        role="alert"
                        className="mt-6 rounded-lg border border-danger-soft bg-danger-soft p-5"
                    >
                        <p className="flex items-center gap-2 text-body text-danger">
                            <AlertCircle className="h-4 w-4" aria-hidden="true" />
                            {loadErrorText('No pudimos cargar las PQRS.', failure)}
                        </p>

                        <button
                            type="button"
                            onClick={handleRetry}
                            className="mt-3 flex items-center gap-2 rounded-md border border-danger px-3 py-2 text-label text-danger"
                        >
                            <RefreshCw className="h-4 w-4" aria-hidden="true" />
                            Reintentar
                        </button>
                    </div>
                )}

                {!loading && !failure && items.length === 0 && (
                    <p className="mt-6 rounded-lg border border-neutral-200 p-5 text-body text-neutral-600">
                        No hay PQRS para este filtro.
                    </p>
                )}

                {!loading && !failure && items.length > 0 && (
                    <ul className="mt-6 space-y-4">
                        {items.map((item) => (
                            <PqrsAdminCard
                                key={item.id}
                                item={item}
                                answer={answers[item.id] ?? ''}
                                actionError={
                                    actionError?.id === item.id
                                        ? actionError.text
                                        : ''
                                }
                                onAnswerChange={handleAnswerChange}
                                onReview={handleReview}
                                onAnswer={handleAnswer}
                            />
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}
