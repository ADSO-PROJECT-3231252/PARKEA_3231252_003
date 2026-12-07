// Compare complete words. Keep the original name for storage and display.
const words = [
    'puta', 'puto', 'hijueputa', 'hijodeputa', 'mierda', 'verga', 'maricon', 'cabron',
    'cabrona', 'pendejo', 'pendeja', 'gonorrea', 'malparido', 'malparida', 'hp',
];
const letters = { 4: 'a', 3: 'e', 1: 'i', 0: 'o' };

function comparisonForm(word) {
    return word.replace(/(\p{L})\1+/gu, '$1');
}

const blocked = new Set(Array.from(words, comparisonForm));

function hasOffensiveWord(text) {
    if (typeof text !== 'string') return false;
    const normalized = text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
        .replace(/[4310]/g, digit => letters[digit]);
    const tokens = normalized.match(/[\p{L}\p{N}]+/gu) || [];
    // A plural ("putas", "maricones") is the same word
    return tokens.some((word) => {
        const form = comparisonForm(word);
        return blocked.has(form) || blocked.has(form.replace(/e?s$/, ''));
    });
}

module.exports = { hasOffensiveWord };
