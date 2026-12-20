import { CONTACT_EMAIL, TERMS_EFFECTIVE_DATE, TERMS_VERSION } from '../constants/terms';

// #376: the terms and the personal data policy, with every item that article
// 13 of Decreto 1377 de 2013 asks for (compiled in article 2.2.2.25.3.1 of
// Decreto 1074 de 2015). The page /terminos and the screen that asks an
// account to accept them (TermsGate) show the same text. headingLevel lets
// each one keep its own order of headings.
// #488: version 2.0 adds the data of Sprint 5 and who sees each one. Every
// sentence says what the code does: change them together.

function Section({ title, level, children }) {
    const Heading = `h${level}`;
    return (
        <section className="space-y-2">
            <Heading className="text-subtitle text-neutral-900">{title}</Heading>
            {children}
        </section>
    );
}

function Item({ name, children }) {
    return (
        <li>
            <strong className="font-medium text-neutral-900">{name}</strong> {children}
        </li>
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
                    Por ser un proyecto académico no tiene dirección ni teléfono propios. Puedes escribirnos al correo {contact},
                    donde el equipo de desarrollo del proyecto atiende las solicitudes, o enviarnos una PQRS desde tu cuenta si ya
                    aceptaste estos términos.
                </p>
            </Section>

            <Section title="Qué datos recogemos y para qué" level={level}>
                <ul className={list}>
                    <Item name="Tu cuenta:">
                        nombre completo, correo, teléfono, tipo y número de documento y la contraseña, que se guarda transformada de
                        una forma que no se puede revertir, así que nadie puede leerla, ni siquiera los administradores. Sirven para
                        crear tu cuenta, iniciar sesión e identificarte en tus reservas.
                    </Item>
                    <Item name="Tus vehículos:">
                        placa (las bicicletas no tienen), tipo, marca, modelo, color, una descripción para distinguirlo, que las
                        bicicletas siempre llevan, y el serial del marco de una bicicleta, si lo escribes. Sirven para asignarte un
                        cupo del tipo de tu vehículo, y la placa o el serial también para que el parqueadero te reciba.
                    </Item>
                    <Item name="Tus reservas y pagos:">
                        la zona, el cupo, las horas, el valor y el medio de pago. Los pagos son simulados: no se cobra dinero real y de
                        una tarjeta solo se guardan sus últimos 4 dígitos.
                    </Item>
                    <Item name="Tus reseñas:">
                        la calificación y el comentario que publicas de una reserva terminada, y la respuesta del parqueadero. Sirven
                        para que otras personas conozcan el parqueadero.
                    </Item>
                    <Item name="Tus PQRS:">
                        el tipo, el asunto, el mensaje, el parqueadero si eliges uno, y nuestra respuesta. Sirven para atenderlas y
                        responderte.
                    </Item>
                    <Item name="Tu solicitud de parqueadero:">
                        el nombre, la dirección y la ubicación del parqueadero, la descripción, los tipos de vehículo con sus cupos y
                        tarifas, el horario y, si los pones, su teléfono, el NIT o RUT y una foto. Sirven para revisar tu solicitud
                        y, si la aprobamos, para crear la zona de tu parqueadero.
                    </Item>
                    <Item name="Tus invitaciones a administrar un parqueadero:">
                        el parqueadero, quién te invitó, las fechas, tu respuesta y, si te invitó su administrador, si el super
                        administrador la aprobó o la rechazó. Un administrador de parqueadero o el super administrador te invita
                        escribiendo tu correo; solo guardamos la invitación si el correo es de una cuenta de PARKEA, y a quien invita
                        nunca le decimos si lo es. Sirven para que decidas si administras ese parqueadero.
                    </Item>
                    <Item name="Los correos de PARKEA:">
                        usamos tu correo para confirmarlo, para recuperar tu contraseña, para avisarte si tu solicitud de parqueadero
                        fue aprobada o rechazada (con el motivo), para avisarte si te invitan a administrar un parqueadero y para
                        enviarte la respuesta a tus PQRS.
                    </Item>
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
                    para lo que explica esta página, y no para otra cosa.
                </p>
            </Section>

            <Section title="Quién ve tus datos" level={level}>
                <ul className={list}>
                    <Item name="El super administrador de PARKEA">
                        ve los datos de todas las cuentas, los últimos pagos en su panel (con la reserva, el parqueadero y el nombre de
                        quien reservó), las solicitudes de parqueadero con su NIT o RUT y su foto, las invitaciones a administrar los
                        parqueaderos, las PQRS y el registro de los cambios que hacen los administradores y de las respuestas a las
                        invitaciones. Los usa para atender las cuentas, las reservas, los parqueaderos y las solicitudes, y también
                        puede ocultar una reseña.
                    </Item>
                    <Item name="El administrador de un parqueadero">
                        ve, de cada reserva pagada para el día de hoy en su parqueadero, tu nombre corto (tu primer nombre y la inicial
                        de tu apellido, como «Laura M.»), tu teléfono y la placa de tu vehículo o el serial del marco de tu bicicleta,
                        para recibirte y llamarte por esa reserva. No ve tu nombre completo, tu correo ni tu documento. Si aceptas una
                        invitación a administrar su parqueadero, ve tu nombre corto y el día en que la aceptaste, pero no tu correo.
                    </Item>
                    <Item name="Cualquier persona,">
                        aunque no tenga cuenta, ve el nombre, la dirección, la ubicación, el horario, las tarifas, el teléfono y la
                        foto de cada parqueadero, y sus reseñas visibles con el nombre corto de quien las escribió.
                    </Item>
                    <Item name="El equipo de desarrollo">
                        del proyecto puede ver la base de datos para mantenerla y para atender lo que nos escribes a {contact}.
                    </Item>
                </ul>
            </Section>

            <Section title="Si administras un parqueadero" level={level}>
                <p className={p}>
                    Los datos de tus clientes son solo para recibirlos y para contactarlos por la reserva de ese día. Al aceptar estos
                    términos te comprometes a no copiarlos, no compartirlos y no usarlos para publicidad ni para nada más.
                </p>
                <p className={p}>
                    El teléfono y la foto del parqueadero son públicos. En una solicitud, el teléfono empieza con el de tu cuenta (o
                    con el de la solicitud rechazada que reenvías) y puedes cambiarlo o dejarlo vacío; la foto no debe mostrar
                    personas ni placas. Después los cambias o los
                    quitas en «Mi parqueadero». El super administrador también puede cambiar o quitar el teléfono, y quitar la
                    foto. Tus respuestas a las reseñas también son públicas.
                </p>
                <p className={p}>
                    Si invitas a alguien a administrar tu parqueadero, esa persona ve tu nombre corto en la invitación y en el correo
                    que le llega. Los demás administradores de tu parqueadero ven tu nombre corto y desde qué día lo administras,
                    pero no tu correo.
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
                    Tu nombre y tu teléfono los puedes cambiar tú mismo en tu perfil. Para todo lo demás, escríbenos o envíanos una
                    PQRS, como explicamos abajo.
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
                <p className={p}>
                    Si ya aceptaste estos términos, también puedes hacer tu consulta o tu reclamo con una PQRS desde tu cuenta: la
                    atendemos igual y con los mismos plazos. Si no quieres aceptarlos y quieres revocar tu autorización o que
                    borremos tus datos, escríbenos a {contact}.
                </p>
            </Section>

            <Section title="Menores de edad" level={level}>
                <p className={p}>
                    Desde los 16 años se puede tener licencia de conducción, así que una persona con tarjeta de identidad puede usar
                    PARKEA. Para crear su cuenta debe declarar que su madre, padre o representante legal escuchó su opinión y
                    autorizó el tratamiento de sus datos, como piden el artículo 7 de la Ley 1581 y el artículo 12 del Decreto 1377 de
                    2013, que también exigen tratarlos respetando su interés superior y sus derechos fundamentales. Guardamos la fecha
                    de esa declaración con cada versión de estos términos que acepta, y su representante puede ejercer los mismos
                    derechos escribiendo a {contact}.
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
                    Mientras tu cuenta exista y el proyecto académico esté en funcionamiento, con estas diferencias:
                </p>
                <ul className={list}>
                    <li>
                        Cada versión de estos términos que aceptas, con su fecha y, si tienes tarjeta de identidad, la de la
                        declaración de tu representante, la guardamos mientras tu cuenta exista, como prueba de tu autorización
                        (artículo 17 de la Ley 1581).
                    </li>
                    <li>
                        La foto de una solicitud de parqueadero se borra si la rechazamos, y si la aprobamos pasa a ser la foto del
                        parqueadero.
                    </li>
                    <li>
                        El teléfono y la foto de un parqueadero quedan mientras el parqueadero exista o hasta que su administrador los
                        cambie o los quite. Si dejas de administrarlo, se quedan con el parqueadero, y puedes escribirnos para que los
                        cambiemos.
                    </li>
                    <li>
                        Una reseña queda mientras el parqueadero exista. En PARKEA no se edita ni se borra, pero puedes escribirnos
                        para que borremos la tuya. Una reseña que ocultamos deja de verse, pero se guarda.
                    </li>
                    <li>
                        Una invitación a administrar un parqueadero queda mientras tu cuenta exista, también después de responderla o
                        de que venza, como registro de quién administra cada parqueadero.
                    </li>
                </ul>
                <p className={p}>
                    Si pides que borremos tus datos, la cuenta se desactiva y tus datos se borran, también tus solicitudes de
                    parqueadero, tus reseñas, tus PQRS y tus invitaciones, salvo el registro de tus reservas y pagos que las zonas
                    necesitan para su historial, del que quitamos tu nombre, tu correo, tu teléfono y tu documento, y la prueba de las
                    versiones de estos términos que aceptaste (artículo 17 de la Ley 1581).
                </p>
            </Section>

            <Section title="Cambios en estos términos" level={level}>
                <p className={p}>
                    Si cambiamos estos términos, publicamos una nueva versión en esta página y te la mostramos la próxima vez que
                    uses PARKEA, para que la aceptes antes de seguir.
                </p>
                <p className={p}>La versión 2.0 agrega:</p>
                <ul className={list}>
                    <li>Los administradores de parqueadero, separados del super administrador, y los datos de sus clientes que ven.</li>
                    <li>Las solicitudes de parqueadero, con su NIT o RUT y su foto, y los correos que avisan cómo terminó cada una.</li>
                    <li>El teléfono y la foto públicos de los parqueaderos.</li>
                    <li>Las reseñas, públicas con tu nombre corto.</li>
                    <li>Las PQRS, también para tus consultas y reclamos sobre tus datos, y el correo con su respuesta.</li>
                    <li>La descripción de los vehículos y el serial del marco de las bicicletas.</li>
                    <li>Que guardamos cada versión de estos términos que aceptas.</li>
                    <li>Las invitaciones a administrar un parqueadero y el correo que las avisa.</li>
                </ul>
            </Section>
        </div>
    );
}
