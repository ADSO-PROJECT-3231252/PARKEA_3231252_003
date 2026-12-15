import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw, Send } from 'lucide-react';
import { createPqrs, getMyPqrs } from '../services/pqrsService';
import { getZones } from '../services/zoneService';
import {
    PQRS_TYPES,
    pqrsStatusLabel,
    pqrsTypeLabel,
} from '../utils/pqrs';
import {
    loadErrorText,
    loadFailure,
    translateError,
} from '../utils/errorMessages';
import { formatDateTime } from '../utils/format';

const EMPTY_FORM = {
    type: 'Petition',
    subject: '',
    message: '',
    zoneId: '',
};

const PAGE_CLASS = 'mx-auto w-[92%] max-w-[1800px] px-4 py-8 sm:px-6';

function PqrsCard({ item }) {
    return (
        <li className="rounded-lg border border-neutral-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <p className="text-caption text-neutral-600">
                        {pqrsTypeLabel(item.type)}
                    </p>

                    <h3 className="mt-1 text-subtitle font-display uppercase text-neutral-900 wrap-anywhere">
                        {item.subject}
                    </h3>
                </div>

                <span className="rounded-md bg-parkea-50 px-2.5 py-1 text-caption font-medium text-parkea-700">
                    {pqrsStatusLabel(item.status)}
                </span>
            </div>

            <p className="mt-3 whitespace-pre-wrap break-words text-body text-neutral-800">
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
                    <h4 className="text-label font-medium text-neutral-900">
                        Respuesta de PARKEA
                    </h4>

                    <p className="mt-1 whitespace-pre-wrap break-words text-body text-neutral-800">
                        {item.answer}
                    </p>
                </div>
            )}
        </li>
    );
}

