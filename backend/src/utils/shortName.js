// HU-34 and HU-36: the name of a client as other people see it ("Laura M."),
// never the full name. The zone administrator panel (#486) and the reviews of
// a zone (#490) use it, so a person is shown the same way on both.
//
// The first word, and the initial of a surname when there is one:
// - one word: only that word ("Laura");
// - two or three words: the initial of the second ("Laura Gómez" and
//   "Laura Gómez Ruiz" are "Laura G.");
// - four words or more: the initial of the third, because the first two are
//   usually the names ("Laura Marcela Gómez Ruiz" is "Laura G.").
// The particles of a surname ("de", "del", "la", "las", "los", "y") are not
// counted after the first word, so "Juan de la Cruz" is "Juan C.".

const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y']);

// The first letter of a word with its accent marks, when they are written
// apart ("A" + "´"), in capitals: "álvarez" gives "Á"
function initialOf(word) {
    const [letter] = word.match(/^\p{L}\p{M}*/u) ?? [...word];
    return letter.toLocaleUpperCase('es-CO');
}

// "Laura M.", or null when there is no name
function shortName(fullName) {
    if (typeof fullName !== 'string') return null;
    const [first, ...rest] = fullName.trim().split(/\s+/u);
    if (!first) return null;

    const surnames = rest.filter((word) => !PARTICLES.has(word.toLocaleLowerCase('es-CO')));
    if (surnames.length === 0) return first;
    // With four words or more the surname is the third word: the second one
    // of the words after the first
    const surname = surnames.length >= 3 ? surnames[1] : surnames[0];
    return `${first} ${initialOf(surname)}.`;
}

module.exports = { shortName };
