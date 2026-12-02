import { Link } from 'react-router-dom';

// #376: the checkboxes of the terms, at sign-up and on the screen that asks an
// account to accept them. Silence is not an authorization, so they start
// unchecked. An adult also declares being of age. A person with TI (a minor,
// from 16 years old) declares instead that the legal representative authorized
// the processing of the data (Ley 1581, article 7; Decreto 1377, article 12).
// Their messages are TERMS_CONSENT_MESSAGES (constants/terms.js).

function Checkbox({ name, checked, onChange, error, children }) {
    const errorId = `${name}-error`;
    return (
        <div>
            <label className="flex cursor-pointer items-start gap-2">
                <input
                    type="checkbox"
                    name={name}
                    checked={checked}
                    onChange={(event) => onChange(name, event.target.checked)}
                    aria-required="true"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId : undefined}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-parkea-600"
                />
                <span className="text-body text-neutral-900">{children}</span>
            </label>
            {error && (
                <p id={errorId} role="alert" className="mt-0.5 pl-7 text-caption text-danger">
                    {error}
                </p>
            )}
        </div>
    );
}

export default function TermsConsent({ minor, values, onChange, errors = {}, showLink = true }) {
    return (
        <div className="space-y-2">
            <Checkbox name="acceptTerms" checked={values.acceptTerms} onChange={onChange} error={errors.acceptTerms}>
                {minor
                    ? 'Leí y acepto los términos y la política de tratamiento de datos'
                    : 'Leí y acepto los términos y la política de tratamiento de datos, y declaro que soy mayor de edad'}
            </Checkbox>
            {minor && (
                <Checkbox name="guardianConsent" checked={values.guardianConsent} onChange={onChange} error={errors.guardianConsent}>
                    Tengo 16 años o más, y mi madre, padre o representante legal escuchó mi opinión y autorizó el tratamiento de mis datos
                </Checkbox>
            )}
            {/* Outside the labels, so opening it never checks a box. In another
                tab, so what was typed in the form stays. */}
            {showLink && (
                <p className="pl-7 text-caption text-neutral-600">
                    <Link
                        to="/terminos"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-parkea-700 underline hover:text-parkea-600"
                    >
                        Leer los términos y la política de tratamiento de datos
                        <span className="sr-only"> (se abre en otra pestaña)</span>
                    </Link>
                </p>
            )}
        </div>
    );
}
