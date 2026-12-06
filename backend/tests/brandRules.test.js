const { brandKey, findBrand, brandByName, editDistance, suggestBrands } = require('../src/utils/brandRules');

// #429: how a brand written by a person is compared with the names of a list.
// A small list of its own, so these tests do not change when the real lists
// of constants/vehicleBrands.js do.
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
