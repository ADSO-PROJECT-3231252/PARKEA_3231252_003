const { shortName } = require('../src/utils/shortName');

// HU-34 and HU-36: the name of a client as the zone administrator and the
// other users see it, never the full name
describe('shortName', () => {
    test.each([
        ['Laura', 'Laura', 'one word: only that word'],
        ['Laura Gómez', 'Laura G.', 'two words: the initial of the second'],
        ['Laura Gómez Ruiz', 'Laura G.', 'three words: the initial of the second'],
        ['Laura Marcela Gómez Ruiz', 'Laura G.', 'four words: the initial of the third'],
        ['José Luis Pérez Gómez Hernández', 'José P.', 'five words: the initial of the third'],
        ['Juan de la Cruz', 'Juan C.', 'the particles of a surname are not counted'],
        ['Juan Pablo de la Cruz Pérez', 'Juan C.', 'four words without the particles'],
        ['María de los Ángeles', 'María Á.', 'a surname with an accent'],
        ['Pedro Del Valle', 'Pedro V.', 'a particle in capitals'],
        ['Pedro Pérez y Gómez', 'Pedro P.', 'the "y" between two surnames'],
        ['Ana-María Núñez', 'Ana-María N.', 'a first name with a hyphen'],
        ['Liam O’Connor', 'Liam O.', 'a surname with an apostrophe'],
        ['laura gómez', 'laura G.', 'the initial in capitals, the first word as it is'],
        ['Iñaki ñúñez', 'Iñaki Ñ.', 'a ñ in capitals'],
        ['Rene\u0301 Alvarez', 'Rene\u0301 A.', 'a first word with an accent written apart, as it is'],
        ['Lucía a\u0301lvarez', 'Lucía A\u0301.', 'the initial keeps its accent written apart'],
        ['  Laura   Marcela  ', 'Laura M.', 'spaces at the ends and between the words'],
        ['Laura\tMarcela', 'Laura M.', 'a tab between the words'],
        ['Juan de', 'Juan', 'only a particle after the first word'],
    ])('"%s" is "%s" (%s)', (fullName, expected) => {
        // Act
        const result = shortName(fullName);

        // Assert
        expect(result).toBe(expected);
    });

    test.each([
        [''],
        ['   '],
        [null],
        [undefined],
        [123],
    ])('without a name (%p) it is null', (value) => {
        // Act
        const result = shortName(value);

        // Assert
        expect(result).toBeNull();
    });
});
