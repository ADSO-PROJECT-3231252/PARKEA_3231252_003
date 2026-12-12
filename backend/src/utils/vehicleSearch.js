// HU-34 AC-04: the search of "Reservas de hoy" by plate, or by the serial of
// the frame of a bicycle, as a person says it when they arrive: "GHT 421",
// "ght-421" and "GHT421" are the same. The plates are saved without
// separators (#427) and the serials with their hyphens (#428), so the term is
// cleaned like a plate and compared with the serial without its hyphens.
const { normalizePlate } = require('./plateRules');

// The longest serial is 30 characters (vehicles.frame_serial)
const SEARCH_MAX_LENGTH = 30;

// What the query `search` asks for:
// - { term: null }: no search (missing, empty or only separators)
// - { term: 'GHT421' }: the reservations whose plate or serial contains it
// - { term: null, nothing: true }: a character no plate or serial has (like
//   "ñ" or "%"), so no reservation matches
// - { error }: not one text, or longer than 30 characters, in the shape of
//   express-validator
function searchTermOf(value) {
    if (value === undefined) return { term: null };
    if (typeof value !== 'string' || [...value.trim()].length > SEARCH_MAX_LENGTH) {
        return { error: { path: 'search', msg: `search must be a text of at most ${SEARCH_MAX_LENGTH} characters` } };
    }
    const term = normalizePlate(value);
    if (term === '') return { term: null };
    if (!/^[A-Z0-9]+$/.test(term)) return { term: null, nothing: true };
    return { term };
}

module.exports = { SEARCH_MAX_LENGTH, searchTermOf };
