const nodemailer = require('nodemailer');
const { buildEmail } = require('./emailLayout');

// On our machines these settings point to Mailtrap; on the published site
// they point to Resend (docs/deployment.md).
const transporter = nodemailer.createTransport({
    host: process.env.MAILTRAP_HOST,
    port: Number(process.env.MAILTRAP_PORT),
    auth: {
        user: process.env.MAILTRAP_USER,
        pass: process.env.MAILTRAP_PASS,
    },
});

// Resend only sends from the domain verified in its account, so the
// published site sets MAIL_FROM. Mailtrap accepts any address.
const remitente = {
    name: 'PARKEA',
    address: process.env.MAIL_FROM || 'no-reply@parkea.com',
};

// HU-07: password recovery email, with the shared PARKEA layout (#280).
async function enviarCorreoRecuperacion(destinatario, resetUrl, primerNombre) {
    const email = buildEmail({
        title: 'Recupera tu contraseña',
        preview: 'Usa el enlace para crear una nueva contraseña. Vence en 1 hora.',
        firstName: primerNombre,
        message: 'Recibimos una solicitud para restablecer la contraseña de tu cuenta de PARKEA. Haz clic en el botón para crear una nueva.',
        buttonLabel: 'Crear nueva contraseña',
        url: resetUrl,
        note: 'El enlace vence en **1 hora** y solo se puede usar **una vez**.',
        notYou: 'Ignora este correo: tu contraseña no cambiará.',
    });

    await transporter.sendMail({
        from: remitente,
        to: destinatario,
        subject: 'Recupera tu contraseña de PARKEA',
        ...email,
    });
}

// HU-30: email verification, with the same layout as the recovery email.
async function enviarCorreoVerificacion(destinatario, verifyUrl, primerNombre) {
    const email = buildEmail({
        title: 'Confirma tu correo',
        preview: 'Activa tu cuenta de PARKEA con este enlace. Vence en 24 horas.',
        firstName: primerNombre,
        message: 'Gracias por registrarte en PARKEA. Para activar tu cuenta, confirma que este correo es tuyo con el botón.',
        buttonLabel: 'Confirmar mi correo',
        url: verifyUrl,
        note: 'El enlace vence en **24 horas** y solo se puede usar **una vez**.',
        notYou: 'Ignora este correo: la cuenta no se activará.',
    });

    await transporter.sendMail({
        from: remitente,
        to: destinatario,
        subject: 'Confirma tu correo de PARKEA',
        ...email,
    });
}

// HU-33 AC-06: the request to register a parking lot was approved. The
// button opens the administrator login, where the zone is managed.
async function enviarCorreoSolicitudAprobada(destinatario, primerNombre, zoneName, loginUrl) {
    const email = buildEmail({
        title: 'Tu parqueadero fue aprobado',
        preview: `${zoneName} ya está en PARKEA.`,
        firstName: primerNombre,
        message: `Aprobamos tu solicitud: el parqueadero "${zoneName}" ya está en PARKEA y eres su administrador. Entra por el login de administradores para gestionarlo.`,
        buttonLabel: 'Ir al login de administradores',
        url: loginUrl,
        note: 'Con la misma cuenta sigues reservando como usuario en el **login de usuarios**.',
        notYou: 'Si no pediste registrar un parqueadero, cambia la contraseña de tu cuenta.',
    });

    await transporter.sendMail({
        from: remitente,
        to: destinatario,
        subject: 'Tu parqueadero fue aprobado en PARKEA',
        ...email,
    });
}

// HU-33 AC-07: the request was rejected, with the reason. The button opens
// "Mi solicitud", where a new request can be sent.
async function enviarCorreoSolicitudRechazada(destinatario, primerNombre, zoneName, reason, requestUrl) {
    const email = buildEmail({
        title: 'Tu solicitud no fue aprobada',
        preview: `Revisamos la solicitud de ${zoneName}.`,
        firstName: primerNombre,
        message: `Revisamos tu solicitud del parqueadero "${zoneName}" y no fue aprobada. Puedes corregirla y enviar una nueva.`,
        buttonLabel: 'Ver mi solicitud',
        url: requestUrl,
        note: `**Motivo:** ${reason}`,
        notYou: 'Si no pediste registrar un parqueadero, cambia la contraseña de tu cuenta.',
    });

    await transporter.sendMail({
        from: remitente,
        to: destinatario,
        subject: 'Tu solicitud de parqueadero en PARKEA',
        ...email,
    });
}

// HU-38 (#494) AC-02: a zone administrator or the super admin invited the
// account to administer a zone. `inviter` is the short name of the zone
// administrator ("Laura M."), or null when the super admin invited. The
// button opens "Mis invitaciones", where it is accepted or rejected.
async function enviarInvitacionZona(destinatario, primerNombre, zoneName, inviter, expiresOn, invitationsUrl) {
    const quien = inviter ?? 'El administrador de PARKEA';
    const email = buildEmail({
        title: 'Te invitaron a administrar un parqueadero',
        preview: `${quien} te invitó a administrar ${zoneName}.`,
        firstName: primerNombre,
        message: `${quien} te invitó a administrar el parqueadero "${zoneName}" en PARKEA. Tienes hasta el ${expiresOn} (hora de Colombia) para aceptarla o rechazarla.`,
        buttonLabel: 'Ver invitación',
        url: invitationsUrl,
        note: inviter
            ? 'Si la aceptas, el administrador de PARKEA la revisará antes de que puedas administrar la zona.'
            : 'Si la aceptas, administrarás la zona desde el **login de administradores**.',
        notYou: 'Si no conoces a quien te invitó, rechaza la invitación o ignora este correo.',
    });

    await transporter.sendMail({
        from: remitente,
        to: destinatario,
        subject: `Te invitaron a administrar ${zoneName} en PARKEA`,
        ...email,
    });
}

async function enviarRespuestaPqrs(to, firstName, subject, answer, url) {
    const email = buildEmail({
        title: 'Respuesta a tu PQRS',
        preview: 'El equipo de PARKEA respondió tu solicitud.',
        firstName,
        message: `Asunto: ${subject}\n\n${answer}`,
        buttonLabel: 'Ver mi PQRS',
        url,
        note: 'Puedes consultar esta respuesta en **Mis PQRS** en PARKEA.',
        notYou: 'Si no enviaste esta solicitud, contacta al equipo de PARKEA.',
    });
    await transporter.sendMail({ from: remitente, to, subject: 'Respuesta a tu PQRS en PARKEA', ...email });
}

module.exports = {
    enviarRespuestaPqrs,
    enviarCorreoRecuperacion,
    enviarCorreoVerificacion,
    enviarCorreoSolicitudAprobada,
    enviarCorreoSolicitudRechazada,
    enviarInvitacionZona,
};
