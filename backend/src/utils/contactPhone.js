const { isValidPhone } = require('./personRules');

// HU-33 AC-02 and AC-09: the phone of a parking lot is optional, with the
// rules of the phone of an account (10 digits starting with 3). What comes in
// the body:
// - not sent: { value: undefined }, so an edit keeps the saved one
// - null or empty: { value: null }, no phone
// - a valid phone: { value: '3001234567' }
// - anything else: { error }, in the shape of express-validator
function contactPhoneOf(body) {
    if (!Object.hasOwn(body ?? {}, 'contactPhone')) return { value: undefined };
    const phone = body.contactPhone;
    if (phone === null || (typeof phone === 'string' && phone.trim() === '')) return { value: null };
    if (!isValidPhone(phone)) {
        return { error: { path: 'contactPhone', msg: 'contactPhone must be a Colombian mobile number: 10 digits starting with 3' } };
    }
    return { value: phone.trim() };
}

module.exports = { contactPhoneOf };
