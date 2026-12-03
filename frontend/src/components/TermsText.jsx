import { CONTACT_EMAIL, TERMS_EFFECTIVE_DATE, TERMS_VERSION } from '../constants/terms';

// #376: the terms and the personal data policy, with every item that article
// 13 of Decreto 1377 de 2013 asks for (compiled in article 2.2.2.25.3.1 of
// Decreto 1074 de 2015). The page /terminos and the screen that asks an
// account to accept them (TermsGate) show the same text. headingLevel lets
// each one keep its own order of headings.

function Section({ title, level, children }) {
    const Heading = `h${level}`;
    return (
        <section className="space-y-2">
            <Heading className="text-subtitle text-neutral-900">{title}</Heading>
            {children}
        </section>
    );
}

export default function TermsText({ headingLevel = 2 }) {
    const level = headingLevel;
    const p = 'text-body text-neutral-700';
    const list = 'list-disc space-y-1 pl-5 text-body text-neutral-700';
    const contact = (
        <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-parkea-700 underline hover:text-parkea-600">
            {CONTACT_EMAIL}
        </a>
    );

    return (
        <div className="space-y-6">
            <p className="text-caption text-neutral-600">
                Versión {TERMS_VERSION}, vigente desde el {TERMS_EFFECTIVE_DATE}.
            </p>

            <Section title="Quién es el responsable de tus datos" level={level}>
                <p className={p}>
                    PARKEA, proyecto académico del programa Análisis y Desarrollo de Software (ficha 3231252) del SENA, Centro de
                    Diseño e Innovación Tecnológica Industrial, con domicilio en Dosquebradas, Risaralda.
                </p>
                <p className={p}>
                    Por ser un proyecto académico no tiene dirección ni teléfono propios: el único canal de atención es el correo{' '}
                    {contact}, donde las solicitudes las atiende el equipo de desarrollo del proyecto.
                </p>
            </Section>

            <Section title="Qué datos recogemos y para qué" level={level}>
                <ul className={list}>
                    <li>
                        <strong className="font-medium text-neutral-900">Tu cuenta:</strong> nombre completo, correo, teléfono, tipo
                        y número de documento y la contraseña, que se guarda transformada de una forma que no se puede revertir, así
                        que nadie puede leerla, ni siquiera los administradores. Sirven para crear tu cuenta, iniciar sesión e
                        identificarte en tus reservas.
                    </li>
                    <li>
                        <strong className="font-medium text-neutral-900">Tus vehículos:</strong> placa, tipo, marca, modelo y color,
                        para asignarte un cupo del tipo de tu vehículo.
                    </li>
                    <li>
                        <strong className="font-medium text-neutral-900">Tus reservas y pagos:</strong> la zona, el cupo, las horas,
                        el valor y el medio de pago. Los pagos son simulados: no se cobra dinero real y de una tarjeta solo se guardan
                        sus últimos 4 dígitos.
                    </li>
                    <li>
                        <strong className="font-medium text-neutral-900">Los correos de tu cuenta:</strong> usamos tu correo solo
                        para confirmarlo y para recuperar tu contraseña.
                    </li>
                </ul>
                <p className={p}>
                    No vendemos tus datos ni los usamos para publicidad. Para funcionar, PARKEA usa proveedores que los procesan solo
                    para prestar el servicio:
                </p>
                <ul className={list}>
                    <li>
                        <strong className="font-medium text-neutral-900">Microsoft Azure</strong> guarda la aplicación y la base de
                        datos en sus servidores de Chile.
                    </li>
                    <li>
                        <strong className="font-medium text-neutral-900">Resend</strong>, una empresa de Estados Unidos, envía los
                        correos de tu cuenta desde sus servidores de Brasil y guarda en Estados Unidos tu correo y el contenido de esos
                        mensajes.
                    </li>
                    <li>
                        <strong className="font-medium text-neutral-900">Namecheap</strong>, una empresa de Estados Unidos, recibe
                        los correos que escribes a {contact} y los reenvía al Gmail del proyecto.
                    </li>
                    <li>
                        <strong className="font-medium text-neutral-900">Google</strong> guarda en ese Gmail tus solicitudes y lo
                        que adjuntes, como la copia de tu documento, en sus centros de datos de varios países.
                    </li>
                </ul>
                <p className={p}>
                    Por eso tus datos se guardan y se procesan fuera de Colombia: en Chile, en Brasil, en Estados Unidos y en los
                    otros países donde Google tiene sus centros de datos. Al aceptar estos términos autorizas que se envíen a esos proveedores
                    para lo que explica esta página, y no para otra cosa. Los administradores de PARKEA pueden ver tus datos para
                    atender las zonas, las reservas y las cuentas.
                </p>
            </Section>

            <Section title="Tus derechos" level={level}>
                <p className={p}>Según el artículo 8 de la Ley 1581 de 2012, puedes:</p>
                <ul className={list}>
                    <li>Conocer, actualizar y corregir tus datos.</li>
                    <li>Pedir la prueba de la autorización que nos diste.</li>
                    <li>Saber, si lo pides, qué uso le hemos dado a tus datos.</li>
                    <li>Presentar quejas ante la Superintendencia de Industria y Comercio.</li>
                    <li>Revocar tu autorización y pedir que borremos tus datos.</li>
                    <li>Acceder a tus datos de forma gratuita.</li>
                </ul>
                <p className={p}>
                    Tu nombre y tu teléfono los puedes cambiar tú mismo en tu perfil. Para todo lo demás, escríbenos.
                </p>
            </Section>

            <Section title="Cómo hacer una consulta o un reclamo" level={level}>
                <p className={p}>
                    Escribe a {contact} desde el correo de tu cuenta, con tu nombre, tu número de documento y lo que necesitas. Si ya
                    no tienes acceso a ese correo, o si eres la madre, el padre o el representante legal de un menor, escribe desde
                    otro correo y adjunta una copia de tu documento (y, si eres su representante, de un documento que lo muestre, como
                    su registro civil), para comprobar quién eres antes de responder. Esa copia solo la usamos para eso, y la
                    borramos cuando respondemos tu solicitud.
                </p>
                <ul className={list}>
                    <li>
                        Una <strong className="font-medium text-neutral-900">consulta</strong> (saber qué datos tenemos o cómo los
                        usamos) se responde en máximo 10 días hábiles. Si no alcanzamos, te decimos por qué y la respondemos en
                        máximo 5 días hábiles más (artículo 14 de la Ley 1581).
                    </li>
                    <li>
                        Un <strong className="font-medium text-neutral-900">reclamo</strong> (corregir, actualizar o borrar tus datos,
                        o revocar la autorización) se responde en máximo 15 días hábiles. Si no alcanzamos, te decimos por qué y lo
                        respondemos en máximo 8 días hábiles más (artículo 15 de la Ley 1581).
                    </li>
                </ul>
            </Section>

            <Section title="Menores de edad" level={level}>
                <p className={p}>
                    Desde los 16 años se puede tener licencia de conducción, así que una persona con tarjeta de identidad puede usar
                    PARKEA. Para crear su cuenta debe declarar que su madre, padre o representante legal escuchó su opinión y
                    autorizó el tratamiento de sus datos, como piden el artículo 7 de la Ley 1581 y el artículo 12 del Decreto 1377 de
                    2013, que también exigen tratarlos respetando su interés superior y sus derechos fundamentales. Guardamos la fecha
                    de esa declaración, y su representante puede ejercer los mismos derechos escribiendo a {contact}.
                </p>
                <p className={p}>
                    Responder las preguntas sobre los datos de un menor es voluntario (artículo 12 de la Ley 1581): nadie está obligado
                    a darlos. Sin ellos no se puede crear la cuenta, porque PARKEA los necesita para identificar a quien reserva y para
                    escribirle. PARKEA no pide datos sensibles, como los de salud, origen o creencias.
                </p>
                <p className={p}>
                    Cuando cumplas 18 años, escríbenos a {contact} desde el correo de tu cuenta, con tu cédula, para actualizar tu
                    documento. Desde ese momento la autorización de tu representante deja de valer y debes aceptar estos términos
                    tú mismo: te los mostramos la próxima vez que uses PARKEA, y hasta que los aceptes no puedes hacer nada más.
                    Guardamos la fecha de la declaración de tu representante como prueba de la autorización que se dio mientras
                    eras menor.
                </p>
            </Section>

            <Section title="Cuánto tiempo guardamos tus datos" level={level}>
                <p className={p}>
                    Mientras tu cuenta exista y el proyecto académico esté en funcionamiento. Si pides que borremos tus datos, la
                    cuenta se desactiva y tus datos se borran, salvo el registro de tus reservas y pagos que las zonas necesitan
                    para su historial, del que quitamos tu nombre, tu correo, tu teléfono y tu documento.
                </p>
            </Section>

            <Section title="Cambios en estos términos" level={level}>
                <p className={p}>
                    Si cambiamos estos términos, publicamos una nueva versión en esta página y te la mostramos la próxima vez que
                    inicies sesión, para que la aceptes antes de seguir usando PARKEA.
                </p>
            </Section>
        </div>
    );
}
