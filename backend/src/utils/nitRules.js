// HU-33 AC-02: the NIT or RUT of a parking lot, with its check digit (DIAN).
// It can be written with dots, spaces and a hyphen before the check digit
// ("900.123.456-8", "900123456 8"); without the hyphen, the last digit is the
// check digit. It is kept as "900123456-8".

// The weights of the DIAN, from the last digit of the number to the first
const WEIGHTS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
const NIT_PATTERN = /^(\d{5,15})-?(\d)$/;

// The check digit of a number of the NIT, without its check digit
function checkDigit(number) {
    const digits = [...number].reverse();
    const sum = digits.reduce((total, digit, i) => total + Number(digit) * WEIGHTS[i], 0);
    const rest = sum % 11;
    return rest > 1 ? 11 - rest : rest;
}

// The NIT as it is kept ("900123456-8"), or null when its format or its check
// digit is wrong
function normalizeNit(value) {
    if (typeof value !== 'string') return null;
    const match = NIT_PATTERN.exec(value.replace(/[.\s]/g, ''));
    if (!match) return null;
    const [, number, digit] = match;
    return checkDigit(number) === Number(digit) ? `${number}-${digit}` : null;
}

module.exports = { normalizeNit, checkDigit };
