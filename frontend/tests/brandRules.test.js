import { brandKey, findBrand, brandByName, editDistance, suggestBrands, matchBrands } from '../src/utils/brandRules';

// #429: how a brand written by a person is compared with the names of a list.
// The cases of brandKey, findBrand, brandByName, editDistance and
// suggestBrands are the ones of backend/tests/brandRules.test.js, so the form
// and the API are shown to accept and suggest the same. A small list of its
// own, so these tests do not change when the lists of the API do.
const brand = (name, ...aliases) => ({ name, aliases });
const BRANDS = [
    brand('Chevrolet', 'Chevy'),
    brand('Citroën'),
    brand('Land Rover', 'Range Rover'),
    brand('Mazda'),
    brand('Mercedes-Benz', 'Mercedes', 'Benz'),
    brand('MG'),
    brand('Suzuki'),
    brand('Volkswagen', 'VW'),
];

describe('brandKey', () => {
    test.each([
        ['Mercedes-Benz', 'mercedesbenz'],
        ['MERCEDES BENZ', 'mercedesbenz'],
        ['  mercedes   benz ', 'mercedesbenz'],
        ['Citroën', 'citroen'],
        ['CITROEN', 'citroen'],
        ['Škoda', 'skoda'],
        ['Ｍａｚｄａ', 'mazda'],
        ['Ensamblada (sin marca)', 'ensambladasinmarca'],
        ['A.K.T.', 'akt'],
    ])('%p is compared as %p', (text, key) => {
        // Act + Assert
        expect(brandKey(text)).toBe(key);
    });

    test.each([[undefined], [null], [5], [['Mazda']]])('a value that is not text (%p) gives an empty key', (value) => {
        // Act + Assert
        expect(brandKey(value)).toBe('');
    });
});

describe('findBrand', () => {
    test('finds only the name exactly as the list writes it', () => {
        // Act + Assert
        expect(findBrand(BRANDS, 'Mercedes-Benz')).toEqual(brand('Mercedes-Benz', 'Mercedes', 'Benz'));
        expect(findBrand(BRANDS, 'mercedes-benz')).toBeUndefined();
        expect(findBrand(BRANDS, 'Mercedes')).toBeUndefined();
        expect(findBrand(BRANDS, '')).toBeUndefined();
    });
});

describe('brandByName', () => {
    test.each([
        ['mazda', 'Mazda'],
        ['MERCEDES BENZ', 'Mercedes-Benz'],
        ['citroen', 'Citroën'],
        ['land-rover', 'Land Rover'],
    ])('%p is the name %p written otherwise', (text, name) => {
        // Act + Assert
        expect(brandByName(BRANDS, text).name).toBe(name);
    });

    test.each([['VW'], ['Chevy'], ['Suzuqui'], [''], ['  '], [undefined]])('%p is not a name of the list: the aliases and the misspellings do not count', (text) => {
        // Act + Assert
        expect(brandByName(BRANDS, text)).toBeUndefined();
    });
});

describe('editDistance', () => {
    test.each([
        ['suzuki', 'suzuki', 0],
        ['suzuqui', 'suzuki', 2],
        ['suzkui', 'suzuki', 1],
        ['mazd', 'mazda', 1],
        ['', 'mg', 2],
        ['volkswagen', 'volkswaguen', 1],
    ])('%p is %i edits from %p', (a, b, distance) => {
        // Act + Assert
        expect(editDistance(a, b)).toBe(distance);
        expect(editDistance(b, a)).toBe(distance);
    });
});

