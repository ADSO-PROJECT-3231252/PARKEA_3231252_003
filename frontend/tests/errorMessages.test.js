import { translateError } from '../src/utils/errorMessages';

const GENERIC = 'Ocurrió un error inesperado. Intenta de nuevo';

describe('translateError', () => {
    test('returns the Spanish text of a known code', () => {
        // Arrange
        const code = 'INVALID_CREDENTIALS';
        // Act
        const message = translateError(code);
        // Assert
        expect(message).toBe('Correo o contraseña incorrectos');
    });

    test.each([
        ['EMAIL_ALREADY_REGISTERED', 'Este correo ya está registrado'],
        ['USER_HAS_OPEN_RESERVATIONS', 'Este usuario tiene reservas pendientes o activas, o un saldo por pagar. Espera a que se resuelvan para cambiar su rol o desactivarlo'],
        ['VEHICLE_HAS_ACTIVE_RESERVATION', 'Este vehículo tiene una reserva activa. Cancélala antes de eliminarlo'],
        ['TOO_MANY_REQUESTS', 'Hiciste demasiados intentos. Espera unos minutos e intenta de nuevo'],
        ['NO_SPOTS_AVAILABLE', 'Este cupo ya no está disponible. Elige otra zona u horario'],
        ['EMAIL_NOT_VERIFIED', 'Confirma tu correo antes de iniciar sesión. Revisa tu bandeja de entrada'],
        ['VERIFICATION_TOKEN_INVALID', 'Este enlace de confirmación ya no es válido. Pide uno nuevo'],
        ['OUTSIDE_ZONE_HOURS', 'La reserva debe estar dentro del horario de la zona, con la entrada al menos 30 minutos antes del cierre'],
        ['ZONE_CLOSED_THAT_DAY', 'Esta zona no abre ese día'],
        ['TOO_MANY_PENDING_RESERVATIONS', 'Ya tienes 2 reservas pendientes de pago. Paga o cancela una antes de hacer otra'],
        ['VEHICLE_LIMIT_REACHED', 'Alcanzaste el máximo de 5 vehículos activos. Elimina uno antes de registrar otro'],
        // #429
        ['VEHICLE_FIELD_LOCKED', 'El tipo y la marca de un vehículo no se pueden cambiar. Si te equivocaste, elimina el vehículo y regístralo de nuevo'],
        // #482: each kind of session has its own login
        ['NOT_ADMIN_ACCOUNT', 'Esta cuenta es de usuario. Inicia sesión en el login de usuarios.'],
        ['USE_ADMIN_LOGIN', 'Esta cuenta es de administrador. Inicia sesión como administrador.'],
        ['WRONG_SESSION', 'Esta pantalla es de otro tipo de sesión. Inicia sesión en este login para verla'],
        // #487: the fields of a zone that only the super admin changes
        ['ZONE_FIELD_LOCKED', 'Solo el administrador de PARKEA puede cambiar el nombre, la dirección y la ubicación de la zona'],
        ['SPOT_RESERVED_LATER', 'Tu cupo tiene otra reserva más tarde, así que no se puede ampliar hasta esa hora. Elige una hora de salida más temprana'],
    ])('translates %s', (code, text) => {
        expect(translateError(code)).toBe(text);
    });

    test('returns the generic message for INTERNAL_ERROR', () => {
        expect(translateError('INTERNAL_ERROR')).toBe(GENERIC);
    });

    test('returns the generic message for an unknown code', () => {
        expect(translateError('SOMETHING_NEW')).toBe(GENERIC);
    });

    // #385: every answer of the API has a code, so an error without one never
    // got an answer from it (no connection or the 60-second timeout)
    test.each(['', undefined, null])('says the server did not answer when there is no code (%p)', (code) => {
        expect(translateError(code)).toBe('El servidor no respondió. Intenta de nuevo en unos segundos');
    });

    test('does not match by the English message', () => {
        expect(translateError('Invalid credentials')).toBe(GENERIC);
    });
});
