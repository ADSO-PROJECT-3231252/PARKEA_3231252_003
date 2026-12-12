// HU-33: the NIT or RUT with its check digit (DIAN), the phone of a parking
// lot, and the two emails of an answered request
const { normalizeNit, checkDigit } = require('../src/utils/nitRules');
const { contactPhoneOf } = require('../src/utils/contactPhone');

const mockCreateTransport = jest.fn();
jest.mock('nodemailer', () => ({ createTransport: (...args) => mockCreateTransport(...args) }));

describe('The check digit of a NIT (DIAN)', () => {
    test.each([
        ['899999068', 1],
        ['860002964', 4],
        ['900123456', 8],
        ['800197268', 4],
        ['12345', 8],
    ])('the check digit of %s is %i', (number, digit) => {
        expect(checkDigit(number)).toBe(digit);
    });

    test.each([
        ['899999068-1', '899999068-1'],
        ['899.999.068-1', '899999068-1'],
        ['8999990681', '899999068-1'],
        [' 860 002 964 4 ', '860002964-4'],
        ['12345-8', '12345-8'],
        ['123456789012345-2', '123456789012345-2'],
    ])('%p is kept as %p', (value, kept) => {
        expect(normalizeNit(value)).toBe(kept);
    });

    test.each([
        // 4 digits with their right check digit: the number is too short
        '899999068-2', '899999068', '1234-1', '1234567890123456-1', '899999068--1', '89999906a-1', 'ABC', '', null, 899999068,
    ])('%p is not a valid NIT', (value) => {
        expect(normalizeNit(value)).toBeNull();
    });
});

describe('The phone of a parking lot', () => {
    test.each([
        [{}, { value: undefined }],
        [{ contactPhone: null }, { value: null }],
        [{ contactPhone: '  ' }, { value: null }],
        [{ contactPhone: ' 3001234567 ' }, { value: '3001234567' }],
    ])('%p gives %p', (body, result) => {
        expect(contactPhoneOf(body)).toEqual(result);
    });

    test.each(['6012345678', '300123456', '30012345678', 3001234567, ['3001234567']])('%p is refused with the field', (contactPhone) => {
        expect(contactPhoneOf({ contactPhone })).toEqual({
            error: { path: 'contactPhone', msg: 'contactPhone must be a Colombian mobile number: 10 digits starting with 3' },
        });
    });
});

describe('The emails of an answered request (HU-33 AC-06 and AC-07)', () => {
    let sendMail;
    let mailer;

    beforeEach(() => {
        sendMail = jest.fn().mockResolvedValue({});
        mockCreateTransport.mockReset().mockReturnValue({ sendMail });
        jest.isolateModules(() => {
            mailer = require('../src/utils/mailer');
        });
    });

    test('the approval links the administrator login, with the name of the zone escaped', async () => {
        // Act
        await mailer.enviarCorreoSolicitudAprobada('laura@correo.test', 'Laura', 'Parqueadero <b>Centro</b>', 'http://localhost:5173/admin/login');

        // Assert
        const [mail] = sendMail.mock.calls[0];
        expect(mail).toMatchObject({ to: 'laura@correo.test', subject: 'Tu parqueadero fue aprobado en PARKEA' });
        expect(mail.html).toContain('Parqueadero &lt;b&gt;Centro&lt;/b&gt;');
        expect(mail.html).not.toContain('<b>Centro</b>');
        expect(mail.html).toContain('href="http://localhost:5173/admin/login"');
        expect(mail.text).toContain('Hola, Laura:');
        expect(mail.text).toContain('Ir al login de administradores:\nhttp://localhost:5173/admin/login');
    });

    test('the rejection sends the reason, escaped, and links "Mi solicitud"', async () => {
        // Act
        await mailer.enviarCorreoSolicitudRechazada('laura@correo.test', 'Laura', 'Centro', 'Falta la foto <script>x</script> del lugar.', 'http://localhost:5173/parking-request');

        // Assert
        const [mail] = sendMail.mock.calls[0];
        expect(mail).toMatchObject({ to: 'laura@correo.test', subject: 'Tu solicitud de parqueadero en PARKEA' });
        expect(mail.html).toContain('<strong>Motivo:</strong> Falta la foto &lt;script&gt;x&lt;/script&gt; del lugar.');
        expect(mail.text).toContain('Motivo: Falta la foto <script>x</script> del lugar.');
        expect(mail.html).toContain('href="http://localhost:5173/parking-request"');
    });
});