describe('suggestBrands', () => {
    test.each([
        ['mazda', ['Mazda']],
        ['MERCEDES BENZ', ['Mercedes-Benz']],
        ['citroen', ['Citroën']],
    ])('the name written with other capitals, accents or spaces (%p) suggests only that name', (text, names) => {
        // Act + Assert
        expect(suggestBrands(BRANDS, text)).toEqual(names);
    });

    test.each([
        ['VW', ['Volkswagen']],
        ['chevy', ['Chevrolet']],
        ['benz', ['Mercedes-Benz']],
        ['range rover', ['Land Rover']],
    ])('an alias (%p) suggests its brand', (text, names) => {
        // Act + Assert
        expect(suggestBrands(BRANDS, text)).toEqual(names);
    });

    test.each([
        ['Suzuqui', ['Suzuki']],
        ['Mazada', ['Mazda']],
        ['Volkswaguen', ['Volkswagen']],
        ['Chevrolett', ['Chevrolet']],
    ])('a misspelled brand (%p) suggests the closest names', (text, names) => {
        // Act + Assert
        expect(suggestBrands(BRANDS, text)).toEqual(names);
    });

    test('the brands one of whose words starts with the text come first: "rover" gives Land Rover', () => {
        // Act + Assert
        expect(suggestBrands(BRANDS, 'rover')).toEqual(['Land Rover']);
        expect(suggestBrands(BRANDS, 'merc')).toEqual(['Mercedes-Benz']);
    });

    test.each([
        ['Chevrolet Spark', ['Chevrolet']],
        ['MAZDA 3', ['Mazda']],
        ['Mazda3', ['Mazda']],
        ['Chevy Sail', ['Chevrolet']],
        ['Land Rover Defender', ['Land Rover']],
    ])('a brand written with its model (%p) gives the brand', (text, names) => {
        // Act + Assert
        expect(suggestBrands(BRANDS, text)).toEqual(names);
    });

    test('a text of three or four letters may be one edit away, not two: "Mzad" is not Mazda', () => {
        // Act + Assert
        expect(suggestBrands(BRANDS, 'Mazd')).toEqual(['Mazda']);
        expect(suggestBrands(BRANDS, 'Mzad')).toEqual([]);
    });

    test('a name of one or two letters does not count as the start of a text: "MGX" is not MG', () => {
        // Act + Assert
        expect(suggestBrands(BRANDS, 'MGX 500')).toEqual([]);
    });

    test('a brand one of whose words starts with the text comes before one that is closer in letters', () => {
        // Arrange: "rove" is one letter from "Love", and starts "Rover"
        const brands = [brand('Land Rover'), brand('Love')];

        // Act + Assert
        expect(suggestBrands(brands, 'rove')).toEqual(['Land Rover', 'Love']);
    });

    test('a brand whose name starts with the text comes before one whose alias does: "moto" is Moto Guzzi before BMW', () => {
        // Arrange: BMW and UM start "moto" only by their aliases, and their
        // names are closer in letters
        const brands = [brand('BMW', 'BMW Motorrad'), brand('Moto Guzzi', 'Guzzi'), brand('UM', 'United Motors')];

        // Act + Assert
        expect(suggestBrands(brands, 'moto')).toEqual(['Moto Guzzi', 'BMW', 'UM']);
    });

    test('at most `limit` names, in order of closeness and then alphabetical', () => {
        // Arrange: three brands one letter away from "Maza"
        const brands = [brand('Mazb'), brand('Mazc'), brand('Mazd'), brand('Zzzz')];

        // Act + Assert
        expect(suggestBrands(brands, 'Maza')).toEqual(['Mazb', 'Mazc', 'Mazd']);
        expect(suggestBrands(brands, 'Maza', 2)).toEqual(['Mazb', 'Mazc']);
    });

    test('without a limit, at most three names', () => {
        // Arrange: four brands one letter away from "Maza"
        const brands = [brand('Mazb'), brand('Mazc'), brand('Mazd'), brand('Maze')];

        // Act + Assert
        expect(suggestBrands(brands, 'Maza')).toEqual(['Mazb', 'Mazc', 'Mazd']);
    });

    test('the closest comes first, before the alphabetical order: "Mazdo" is Mazda before Maxda', () => {
        // Arrange: Maxda goes first in the alphabet, but it is two letters away
        const brands = [brand('Maxda'), brand('Mazda')];

        // Act + Assert
        expect(suggestBrands(brands, 'Mazdo')).toEqual(['Mazda', 'Maxda']);
    });

    test('a long name may be three letters away: "Mersedez Bens" is Mercedes-Benz', () => {
        // Act + Assert
        expect(suggestBrands(BRANDS, 'Mersedez Bens')).toEqual(['Mercedes-Benz']);
    });

    test('two letters start no word: "ma" is not Mazda', () => {
        // Act + Assert
        expect(suggestBrands(BRANDS, 'ma')).toEqual([]);
    });

    test.each([['Batimovil'], ['XYZ'], ['M'], ['MX'], [''], ['   '], [undefined]])('nothing close (%p) suggests nothing', (text) => {
        // Act + Assert
        expect(suggestBrands(BRANDS, text)).toEqual([]);
    });

    test('one or two letters only suggest a brand written exactly like that', () => {
        // Act + Assert: "mg" is the name MG, but "mc" is not close enough to suggest it
        expect(suggestBrands(BRANDS, 'mg')).toEqual(['MG']);
        expect(suggestBrands(BRANDS, 'mc')).toEqual([]);
    });
});

// Cases of this side only, at the edges of the rules
describe('suggestBrands at its edges', () => {
    test('the name written otherwise suggests only that name, even when another starts like it', () => {
        // Arrange: "Mazda" starts the word of "Mazda Trucks" too
        const brands = [brand('Mazda'), brand('Mazda Trucks')];

        // Act + Assert
        expect(suggestBrands(brands, 'MAZDA')).toEqual(['Mazda']);
    });

    test('an alias suggests only its brand, even when another is close in letters', () => {
        // Arrange: "chevy" is one letter from Chery
        const brands = [brand('Chery'), brand('Chevrolet', 'Chevy')];

        // Act + Assert
        expect(suggestBrands(brands, 'chevy')).toEqual(['Chevrolet']);
        expect(suggestBrands(brands, 'chevi')).toEqual(['Chevrolet', 'Chery']);
    });

    test('a text of nine letters may be three edits away, and one of eight only two', () => {
        // Arrange
        const brands = [brand('Volkswagen'), brand('Mercedes')];

        // Act + Assert: "bolkswegn" (9) is 3 from volkswagen; "marsedez" (8) is 3 from mercedes
        expect(editDistance('bolkswegn', 'volkswagen')).toBe(3);
        expect(suggestBrands(brands, 'Bolkswegn')).toEqual(['Volkswagen']);
        expect(editDistance('marsedez', 'mercedes')).toBe(3);
        expect(suggestBrands(brands, 'Marsedez')).toEqual([]);
        expect(suggestBrands(brands, 'Mersedez')).toEqual(['Mercedes']);
    });
});

