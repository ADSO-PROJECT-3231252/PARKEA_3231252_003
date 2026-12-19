import { useRef, useEffect, useState } from 'react';
import PqrsBadge from '../components/PqrsBadge';
import { usePqrsList } from '../hooks/usePqrsList';
import { AlertCircle, RefreshCw, Send } from 'lucide-react';
import { createPqrs, getMyPqrs } from '../services/pqrsService';
import { getZones } from '../services/zoneService';
import { PQRS_TYPES, cleanText, countText, textError, pqrsTypeLabel } from '../utils/pqrs';
import { loadErrorText, translateError } from '../utils/errorMessages';
import { colombiaDateTime } from '../utils/zoneRequestReview';
import { zoneInputClass as inputClass } from '../utils/zoneForm';

const EMPTY_FORM = {
    type: '',
    subject: '',
    message: '',
    zoneId: '',
};

const PAGE_CLASS = 'mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6';

function PqrsCard({ item }) {
    return (
        <li className="rounded-lg border border-neutral-200 bg-white p-4 wrap-anywhere">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <p className="text-caption text-neutral-600">{pqrsTypeLabel(item.type)}</p>

                    <h3 className="mt-1 text-subtitle font-display uppercase text-neutral-900 wrap-anywhere">
                        {item.subject}
                    </h3>
                </div>

                <PqrsBadge status={item.status} />
            </div>

            <p className="mt-3 whitespace-pre-wrap wrap-anywhere text-body text-neutral-800">{item.message}</p>

            {item.zoneId && (
                <p className="mt-3 text-caption text-neutral-600">
                    Zona relacionada: {item.zone?.name || 'Zona no disponible'}
                </p>
            )}

            <p className="mt-3 text-caption text-neutral-600">Enviada: {colombiaDateTime(item.createdAt)}</p>

            {item.answer && (
                <div className="mt-4 rounded-md bg-neutral-50 p-4">
                    <h4 className="text-label font-medium text-neutral-900">Respuesta de PARKEA</h4>

                    <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-body text-neutral-800">{item.answer}</p>
                    {item.answeredAt && (
                        <p className="mt-2 text-caption text-neutral-600">
                            Respondida el {colombiaDateTime(item.answeredAt)}
                        </p>
                    )}
                </div>
            )}
        </li>
    );
}

