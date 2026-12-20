import { useCallback, useRef, useEffect, useState } from 'react';
import ConfirmDialog from '../components/ConfirmDialog';
import PqrsBadge from '../components/PqrsBadge';
import { usePqrsList } from '../hooks/usePqrsList';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { answerPqrs, getAdminPqrs, markPqrsInReview } from '../services/pqrsService';
import { PQRS_STATUSES, cleanText, countText, textError, pqrsTypeLabel } from '../utils/pqrs';
import { loadErrorText, translateError } from '../utils/errorMessages';
import { colombiaDateTime } from '../utils/zoneRequestReview';
import { zoneInputClass as inputClass } from '../utils/zoneForm';

const PAGE_CLASS = 'mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6';

function PqrsAdminCard({ item, answer, actionError, busy, onAnswerChange, onReview, onAnswer }) {
    return (
        <li className="rounded-lg border border-neutral-200 bg-white p-4 wrap-anywhere">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-caption text-neutral-600">{pqrsTypeLabel(item.type)}</p>

                    <h2 className="mt-1 text-subtitle font-display uppercase text-neutral-900 wrap-anywhere">
                        {item.subject}
                    </h2>

                    {item.user?.fullName && (
                        <p className="text-caption text-neutral-600">Usuario: {item.user.fullName}</p>
                    )}
                    {item.user?.email && <p className="text-caption text-neutral-600">{item.user.email}</p>}
                </div>

                <PqrsBadge status={item.status} />
            </div>

            <p className="mt-4 whitespace-pre-wrap wrap-anywhere text-body text-neutral-800">{item.message}</p>

            {item.zoneId && (
                <p className="mt-3 text-caption text-neutral-600">
                    Zona relacionada: {item.zone?.name || 'Zona no disponible'}
                </p>
            )}

            <p className="mt-3 text-caption text-neutral-600">Enviada: {colombiaDateTime(item.createdAt)}</p>

            {item.answer && (
                <div className="mt-4 rounded-md bg-neutral-50 p-4">
                    <h3 className="text-label font-medium text-neutral-900">Respuesta enviada</h3>

                    <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-body text-neutral-800">{item.answer}</p>
                    {item.answeredAt && (
                        <p className="mt-2 text-caption text-neutral-600">
                            Respondida el {colombiaDateTime(item.answeredAt)}
                        </p>
                    )}
                </div>
            )}

            {item.status !== 'Answered' && (
                <div className="mt-5 border-t border-neutral-100 pt-4">
                    {item.status === 'New' && (
                        <button
                            type="button"
                            aria-label={'Marcar en revisión: ' + item.subject}
                            aria-disabled={busy || undefined}
                            onClick={() => onReview(item)}
                            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60 rounded-md border border-parkea-600 px-4 py-2 text-label text-parkea-600 hover:bg-parkea-50"
                        >
                            Marcar en revisión
                        </button>
                    )}

                    <label htmlFor={`answer-${item.id}`} className="mt-4 block text-label font-medium text-neutral-900">
                        Respuesta
                    </label>

                    <textarea
                        id={`answer-${item.id}`}
                        value={answer}
                        onChange={(event) => onAnswerChange(item.id, event.target.value)}
                        rows={4}
                        required
                        readOnly={busy}
                        aria-label={'Respuesta: ' + item.subject}
                        aria-invalid={Boolean(actionError)}
                        className={`mt-1 resize-y ${inputClass(Boolean(actionError))}`}
                        aria-describedby={(actionError ? `answer-error-${item.id} ` : '') + `count-${item.id}`}
                    />

                    <p id={'count-' + item.id} className="text-caption text-neutral-600">
                        {countText(answer)} de 2000 caracteres
                    </p>
                    {actionError && (
                        <p id={`answer-error-${item.id}`} role="alert" className="mt-1 text-caption text-danger">
                            {actionError}
                        </p>
                    )}

                    <button
                        type="button"
                        aria-label={'Responder: ' + item.subject}
                        aria-disabled={busy || undefined}
                        onClick={() => onAnswer(item)}
                        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60 press mt-3 rounded-md bg-parkea-600 px-4 py-2 text-label font-medium text-white hover:bg-parkea-700"
                    >
                        Responder
                    </button>
                </div>
            )}
        </li>
    );
}