export default function Pqrs() {
    const [form, setForm] = useState(EMPTY_FORM);
    const [items, setItems] = useState([]);
    const [zones, setZones] = useState([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [failure, setFailure] = useState(null);
    const [errors, setErrors] = useState({});
    const [notice, setNotice] = useState('');

    const loadPqrs = useCallback(
        () =>
            getMyPqrs()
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
        [],
    );

    useEffect(() => {
        loadPqrs();

        getZones()
            .then(({ data }) => setZones(data.zones ?? []))
            .catch(() => setZones([]));
    }, [loadPqrs]);

    const handleChange = (event) => {
        const { name, value } = event.target;

        setForm((current) => ({
            ...current,
            [name]: value,
        }));

        setErrors((current) => ({
            ...current,
            [name]: '',
        }));

        setNotice('');
    };

    const validate = () => {
        const nextErrors = {};

        if (!form.type) {
            nextErrors.type = 'Selecciona un tipo de PQRS.';
        }

        if (!form.subject.trim()) {
            nextErrors.subject = 'Escribe un asunto.';
        } else if (form.subject.trim().length > 100) {
            nextErrors.subject = 'El asunto no puede superar 100 caracteres.';
        }

        if (!form.message.trim()) {
            nextErrors.message = 'Escribe el mensaje.';
        } else if (form.message.trim().length > 2000) {
            nextErrors.message = 'El mensaje no puede superar 2000 caracteres.';
        }

        setErrors(nextErrors);
        return Object.keys(nextErrors).length === 0;
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        setNotice('');

        if (!validate()) return;

        setSubmitting(true);

        try {
            await createPqrs({
                type: form.type,
                subject: form.subject.trim(),
                message: form.message.trim(),
                zoneId: form.zoneId || null,
            });

            setForm(EMPTY_FORM);
            setErrors({});
            setNotice('Tu PQRS fue enviada correctamente.');
            await loadPqrs();
        } catch (error) {
            const responseErrors = error.response?.data?.errors ?? [];
            const nextErrors = {};

            responseErrors.forEach((item) => {
                if (item.path) {
                    nextErrors[item.path] = item.msg || 'Revisa este campo.';
                }
            });

            setErrors(nextErrors);

            if (Object.keys(nextErrors).length === 0) {
                setNotice(translateError(error.response?.data?.code));
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleRetry = () => {
        setLoading(true);
        loadPqrs();
    };

    return (
        <div className={PAGE_CLASS}>
            <title>PQRS | PARKEA</title>

            <h1 className="text-title font-display uppercase text-neutral-900">
                PQRS
            </h1>

            <p className="mt-1 text-body text-neutral-600">
                Envíanos una petición, queja, reclamo o sugerencia.
            </p>

            <section
                aria-labelledby="pqrs-form-title"
                className="mt-6 rounded-lg border border-neutral-200 bg-white p-5 sm:p-8"
            >
                <h2
                    id="pqrs-form-title"
                    className="text-subtitle font-display uppercase text-neutral-900"
                >
                    Enviar una PQRS
                </h2>

                {notice && (
                    <p
                        role="status"
                        className="mt-4 rounded-md bg-parkea-50 px-3 py-2 text-body text-parkea-700"
                    >
                        {notice}
                    </p>
                )}

                <form
                    onSubmit={handleSubmit}
                    noValidate
                    className="mt-6 space-y-5"
                >
                    <div>
                        <label
                            htmlFor="pqrs-type"
                            className="block text-label font-medium text-neutral-900"
                        >
                            Tipo *
                        </label>

                        <select
                            id="pqrs-type"
                            name="type"
                            value={form.type}
                            onChange={handleChange}
                            className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-body"
                            aria-invalid={Boolean(errors.type)}
                            aria-describedby={errors.type ? 'pqrs-type-error' : undefined}
                        >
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
                        <label
                            htmlFor="pqrs-subject"
                            className="block text-label font-medium text-neutral-900"
                        >
                            Asunto *
                        </label>

                        <input
                            id="pqrs-subject"
                            name="subject"
                            value={form.subject}
                            onChange={handleChange}
                            maxLength={100}
                            className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-body"
                            aria-invalid={Boolean(errors.subject)}
                            aria-describedby={errors.subject ? 'pqrs-subject-error' : undefined}
                        />

                        <p className="mt-1 text-caption text-neutral-600">
                            {form.subject.length} / 100
                        </p>

                        {errors.subject && (
                            <p id="pqrs-subject-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.subject}
                            </p>
                        )}
                    </div>

                    <div>
                        <label
                            htmlFor="pqrs-message"
                            className="block text-label font-medium text-neutral-900"
                        >
                            Mensaje *
                        </label>

                        <textarea
                            id="pqrs-message"
                            name="message"
                            value={form.message}
                            onChange={handleChange}
                            maxLength={2000}
                            rows={6}
                            className="mt-1 w-full resize-y rounded-md border border-neutral-300 px-3 py-2 text-body"
                            aria-invalid={Boolean(errors.message)}
                            aria-describedby={errors.message ? 'pqrs-message-error' : undefined}
                        />

                        <p className="mt-1 text-caption text-neutral-600">
                            {form.message.length} / 2000
                        </p>

                        {errors.message && (
                            <p id="pqrs-message-error" role="alert" className="mt-1 text-caption text-danger">
                                {errors.message}
                            </p>
                        )}
                    </div>

                    <div>
                        <label
                            htmlFor="pqrs-zone"
                            className="block text-label font-medium text-neutral-900"
                        >
                            Zona relacionada (opcional)
                        </label>

                        <select
                            id="pqrs-zone"
                            name="zoneId"
                            value={form.zoneId}
                            onChange={handleChange}
                            className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-body"
                        >
                            <option value="">Ninguna zona</option>

                            {zones.map((zone) => (
                                <option key={zone.id} value={zone.id}>
                                    {zone.name}
                                </option>
                            ))}
                        </select>
                    </div>

                    <button
                        type="submit"
                        disabled={submitting}
                        className="flex items-center gap-2 rounded-md bg-parkea-600 px-5 py-2 text-label font-medium text-white hover:bg-parkea-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        <Send className="h-4 w-4" aria-hidden="true" />
                        {submitting ? 'Enviando…' : 'Enviar PQRS'}
                    </button>
                </form>
            </section>

            <section aria-labelledby="my-pqrs-title" className="mt-8">
                <h2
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
                    <div role="alert" className="mt-4 rounded-lg border border-danger-soft bg-danger-soft p-5">
                        <p className="flex items-center gap-2 text-body text-danger">
                            <AlertCircle className="h-4 w-4" aria-hidden="true" />
                            {loadErrorText('No pudimos cargar tus PQRS.', failure)}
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
