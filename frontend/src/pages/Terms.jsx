import TermsText from '../components/TermsText';

// #376: public page with the terms and the personal data policy, linked from
// the footer and from the sign-up
export default function Terms() {
    return (
        <div className="mx-auto w-[92%] max-w-3xl px-4 py-8 sm:px-6">
            <title>Términos y política de datos | PARKEA</title>
            <h1 className="mb-6 font-display text-title uppercase text-neutral-900">
                Términos y política de <span className="text-parkea-600">tratamiento de datos</span>
            </h1>
            <TermsText />
        </div>
    );
}
