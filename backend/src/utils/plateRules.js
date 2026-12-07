// The rules of the plate of a vehicle (HU-10 AC-03, #427). The frontend has
// the same rules in frontend/src/utils/validators.js, so a plate is accepted or
// rejected the same way on both sides.

// Cars and trucks: three letters and three digits (GHT421). Motorcycles: three
// letters, two digits and a letter (GHT42D), or no final letter in the old
// plates that still circulate (GHT42, #427). Motocarros (tricycle, #428):
// three digits and three letters (123ABC). A bicycle has no plate, so it has
// no format here. Trailers (one letter and five digits) and diplomatic plates
// (two letters and four digits) are not accepted.
const PLATE_FORMATS = Object.freeze({
    car: /^[A-Z]{3}[0-9]{3}$/,
    truck: /^[A-Z]{3}[0-9]{3}$/,
    motorcycle: /^[A-Z]{3}[0-9]{2}[A-Z]?$/,
    tricycle: /^[0-9]{3}[A-Z]{3}$/,
});

// What people type between the letters and the numbers: spaces (also the
// no-break and full-width ones of some keyboards), hyphens and other dashes,
// and periods or the middle dot of the printed plate ("GHT·42D").
const PLATE_SEPARATORS = /[\s\p{Pd}.·]/gu;

// The plate as it is checked and saved (#427): "ght 42", "GHT-42" and
// "ght.42" are all GHT42. Only the letters a to z become capitals:
// toUpperCase would also turn letters of other alphabets into valid ones (the
// Turkish "ı" becomes "I"), and those must stay rejected. A value that is not
// text is returned as it is, and the validation rejects it.
function normalizePlate(value) {
    if (typeof value !== 'string') return value;
    return value.replace(PLATE_SEPARATORS, '').replace(/[a-z]/g, (letter) => letter.toUpperCase());
}

// Whether the plate has the format of that vehicle type, once it is normalized
function plateMatchesType(plate, vehicleType) {
    if (typeof plate !== 'string' || !Object.hasOwn(PLATE_FORMATS, vehicleType)) return false;
    return PLATE_FORMATS[vehicleType].test(normalizePlate(plate));
}

module.exports = { PLATE_FORMATS, normalizePlate, plateMatchesType };
