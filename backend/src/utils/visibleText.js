// #544: the characters that show nothing: the default ignorable ones of
// Unicode (zero width spaces and joiners, variation selectors, Hangul
// fillers...), the control characters (line breaks and tabs too) and the
// blank of braille. It is the same class as visibleLengthOf of the form
// (frontend/src/utils/zoneRequestReview.js, #526), so both count the same.
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cc}\u2800]/gu;

// The characters of a text that show something, without the spaces around
// it. An emoji is one character, like everywhere else in the API.
function visibleLength(text) {
    return [...text.replace(INVISIBLE, '').trim()].length;
}

module.exports = { visibleLength };
