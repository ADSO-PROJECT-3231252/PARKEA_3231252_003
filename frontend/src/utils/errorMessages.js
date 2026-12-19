// Central translation table: backend error `code` → Spanish message.
// Always match by `code`, never by comparing the English `message`
// (which can change wording without notice). See backend's
// src/constants/errorCodes.js for the source of truth.

// #299: the most active vehicles a user can have (MAX_ACTIVE_VEHICLES in the
// backend's vehiculo.controller.js). #389: written only here, so the message of
// the 409 and the notice of "Mis vehículos" say the same number.
export const MAX_ACTIVE_VEHICLES = 5;

const errorMessages = {
    // Auth
    EMAIL_ALREADY_REGISTERED: 'Este correo ya está registrado',
    DOCUMENT_ALREADY_REGISTERED: 'Este número de documento ya está registrado',
    ROLE_NOT_CONFIGURED: 'Error de configuración del sistema. Contacta al administrador',
    INVALID_CREDENTIALS: 'Correo o contraseña incorrectos',
    // #482: each kind of session has its own login (#481). The texts of
    // HU-32 AC-03, with their final period.
    NOT_ADMIN_ACCOUNT: 'Esta cuenta es de usuario. Inicia sesión en el login de usuarios.',
    USE_ADMIN_LOGIN: 'Esta cuenta es de administrador. Inicia sesión como administrador.',
    WRONG_SESSION: 'Esta pantalla es de otro tipo de sesión. Inicia sesión en este login para verla',
    NO_TOKEN: 'Debes iniciar sesión para continuar',
    INVALID_TOKEN: 'Tu sesión expiró. Inicia sesión de nuevo',
    FORBIDDEN_ROLE: 'No tienes permiso para realizar esta acción',
    RESET_TOKEN_INVALID: 'Este enlace de recuperación ya no es válido. Solicita uno nuevo',
    ACCOUNT_DEACTIVATED: 'Tu cuenta ha sido desactivada. Contacta al administrador',
    EMAIL_NOT_VERIFIED: 'Confirma tu correo antes de iniciar sesión. Revisa tu bandeja de entrada',
    VERIFICATION_TOKEN_INVALID: 'Este enlace de confirmación ya no es válido. Pide uno nuevo',
    // #376
    TERMS_NOT_ACCEPTED: 'Acepta los términos y la política de tratamiento de datos para continuar',
    TERMS_VERSION_OUTDATED: 'Los términos cambiaron. Recarga la página para leer la versión nueva y aceptarla',

    // Users / profile
    NAME_NOT_ALLOWED: 'El nombre tiene palabras no permitidas.',
    USER_NOT_FOUND: 'Usuario no encontrado',
    CURRENT_PASSWORD_INCORRECT: 'La contraseña actual es incorrecta',
    PASSWORD_UNCHANGED: 'La nueva contraseña debe ser diferente a la actual',
    CANNOT_MODIFY_SELF: 'No puedes realizar esta acción sobre tu propia cuenta',
    PRIMARY_ADMIN_PROTECTED: 'El administrador principal no puede modificarse',
    MIN_ONE_ADMIN_REQUIRED: 'El sistema debe conservar al menos un administrador activo',
    // #348: an account with something open cannot change its role or be deactivated
    USER_HAS_OPEN_RESERVATIONS: 'Este usuario tiene reservas pendientes o activas, o un saldo por pagar. Espera a que se resuelvan para cambiar su rol o desactivarlo',
    // #485 (HU-32): only when the list was old and the account became a zone
    // administrator meanwhile; the screen reads the list again
    ZONE_ADMIN_ONLY_TO_USER: 'Esta cuenta ahora es administrador de zona, así que solo puede pasar a Usuario. Ya actualizamos la lista con su rol actual.',
    INVALID_ROLE: 'Rol inválido',
    INVALID_RANGE: 'El rango de fechas no es válido',

    // Vehicles
    VEHICLE_NOT_FOUND: 'Vehículo no encontrado',
    PLATE_ALREADY_REGISTERED: 'Esta placa ya está registrada',
    // #428: the frame serial of a bicycle is already in another vehicle
    FRAME_SERIAL_ALREADY_REGISTERED: 'Este número de serie ya está registrado',
    VEHICLE_HAS_ACTIVE_RESERVATION: 'Este vehículo tiene una reserva activa. Cancélala antes de eliminarlo',
    INVALID_PLATE_FORMAT: 'El formato de la placa no corresponde al tipo de vehículo seleccionado',
    // #429: the type and the brand of a vehicle are not edited
    VEHICLE_FIELD_LOCKED: 'El tipo y la marca de un vehículo no se pueden cambiar. Si te equivocaste, elimina el vehículo y regístralo de nuevo',
    VEHICLE_LIMIT_REACHED: `Alcanzaste el máximo de ${MAX_ACTIVE_VEHICLES} vehículos activos. Elimina uno antes de registrar otro`,

    // Zones
    ZONE_NOT_FOUND: 'Zona no encontrada',
    ZONE_NAME_TAKEN: 'Ya existe una zona con este nombre',
    // HU-32 AC-07: only the super admin changes the name, the address and the
    // location of a zone. The form of a zone administrator never sends them,
    // so this only shows if a request sends them anyway.
    ZONE_FIELD_LOCKED: 'Solo el administrador de PARKEA puede cambiar el nombre, la dirección y la ubicación de la zona',
    ZONE_INACTIVE: 'Esta zona ya no acepta reservas',
    // HU-35: removing a photo that someone removed meanwhile
    PHOTO_NOT_FOUND: 'Esta zona ya no tiene foto',
    MISSING_REQUIRED_FIELDS: 'Completa todos los campos obligatorios',
    NEGATIVE_VALUE: 'Los valores no pueden ser negativos',
    INVALID_CAPACITY: 'La capacidad debe ser un número entero entre 1 y 500',
    INVALID_COORDINATES: 'Las coordenadas ingresadas no son válidas',
    COORDINATES_OUTSIDE_COLOMBIA: 'La ubicación de la zona debe estar dentro de Colombia',
    CAPACITY_BELOW_IN_USE: 'No puedes reducir la capacidad por debajo de los cupos en uso',
    INSUFFICIENT_AVAILABLE_SPOTS: 'No hay suficientes cupos disponibles para reducir la capacidad',
    // HU-31 AC-12: the zone does not take that type of vehicle (it may have
    // been turned off since the page opened); the screen names the type
    VEHICLE_TYPE_NOT_ACCEPTED: 'Esta zona no recibe este tipo de vehículo',

    // Parking requests (HU-33)
    ZONE_REQUEST_PENDING: 'Ya tienes una solicitud pendiente. Espera la respuesta antes de enviar otra',
    // #485: the answers of approving or rejecting one, in "Solicitudes". The
    // screen reads the list again by itself after the first two, so they do
    // not ask to update it (#526)
    ZONE_REQUEST_ALREADY_REVIEWED: 'Otro administrador ya respondió esta solicitud.',
    ZONE_REQUEST_NOT_FOUND: 'Esta solicitud ya no existe.',
    ZONE_REQUEST_ACCOUNT_DEACTIVATED: 'La cuenta que envió esta solicitud está desactivada. Actívala en "Gestión de usuarios" para aprobarla, o recházala.',
    ZONE_REQUEST_ACCOUNT_IS_ADMIN: 'La cuenta que envió esta solicitud ahora es administrador de PARKEA y no puede administrar una zona. Solo se puede rechazar.',

    // Invitations to administer a zone (HU-38, #494). The screens read their
    // list again after the answers that mean it changed, so these do not ask
    // to update it
    ZONE_INVITATION_SELF: 'No puedes invitarte a ti mismo.',
    ZONE_INVITATION_NOT_FOUND: 'Esta invitación ya no está disponible.',
    ZONE_INVITATION_EXPIRED: 'Esta invitación ya venció. Pídele a quien te invitó que te invite de nuevo.',
    ZONE_INVITATION_ALREADY_ANSWERED: 'Esta invitación ya fue respondida.',
    ZONE_INVITATION_ALREADY_REVIEWED: 'Otro administrador ya respondió esta solicitud.',
    ZONE_INVITATION_ACCOUNT_DEACTIVATED: 'La cuenta de esta persona está desactivada. Actívala en "Gestión de usuarios" para aprobarla, o recházala.',
    ZONE_INVITATION_ACCOUNT_IS_ADMIN: 'Esta persona ahora es administrador de PARKEA y no puede administrar una zona. Solo se puede rechazar.',
    ZONE_ADMIN_NOT_FOUND: 'Esta persona ya no administra esta zona.',

    // Reviews (HU-36, #491). The screens read the list again after each one,
    // so they do not ask to update it
    RESERVATION_NOT_FINISHED: 'Solo puedes calificar una reserva finalizada.',
    REVIEW_ALREADY_EXISTS: 'Esta reserva ya tiene una reseña.',
    REVIEW_OWN_ZONE: 'No puedes calificar una zona que administras.',
    REVIEW_ALREADY_ANSWERED: 'Esta reseña ya tiene una respuesta.',
    REVIEW_ALREADY_HIDDEN: 'Esta reseña ya estaba oculta.',
    REVIEW_NOT_FOUND: 'Esta reseña ya no está disponible.',

    // PQRS (#493)
    PQRS_NOT_FOUND: 'Esta PQRS ya no está disponible.',
    PQRS_ALREADY_ANSWERED: 'Otro administrador ya respondió esta PQRS.',

    // Reservations
    INVALID_DATE: 'La fecha u hora no es válida',
    START_TIME_IN_PAST: 'La hora de inicio debe ser en el futuro',
    END_BEFORE_START: 'La hora de fin debe ser posterior a la de inicio',
    INVALID_DURATION: 'La reserva debe durar entre 30 minutos y 24 horas',
    RESERVATION_TOO_FAR_AHEAD: 'Solo puedes reservar con un máximo de 48 horas de anticipación',
    // HU-29: the screens add the hours of that day when the API sends them
    OUTSIDE_ZONE_HOURS: 'La reserva debe estar dentro del horario de la zona, con la entrada al menos 30 minutos antes del cierre',
    ZONE_CLOSED_THAT_DAY: 'Esta zona no abre ese día',
    VEHICLE_RESERVATION_OVERLAP: 'Este vehículo ya tiene una reserva en ese horario',
    TOO_MANY_PENDING_RESERVATIONS: 'Ya tienes 2 reservas pendientes de pago. Paga o cancela una antes de hacer otra',
    NO_SPOTS_AVAILABLE: 'Este cupo ya no está disponible. Elige otra zona u horario',
    RESERVATION_NOT_FOUND: 'Reserva no encontrada',
    RESERVATION_ALREADY_STARTED: 'Esta reserva ya inició y no se puede cancelar',
    RESERVATION_NOT_CANCELLABLE: 'Esta reserva no se puede cancelar en su estado actual',
    RESERVATION_EXPIRED: 'Esta reserva expiró porque no se pagó a tiempo. Realiza una nueva reserva',
    PENDING_BALANCE: 'Tienes un saldo pendiente de una estadía anterior. Págalo antes de hacer una nueva reserva',
    NOT_AN_OPEN_STAY: 'Esta reserva tiene hora de salida, así que no se puede terminar antes',
    STAY_NOT_STARTED: 'Tu estadía todavía no ha comenzado',
    STAY_NOT_ACTIVE: 'Esta estadía ya no está activa',
    STAY_AMOUNT_CHANGED: 'Empezó otra hora mientras confirmabas. Revisa el nuevo valor y confirma de nuevo',
    ALREADY_OPEN_STAY: 'Esta reserva ya está en tiempo indefinido. Termínala cuando salgas',
    EXIT_TIME_PASSED: 'La hora de salida de esta reserva ya pasó, así que no se puede ampliar',
    EXTENSION_NOT_LATER: 'La nueva hora de salida debe ser posterior a la actual',
    EXTENSION_TOO_LONG: 'La estadía no puede durar más de 24 horas desde la entrada',
    RESERVATION_CHANGED: 'Esta reserva cambió mientras la ampliabas, por ejemplo desde otra pestaña. No se cobró nada en este intento. Revisa la reserva e intenta de nuevo',
    SPOT_RESERVED_LATER: 'Tu cupo tiene otra reserva más tarde, así que no se puede ampliar hasta esa hora. Elige una hora de salida más temprana',

    // Payments
    INVALID_PAYMENT_METHOD: 'Método de pago inválido',
    CARD_DIGITS_REQUIRED: 'Ingresa los últimos 4 dígitos de la tarjeta',
    RESERVATION_NOT_PENDING: 'Esta reserva no está pendiente de pago',
    PAYMENT_ALREADY_EXISTS: 'Esta reserva ya tiene un pago registrado',
    PAYMENT_DECLINED: 'Pago rechazado. Intenta con otro método de pago',
    NO_PENDING_BALANCE: 'Esta reserva no tiene saldo pendiente',

    // Generic
    VALIDATION_ERROR: 'Revisa los campos marcados',
    INVALID_JSON: 'No pudimos leer los datos enviados. Intenta de nuevo',
    PAYLOAD_TOO_LARGE: 'Los datos enviados son demasiado grandes',
    UNSUPPORTED_MEDIA_TYPE: 'No pudimos leer los datos enviados porque su formato no es compatible. Intenta de nuevo',
    TOO_MANY_REQUESTS: 'Hiciste demasiados intentos. Espera unos minutos e intenta de nuevo',
    ROUTE_NOT_FOUND: 'No encontramos lo que buscas',
    INTERNAL_ERROR: 'Ocurrió un error inesperado. Intenta de nuevo',
    // #385: not sent by the backend. See translateError.
    NO_RESPONSE: 'El servidor no respondió. Intenta de nuevo en unos segundos',
};

export function translateError(code) {
    // Every answer of the API has a code, so an error without one never came
    // from it: no connection, the 60-second timeout of api.js, or an error
    // page of the hosting while the API is down or waking up.
    if (!code) return errorMessages.NO_RESPONSE;
    return errorMessages[code] || errorMessages.INTERNAL_ERROR;
}

// #385: true when a failed request got no answer from the API (see
// translateError), for example a 503 page of the hosting while it wakes up
export function isNoResponse(error) {
    return !error?.response?.data?.code;
}

// #385: what a screen keeps when it could not load its data: 'noResponse'
// when the API did not answer, so the screen can say so, or else true
export function loadFailure(error) {
    return isNoResponse(error) ? 'noResponse' : true;
}

// #385: the text of a screen that could not load its data. `what` says what
// failed. The message of NO_RESPONSE follows it when the API did not answer,
// and `retry` (if any) for any other error.
export function loadErrorText(what, failure, retry = 'Intenta de nuevo.') {
    const next = failure === 'noResponse' ? `${errorMessages.NO_RESPONSE}.` : retry;
    return next ? `${what} ${next}` : what;
}
