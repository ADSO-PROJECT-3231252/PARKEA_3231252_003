import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { sessionOf } from '../utils/sessionKind';
import { APP_RELEASE } from '../utils/appVersion';

// Thin separator between the footer items, only when they share a line.
function Separator() {
    return (
        <span className="hidden md:inline" aria-hidden="true">
            ·
        </span>
    );
}

export default function Footer() {
    const { user } = useAuth();
    // #482: every administrator session, of the super admin or of a zone
    // administrator
    const isAdminSession = sessionOf(user) === 'admin';
    const year = new Date().getFullYear();

    // #431: the bottom padding leaves room for the button of the
    // accessibility panel, so it never covers the end of the footer.
    // #508: below 360 px the sides are narrower, so a release such as v0.5.1
    // stays on the line of the copyright with the text at 150 % and spacing
    return (
        <div className="border-t border-neutral-200 bg-white pb-16">
            <div className="mx-auto flex w-[92%] max-w-[1800px] flex-col items-center gap-3 px-4 max-[360px]:px-2 py-4 text-center text-caption text-neutral-600 sm:px-6 lg:flex-row lg:justify-between lg:text-left">
                {/* On phones the items stack centered and the separators are hidden. */}
                <p className="flex flex-col items-center gap-1 md:flex-row md:flex-wrap md:justify-center md:gap-x-2">
                    {/* #508: the release of the site, on the line of the copyright also on
                        phones. The dot is only seen and "versión" only heard, so a screen
                        reader says "PARKEA © 2026 versión v0.5" and not "2026v0.5". */}
                    <span>
                        PARKEA © {year}
                        <span className="mx-2" aria-hidden="true">·</span>
                        <span className="sr-only"> versión </span>
                        {APP_RELEASE}
                    </span>
                    <Separator />
                    <span>Sistema de Reservas de Parqueo Urbano</span>
                    <Separator />
                    <span>Colombia</span>
                    <Separator />
                    {/* #376 */}
                    <Link to="/terminos" className="underline hover:text-parkea-700">
                        Términos y política de datos
                    </Link>
                </p>
                {isAdminSession && (
                    <p className="flex items-center gap-1.5 whitespace-nowrap">
                        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Acceso exclusivo para administradores
                    </p>
                )}
            </div>
        </div>
    );
}