export default function AdminPqrs() {
    const [selectedStatus, setSelectedStatus] = useState('');
    const read = useCallback(() => getAdminPqrs(selectedStatus), [selectedStatus]);
    const { items, loading, failure, reset, refresh } = usePqrsList(read);
    const [answers, setAnswers] = useState({});
    const [busy, setBusy] = useState(false);
    const lock = useRef(false);
    const [pending, setPending] = useState(null);
    const [notice, setNotice] = useState(null);
    const [actionError, setActionError] = useState(null);
    const feedback = useRef(null);
    const listTitle = useRef(null);

    function retryList() {
        listTitle.current?.focus();
        refresh();
    }

    const filter = useRef(null);
    useEffect(() => {
        if (notice) feedback.current?.focus();
    }, [notice]);
    useEffect(() => {
        if (actionError) document.getElementById('answer-' + actionError.id)?.focus();
    }, [actionError]);
    function handleStatusChange(event) {
        if (selectedStatus === event.target.value) return;
        reset();
        setSelectedStatus(event.target.value);
        setNotice(null);
        setActionError(null);
    }
    function handleAnswerChange(id, value) {
        setAnswers((current) => ({ ...current, [id]: value }));
        if (actionError?.id === id) setActionError(null);
    }
    function handleAnswer(item) {
        if (lock.current) return;
        const value = answers[item.id] ?? '';
        const text = textError(value, 2000, 'Escribe una respuesta antes de enviarla.');
        setNotice(null);
        if (text) {
            setActionError({ id: item.id, text });
            return;
        }
        setActionError(null);
        setPending(item);
    }
    async function decide(item, reply) {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        setNotice(null);
        setActionError(null);
        const { id } = item;
        try {
            if (reply) {
                await answerPqrs(id, cleanText(answers[id]));
                setAnswers((current) => ({ ...current, [id]: '' }));
            } else await markPqrsInReview(id);
            setPending(null);
            setNotice({ text: reply ? 'La respuesta fue enviada correctamente.' : 'La PQRS fue marcada en revisión.' });
            await refresh();
        } catch (error) {
            setPending(null);
            const { status, data } = error.response ?? {};
            if (reply && status === 400) {
                setActionError({ id, text: 'Revisa la respuesta. Escribe entre 1 y 2000 caracteres visibles.' });
            } else {
                setNotice({ error: true, text: translateError(data?.code) });
                if (
                    status === 404 ||
                    status === 409 ||
                    ['PQRS_NOT_FOUND', 'PQRS_ALREADY_ANSWERED'].includes(data?.code)
                )
                    await refresh();
            }
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    return (
        <div className={PAGE_CLASS}>
            <ConfirmDialog
                open={Boolean(pending)}
                title="¿Enviar respuesta?"
                message={
                    'Se enviará por correo la respuesta a "' + (pending?.subject ?? '') + '". No podrás cambiarla.'
                }
                confirmLabel="Enviar respuesta"
                confirming={busy}
                onCancel={() => setPending(null)}
                onConfirm={() => decide(pending, true)}
                fallbackFocusRef={filter}
            >
                <div
                    role="region"
                    aria-label="Respuesta que se enviará"
                    tabIndex={0}
                    className="max-h-40 overflow-y-auto wrap-anywhere whitespace-pre-wrap"
                >
                    {cleanText(answers[pending?.id] ?? '')}
                </div>
            </ConfirmDialog>
            <title>Gestión de PQRS | PARKEA</title>

            <h1 ref={listTitle} tabIndex={-1} className="text-title font-display uppercase text-neutral-900">
                Gestión de PQRS
            </h1>

            <p className="mt-1 text-body text-neutral-600">Revisa y responde las solicitudes de los usuarios.</p>

            <div className="mt-6 rounded-lg border border-neutral-200 bg-white p-5 sm:p-8">
                <label htmlFor="pqrs-status-filter" className="block text-label font-medium text-neutral-900">
                    Filtrar por estado
                </label>

                <select
                    id="pqrs-status-filter"
                    ref={filter}
                    disabled={busy}
                    value={selectedStatus}
                    onChange={handleStatusChange}
                    className={`mt-1 max-w-sm ${inputClass(false)}`}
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
                        ref={feedback}
                        tabIndex={-1}
                        role={notice.error ? 'alert' : 'status'}
                        className={
                            'mt-4 rounded-md p-3 ' +
                            (notice.error ? 'bg-danger-soft text-danger' : 'bg-parkea-50 text-parkea-700')
                        }
                    >
                        {notice.text}
                    </p>
                )}

                {loading && (
                    <p role="status" className="mt-6 text-body text-neutral-600">
                        Cargando PQRS…
                    </p>
                )}

                {failure && (
                    <div role="alert" className="motion-safe:animate-fade-in mt-6 rounded-lg border border-danger-soft bg-danger-soft p-5">
                        <p className="flex items-center gap-2 text-body text-danger">
                            <AlertCircle className="h-4 w-4" aria-hidden="true" />
                            {loadErrorText('No pudimos cargar las PQRS.', failure)}
                        </p>

                        <button
                            type="button"
                            onClick={retryList}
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
                                actionError={actionError?.id === item.id ? actionError.text : ''}
                                onAnswerChange={handleAnswerChange}
                                busy={busy}
                                onReview={(row) => decide(row, false)}
                                onAnswer={handleAnswer}
                            />
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}
