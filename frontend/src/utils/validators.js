export const isValidEmail = (email) => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
};

// The same rules as the backend (backend/src/utils/plateRules.js, #427), so a
// plate is accepted or rejected the same way on both sides. Cars and trucks:
// three letters and three digits (GHT421). Motorcycles: three letters, two
// digits and a letter (GHT42D), or no final letter in the old plates that
// still circulate (GHT42). Trailers (one letter and five digits) and
// diplomatic plates (two letters and four digits) are not accepted.
const PLATE_FORMATS = Object.freeze({
    car: /^[A-Z]{3}\d{3}$/,
    truck: /^[A-Z]{3}\d{3}$/,
    motorcycle: /^[A-Z]{3}\d{2}[A-Z]?$/,
});

// What people type between the letters and the numbers: spaces (also the
// no-break and full-width ones of some keyboards), hyphens and other dashes,
// and periods or the middle dot of the printed plate ("GHT·42D").
const PLATE_SEPARATORS = /[\s\p{Pd}.·]/gu;

// The plate as it is shown, checked and sent (#427): "ght 42", "GHT-42" and
// "ght.42" are all GHT42. Only the letters a to z become capitals, like the
// backend: toUpperCase would also turn letters of other alphabets into valid
// ones (the Turkish "ı" becomes "I").
export const normalizePlate = (plate) => {
    if (typeof plate !== 'string') return plate;
    return plate.replace(PLATE_SEPARATORS, '').replace(/[a-z]/g, (letter) => letter.toUpperCase());
};

export const isValidPlate = (plate, vehicleType) => {
    if (typeof plate !== 'string' || !Object.hasOwn(PLATE_FORMATS, vehicleType)) return false;
    return PLATE_FORMATS[vehicleType].test(normalizePlate(plate));
};

// People type a phone with spaces, dashes or parentheses ("300 123 4567",
// "(300) 123-4567"), so those are removed before validating and sending; only
// the 10 digits reach the backend. The rule of the phone is in personRules.js.
export const normalizePhone = (phone) => {
    return (phone ?? '').replace(/[\s\-().]/g, '');
};

export const isNotEmpty = (value) => {
    return value !== undefined && value !== null && value.toString().trim() !== '';
};

// Shared message for empty required fields, so every form says it the same way.
export const REQUIRED_MESSAGE = 'Este campo es obligatorio.';

// The password rule of the backend and its message, shared by sign-up, profile
// and password reset (#313). The backend checks it in auth.validator.js,
// usuario.validator.js and passwordReset.validator.js.
export const PASSWORD_MESSAGE = 'Entre 8 y 20 caracteres, con una mayúscula, un número y un carácter especial.';

// The length is counted like isLength of express-validator: an emoji (two
// UTF-16 units) is one character, and a variation selector (U+FE0E, U+FE0F)
// after another character does not count. So the same password is accepted or
// rejected on both sides.
const passwordLength = (text) => text.length
    - (text.match(/[^\uFE0E\uFE0F][\uFE0E\uFE0F]/g) || []).length
    - (text.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g) || []).length;

export const isValidPassword = (password) => typeof password === 'string'
    && passwordLength(password) >= 8 && passwordLength(password) <= 20
    && /[A-Z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password);
