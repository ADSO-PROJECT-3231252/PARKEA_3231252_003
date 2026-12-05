// #428: the serial number of the frame of a bicycle. It is optional, because
// many people do not know where it is or it is worn off. The frontend will
// have the same rules, so a serial is accepted or rejected the same way on
// both sides.

// The column is VARCHAR(30) (vehicles.frame_serial)
const FRAME_SERIAL_MAX_LENGTH = 30;

// Letters, digits and hyphens, with at least one letter or digit
const FRAME_SERIAL_FORMAT = /^(?=.*[A-Z0-9])[A-Z0-9-]+$/;

// The serial as it is checked and saved, cleaned like the plate (#427): without
// spaces of any kind, and only the letters a to z become capitals, so a letter
// of another alphabet stays rejected (the Turkish "ı" would become "I"). The
// hyphens stay: they are part of many serials. A value that is not text is
// returned as it is, and the validation rejects it.
function normalizeFrameSerial(value) {
    if (typeof value !== 'string') return value;
    return value.replace(/\s/gu, '').replace(/[a-z]/g, (letter) => letter.toUpperCase());
}

// Whether a serial, once it is normalized, can be saved
function isValidFrameSerial(serial) {
    return typeof serial === 'string' && serial.length <= FRAME_SERIAL_MAX_LENGTH && FRAME_SERIAL_FORMAT.test(serial);
}

module.exports = { FRAME_SERIAL_MAX_LENGTH, normalizeFrameSerial, isValidFrameSerial };
