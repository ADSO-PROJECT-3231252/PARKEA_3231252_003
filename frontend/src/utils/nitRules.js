// HU-33 AC-02: the NIT or RUT of a parking lot, with its check digit (DIAN).
// It mirrors backend/src/utils/nitRules.js, so a wrong check digit is caught
// before the request is sent. It can be written with dots, spaces and a
// hyphen before the check digit ("900.123.456-8", "900123456 8"); without
// the hyphen, the last digit is the check digit.

// The weights of the DIAN, from the last digit of the number to the first
const WEIGHTS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
const NIT_PATTERN = /^(\d{5,15})-?(\d)$/;

// The check digit of a number of the NIT, without its check digit
export function checkDigit(number) {
    const digits = [...number].reverse();
    const sum = digits.reduce((total, digit, i) => total + Number(digit) * WEIGHTS[i], 0);
    const rest = sum % 11;
    return rest > 1 ? 11 - rest : rest;
}

// The NIT as the API keeps it ("900123456-8"), or null when its format or
// its check digit is wrong
export function normalizeNit(value) {
    if (typeof value !== 'string') return null;
    const match = NIT_PATTERN.exec(value.replace(/[.\s]/g, ''));
    if (!match) return null;
    const [, number, digit] = match;
    return checkDigit(number) === Number(digit) ? `${number}-${digit}` : null;
}
