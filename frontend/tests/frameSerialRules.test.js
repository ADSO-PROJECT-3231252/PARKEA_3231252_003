import { FRAME_SERIAL_MAX_LENGTH, isValidFrameSerial, normalizeFrameSerial } from '../src/utils/validators';
import { translateError } from '../src/utils/errorMessages';

// #428: the rules of the optional serial of the frame of a bicycle. The
// backend has the same cases in tests/vehicleBicycles.test.js, because both
// sides must give the same answer.
describe('normalizeFrameSerial', () => {
    test.each([
        ['WTU123-X', 'WTU123-X', 'a serial already clean'],
        ['wtu123-x', 'WTU123-X', 'small letters'],
        [' WTU 123 X ', 'WTU123X', 'spaces'],
        ['WTU 123', 'WTU123', 'a no-break space'],
        ['WTU　123', 'WTU123', 'a full width space'],
        ['WTU-123', 'WTU-123', 'a hyphen, which stays'],
        ['ıTU123', 'ıTU123', 'a letter of another alphabet, which stays as it is'],
    ])('"%s" becomes "%s" (%s)', (typed, clean) => {
        expect(normalizeFrameSerial(typed)).toBe(clean);
    });

    test('a value that is not text is returned as it is', () => {
        expect(normalizeFrameSerial(undefined)).toBeUndefined();
    });
});

describe('isValidFrameSerial', () => {
    test('allows at most 30 characters, like the column', () => {
        expect(FRAME_SERIAL_MAX_LENGTH).toBe(30);
    });

    test.each([
        ['A', 'one letter'],
        ['1', 'one digit'],
        ['WTU-123-X', 'hyphens between'],
        ['A'.repeat(30), '30 characters'],
    ])('accepts %s (%s)', (serial) => {
        expect(isValidFrameSerial(serial)).toBe(true);
    });

    test.each([
        ['A'.repeat(31), '31 characters'],
        ['---', 'only hyphens'],
        ['WTU.123', 'a period'],
        ['WTU–123', 'an en dash'],
        ['ÑTU123', 'a letter with a mark'],
        ['ıTU123', 'a letter of another alphabet'],
        ['ＷTU123', 'a full width letter'],
        ['wtu123', 'small letters, before they are normalized'],
        ['', 'nothing'],
        [123, 'a number'],
    ])('rejects %s (%s)', (serial) => {
        expect(isValidFrameSerial(serial)).toBe(false);
    });
});

describe('The message of a repeated serial (#428)', () => {
    test('says that the serial is already registered', () => {
        expect(translateError('FRAME_SERIAL_ALREADY_REGISTERED')).toBe('Este número de serie ya está registrado');
    });
});
