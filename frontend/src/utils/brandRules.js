// #429: the brand of a vehicle is chosen from the list of its type, which the
// API gives (GET /vehicles/brands?type=). These functions compare a brand as
// people write it with the names of a list. brandKey, findBrand, brandByName,
// editDistance and suggestBrands are the same as backend/src/utils/brandRules.js,
// so the form and the API accept the same brands and suggest the same names.
// matchBrands is only for the combobox: the brands it shows while typing.

// The form of a text to compare it with a brand: without accents, in small
// letters and with only its letters and digits. "MERCEDES BENZ",
// "mercedes-benz" and "Mercedes Benz" are the same brand, and "citroen" is
// "Citroën". A value that is not text gives an empty form. NFKD splits "ë"
// into "e" and its accent, and the accent, which is not a letter or a digit,
// goes with the spaces and the hyphens.
export function brandKey(text) {
    if (typeof text !== 'string') return '';
    return text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

// The brand of the list with exactly this name, or undefined. This is the
// rule of a new vehicle: the name as the list writes it.
export function findBrand(brands, name) {
    return brands.find((brand) => brand.name === name);
}

// The brand of the list whose name is this text, ignoring case, accents,
// spaces, hyphens and periods, or undefined. The aliases do not count: they
// help to find a brand, but "VW" written by a person is not the name
// "Volkswagen".
export function brandByName(brands, text) {
    const key = brandKey(text);
    return brands.find((brand) => brandKey(brand.name) === key);
}

// The number of edits (a letter added, removed, changed, or two letters
// swapped) that turn one text into the other: "suzuqui" is 2 from "suzuki"
export function editDistance(a, b) {
    const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) rows[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
            }
        }
    }
    return rows[a.length][b.length];
}

// How many edits a typed text may have to still suggest a brand: none for
// one or two letters, where almost every brand is that close
function allowedEdits(length) {
    if (length <= 2) return 0;
    if (length <= 4) return 1;
    if (length <= 8) return 2;
    return 3;
}

// The keys of the words of a name or an alias: "Land Rover" gives "land" and
// "rover", and "Mercedes-Benz" gives "mercedes" and "benz"
const wordKeys = (text) => text.split(/[\s.-]+/u).map(brandKey).filter(Boolean);

// The names of the list closest to a brand that is not in it, at most
// `limit`, for "¿Quisiste decir…?". First the brand written with other
// capitals, accents or spaces ("mercedes benz"), then an alias ("VW"); if not,
// the brands one of whose words starts with the text ("rover" gives "Land
// Rover"), or whose whole name starts the text, as when the model is written
// too ("Chevrolet Spark" gives "Chevrolet"), with the ones whose name does it
// before the ones whose alias does ("moto" gives Moto Guzzi before BMW, whose
// alias is "BMW Motorrad"), and then the ones a few letters away ("suzuqui"
// gives "Suzuki"). An empty list when nothing is close.
export function suggestBrands(brands, text, limit = 3) {
    const key = brandKey(text);
    if (!key) return [];

    const sameName = brandByName(brands, text);
    if (sameName) return [sameName.name];

    const byAlias = brands.filter((brand) => (brand.aliases ?? []).some((alias) => brandKey(alias) === key));
    if (byAlias.length > 0) return byAlias.slice(0, limit).map((brand) => brand.name);

    const allowed = allowedEdits(key.length);
    const found = [];
    for (const brand of brands) {
        const texts = [brand.name, ...(brand.aliases ?? [])];
        // A word of the name or alias starts with what was typed, or the name
        // or alias (of three letters or more: "MG" would start too many)
        // starts what was typed
        const starts = (written) => (key.length >= 3 && wordKeys(written).some((word) => word.startsWith(key)))
            || (brandKey(written).length >= 3 && key.startsWith(brandKey(written)));
        // 2 when the name does it, 1 when only an alias does, 0 when neither
        const rank = starts(brand.name) ? 2 : (brand.aliases ?? []).some(starts) ? 1 : 0;
        const distance = Math.min(...texts.map((written) => editDistance(key, brandKey(written))));
        if (rank > 0 || distance <= allowed) {
            found.push({ name: brand.name, rank, distance });
        }
    }
    found.sort((a, b) => b.rank - a.rank || a.distance - b.distance || a.name.localeCompare(b.name, 'es'));
    return found.slice(0, limit).map((brand) => brand.name);
}

// Whether a name or an alias fits what is typed: the whole text starts it
// ("merc" starts "Mercedes-Benz"), or each typed word starts one of its words
// ("benz" and "land ro" fit "Mercedes-Benz" and "Land Rover"). Capitals,
// accents, hyphens and periods do not count.
function fits(written, typedKey, typedWords) {
    if (brandKey(written).startsWith(typedKey)) return true;
    const words = wordKeys(written);
    return typedWords.every((typed) => words.some((word) => word.startsWith(typed)));
}

// The brands the combobox shows for what is typed, as { name, alias }: alias
// is the alias that fits when the name does not ("VW" shows Volkswagen), or
// null. The brands whose name fits come first, then the ones found by an
// alias, each group in the order of the list (alphabetical). Nothing typed
// shows the whole list.
export function matchBrands(brands, text) {
    const typedKey = brandKey(text);
    if (!typedKey) return brands.map((brand) => ({ name: brand.name, alias: null }));

    const typedWords = (typeof text === 'string' ? wordKeys(text) : []);
    const byName = [];
    const byAlias = [];
    for (const brand of brands) {
        if (fits(brand.name, typedKey, typedWords)) {
            byName.push({ name: brand.name, alias: null });
            continue;
        }
        const alias = (brand.aliases ?? []).find((written) => fits(written, typedKey, typedWords));
        if (alias) byAlias.push({ name: brand.name, alias });
    }
    return [...byName, ...byAlias];
}