describe('matchBrands (#429: the brands the combobox shows while typing)', () => {
    const names = (text, brands = BRANDS) => matchBrands(brands, text).map(({ name }) => name);

    test.each([[''], ['   '], [undefined], ['-.']])('nothing typed (%p) shows the whole list, in its order', (text) => {
        // Act + Assert
        expect(names(text)).toEqual(BRANDS.map(({ name }) => name));
    });

    test.each([
        ['ma', ['Mazda']],
        ['M', ['Mazda', 'Mercedes-Benz', 'MG']],
        ['merc', ['Mercedes-Benz']],
        ['MERCEDES BE', ['Mercedes-Benz']],
        ['mercedesb', ['Mercedes-Benz']],
        ['citroë', ['Citroën']],
        ['CITROEN', ['Citroën']],
        ['ｍａｚ', ['Mazda']],
    ])('the start of a name, without capitals or accents (%p), shows %p', (text, found) => {
        // Act + Assert
        expect(names(text)).toEqual(found);
    });

    test.each([
        ['benz', ['Mercedes-Benz']],
        ['rover', ['Land Rover']],
        ['land ro', ['Land Rover']],
        ['ro la', ['Land Rover']],
    ])('the start of any word of a name (%p) shows %p', (text, found) => {
        // Act + Assert
        expect(names(text)).toEqual(found);
    });

    test('an alias shows its brand, and says which alias fits', () => {
        // Act + Assert
        expect(matchBrands(BRANDS, 'vw')).toEqual([{ name: 'Volkswagen', alias: 'VW' }]);
        expect(matchBrands(BRANDS, 'chev')).toEqual([{ name: 'Chevrolet', alias: null }]);
        expect(matchBrands(BRANDS, 'chevy')).toEqual([{ name: 'Chevrolet', alias: 'Chevy' }]);
        expect(matchBrands(BRANDS, 'range')).toEqual([{ name: 'Land Rover', alias: 'Range Rover' }]);
    });

    test('the brands whose name fits come before the ones found by an alias', () => {
        // Arrange: "be" starts the name Benelli and the alias "Benz"
        const brands = [{ name: 'Benelli', aliases: [] }, { name: 'Mercedes-Benz', aliases: ['Benz'] }];

        // Act + Assert: "Benz" is also a word of the name Mercedes-Benz, so
        // both are found by their names, in the order of the list
        expect(matchBrands(brands, 'be')).toEqual([
            { name: 'Benelli', alias: null },
            { name: 'Mercedes-Benz', alias: null },
        ]);
        expect(matchBrands([{ name: 'Volkswagen', aliases: ['VW'] }, { name: 'Volvo', aliases: [] }], 'v')).toEqual([
            { name: 'Volkswagen', alias: null },
            { name: 'Volvo', alias: null },
        ]);
        expect(matchBrands([{ name: 'Audi', aliases: [] }, { name: 'Volkswagen', aliases: ['VW'] }, { name: 'Volvo', aliases: [] }], 'vw')).toEqual([
            { name: 'Volkswagen', alias: 'VW' },
        ]);
    });

    test('a brand found by its alias comes after one found by its name, even if it goes first in the list', () => {
        // Arrange: "v" starts the alias VAG of Audi and the name Volvo
        const brands = [{ name: 'Audi', aliases: ['VAG'] }, { name: 'Volvo', aliases: [] }];

        // Act + Assert
        expect(matchBrands(brands, 'v')).toEqual([
            { name: 'Volvo', alias: null },
            { name: 'Audi', alias: 'VAG' },
        ]);
    });

    test('a name and an alias that both fit show the brand once, by its name', () => {
        // Act + Assert
        expect(matchBrands(BRANDS, 'mercedes')).toEqual([{ name: 'Mercedes-Benz', alias: null }]);
    });

    test.each([['Suzuqui'], ['xyz'], ['benz rover'], ['Mazda 3'], ['azd'], ['enz']])('a text that starts no name, word or alias (%p) shows nothing', (text) => {
        // Act + Assert
        expect(names(text)).toEqual([]);
    });

    test('a brand without aliases is found by its name', () => {
        // Act + Assert
        expect(names('GW', [{ name: 'GW' }])).toEqual(['GW']);
    });
});