export default function Pqrs() {
    const [form, setForm] = useState(EMPTY_FORM);
    const { items, loading, failure, refresh } = usePqrsList(getMyPqrs);
    const [zones, setZones] = useState([]);
    const [zoneFailure, setZoneFailure] = useState(false);
    const [errors, setErrors] = useState({});
    const [notice, setNotice] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const busy = useRef(false);
    const formRef = useRef(null);
    const feedback = useRef(null);
    const listTitle = useRef(null);

    function retryList() {
        listTitle.current?.focus();
        refresh();
    }

    useEffect(() => {
        let active = true;
        getZones()
            .then(({ data }) => {
                if (active) setZones(data.zones ?? []);
            })
            .catch(() => {
                if (active) setZoneFailure(true);
            });
        return () => {
            active = false;
        };
    }, []);
    useEffect(() => {
        if (notice || errors.general) feedback.current?.focus();
    }, [notice, errors.general]);
    function handleChange({ target: { name, value } }) {
        setForm((current) => ({ ...current, [name]: value }));
        setErrors((current) => ({ ...current, [name]: '', general: '' }));
        setNotice('');
    }
    const pendingFocus = useRef(false);
    function report(fields) {
        setErrors(fields);
        pendingFocus.current = true;
    }
    useEffect(() => {
        if (!pendingFocus.current || submitting) return;
        pendingFocus.current = false;
        const fields = errors;
        const name = ['type', 'subject', 'message', 'zoneId'].find((key) => fields[key]);
        if (name) formRef.current.elements.namedItem(name)?.focus();
    }, [errors, submitting]);
    async function handleSubmit(event) {
        event.preventDefault();
        if (busy.current) return;
        setNotice('');
        const fields = {
            type: form.type ? '' : 'Selecciona un tipo de PQRS.',
            subject: textError(form.subject, 100, 'Escribe un asunto.'),
            message: textError(form.message, 2000, 'Escribe el mensaje.'),
        };
        if (Object.values(fields).some(Boolean)) {
            report(fields);
            return;
        }
        busy.current = true;
        setSubmitting(true);
        setErrors({});
        try {
            await createPqrs({
                type: form.type,
                subject: cleanText(form.subject),
                message: cleanText(form.message),
                zoneId: form.zoneId || null,
            });
            setForm(EMPTY_FORM);
            setNotice('Tu PQRS fue enviada correctamente.');
            refresh();
        } catch (error) {
            const { code, errors: details = [] } = error.response?.data ?? {};
            const hints = {
                type: 'Selecciona un tipo válido.',
                subject: 'Revisa el asunto (1 a 100 caracteres).',
                message: 'Revisa el mensaje (1 a 2000 caracteres).',
                zoneId: 'Selecciona una zona válida.',
            };
            const next = {};
            if (code === 'ZONE_NOT_FOUND') next.zoneId = translateError(code);
            if (code === 'VALIDATION_ERROR' && Array.isArray(details))
                for (const { path } of details) if (Object.hasOwn(hints, path)) next[path] = hints[path];
            report(Object.keys(next).length ? next : { general: translateError(code) });
        } finally {
            busy.current = false;
            setSubmitting(false);
        }
    }
    return (
        <div className={PAGE_CLASS}>
            <title>PQRS | PARKEA</title>

            <h1 className="text-title font-display uppercase text-neutral-900">PQRS</h1>

            <p className="mt-1 text-body text-neutral-600">Envíanos una petición, queja, reclamo o sugerencia.</p>

            <section
                aria-labelledby="pqrs-form-title"
                className="mt-6 rounded-lg border border-neutral-200 bg-white p-5 sm:p-8"
            >
                <h2 id="pqrs-form-title" className="text-subtitle font-display uppercase text-neutral-900">
                    Enviar una PQRS
                </h2>

                <p className="mt-1 text-body text-neutral-600">
                    Los campos marcados con <span className="text-danger" aria-hidden="true">*</span>
                    <span className="sr-only">asterisco</span> son obligatorios.
                </p>

                {errors.general && (
                    <p
                        role="alert"
                        tabIndex={-1}
                        ref={feedback}
                        className="motion-safe:animate-fade-in mt-4 rounded-md bg-danger-soft p-3 text-danger"
                    >
                        {errors.general}
                    </p>
                )}
                {notice && (
                    <p
                        role="status"
                        ref={feedback}
                        tabIndex={-1}
                        className="motion-safe:animate-fade-in mt-4 rounded-md bg-parkea-50 px-3 py-2 text-body text-parkea-700"
                    >
                        {notice}
                    </p>
                )}

                <form ref={formRef} onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
                    <div>
                        <label htmlFor="pqrs-type" className="block text-label font-medium text-neutral-900">
                            Tipo <span className="text-danger" aria-hidden="true">*</span>
                        </label>

                        <select
                            id="pqrs-type"
                            name="type"
                            disabled={submitting}
                            required
                            value={form.type}
                            onChange={handleChange}
                            className={`mt-1 ${inputClass(errors.type)}`}
                            aria-invalid={Boolean(errors.type)}
                            aria-describedby={errors.type ? 'pqrs-type-error' : undefined}
                        >
                            <option value="">Selecciona un tipo</option>
                            {PQRS_TYPES.map((type) => (
                                <option key={type.value} value={type.value}>
                                    {type.label}
                                </option>
                            ))}
                        </select>

                        {errors.type && (
                            <p id="pqrs-type-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.type}
                            </p>
                        )}
                    </div>

                    <div>
                        <label htmlFor="pqrs-subject" className="block text-label font-medium text-neutral-900">
                            Asunto <span className="text-danger" aria-hidden="true">*</span>
                        </label>

                        <input
                            id="pqrs-subject"
                            name="subject"
                            readOnly={submitting}
                            value={form.subject}
                            onChange={handleChange}
                            required
                            className={`mt-1 ${inputClass(errors.subject)}`}
                            aria-invalid={Boolean(errors.subject)}
                            aria-describedby={errors.subject ? 'pqrs-subject-error subject-count' : 'subject-count'}
                        />

                        <p id="subject-count" className="mt-1 text-caption text-neutral-600">
                            {countText(form.subject)} de 100 caracteres
                        </p>

                        {errors.subject && (
                            <p id="pqrs-subject-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.subject}
                            </p>
                        )}
                    </div>

                    <div>
                        <label htmlFor="pqrs-message" className="block text-label font-medium text-neutral-900">
                            Mensaje <span className="text-danger" aria-hidden="true">*</span>
                        </label>

                        <textarea
                            id="pqrs-message"
                            name="message"
                            readOnly={submitting}
                            value={form.message}
                            onChange={handleChange}
                            required
                            rows={6}
                            className={`mt-1 resize-y ${inputClass(errors.message)}`}
                            aria-invalid={Boolean(errors.message)}
                            aria-describedby={errors.message ? 'pqrs-message-error message-count' : 'message-count'}
                        />

                        <p id="message-count" className="mt-1 text-caption text-neutral-600">
                            {countText(form.message)} de 2000 caracteres
                        </p>

                        {errors.message && (
                            <p id="pqrs-message-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.message}
                            </p>
                        )}
                    </div>

                    <div>
                        <label htmlFor="pqrs-zone" className="block text-label font-medium text-neutral-900">
                            Zona relacionada <span className="font-normal text-neutral-600">(opcional)</span>
                        </label>

                        <select
                            id="pqrs-zone"
                            name="zoneId"
                            disabled={submitting}
                            aria-invalid={Boolean(errors.zoneId)}
                            aria-describedby={errors.zoneId ? 'zone-error' : undefined}
                            value={form.zoneId}
                            onChange={handleChange}
                            className={`mt-1 ${inputClass(errors.zoneId)}`}
                        >
                            <option value="">Ninguna zona</option>

                            {zones.map((zone) => (
                                <option key={zone.id} value={zone.id}>
                                    {zone.name}
                                </option>
                            ))}
                        </select>
                        {errors.zoneId && (
                            <p role="alert" id="zone-error" className="mt-1 text-caption text-danger">
                                {errors.zoneId}
                            </p>
                        )}
                        {zoneFailure && (
                            <p role="alert" className="mt-1 text-caption text-danger">
                                No pudimos cargar las zonas. Puedes enviar sin zona.
                            </p>
                        )}
                    </div>
                    <button
                        type="submit"
                        aria-disabled={submitting || undefined}
                        className="press flex items-center gap-2 rounded-md bg-parkea-600 px-5 py-2 text-label font-medium text-white hover:bg-parkea-700 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
                    >
                        <Send className="h-4 w-4" aria-hidden="true" />
                        {submitting ? 'Enviando…' : 'Enviar PQRS'}
                    </button>
                </form>
            </section>

            <section aria-labelledby="my-pqrs-title" className="mt-8">
                <h2
                    ref={listTitle}
                    tabIndex={-1}
                    id="my-pqrs-title"
                    className="text-subtitle font-display uppercase text-neutral-900"
                >
                    Mis PQRS
                </h2>

                {loading && (
                    <p role="status" className="mt-4 text-body text-neutral-600">
                        Cargando tus PQRS…
                    </p>
                )}

                {failure && (
                    <div role="alert" className="motion-safe:animate-fade-in mt-4 rounded-lg border border-danger-soft bg-danger-soft p-5">
                        <p className="flex items-center gap-2 text-body text-danger">
                            <AlertCircle className="h-4 w-4" aria-hidden="true" />
                            {loadErrorText('No pudimos cargar tus PQRS.', failure)}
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
                    <p className="mt-4 rounded-lg border border-neutral-200 bg-white p-5 text-body text-neutral-600">
                        Todavía no has enviado ninguna PQRS.
                    </p>
                )}

                {!loading && !failure && items.length > 0 && (
                    <ul className="mt-4 space-y-4">
                        {items.map((item) => (
                            <PqrsCard key={item.id} item={item} />
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}
