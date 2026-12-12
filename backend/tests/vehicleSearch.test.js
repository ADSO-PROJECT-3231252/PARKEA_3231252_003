const { searchTermOf, SEARCH_MAX_LENGTH } = require('../src/utils/vehicleSearch');

// HU-34 AC-04: the search of "Reservas de hoy" by plate or by the serial of
// a bicycle, with or without spaces or dashes
describe('searchTermOf', () => {
    test.each([
        ['GHT421', 'GHT421', 'a plate already clean'],
        ['ght421', 'GHT421', 'small letters'],
        ['GHT 421', 'GHT421', 'a space'],
        ['GHT-421', 'GHT421', 'a hyphen'],
        ['GHT–421', 'GHT421', 'an en dash'],
        ['GHT·42D', 'GHT42D', 'the middle dot of the printed plate'],
        ['  ght 42d  ', 'GHT42D', 'spaces at the ends'],
        ['WTU-0012-XZ', 'WTU0012XZ', 'a serial with its hyphens'],
        ['421', '421', 'only a part of the plate'],
        ['a'.repeat(SEARCH_MAX_LENGTH), 'A'.repeat(SEARCH_MAX_LENGTH), 'the longest search'],
        [`  ${'a'.repeat(SEARCH_MAX_LENGTH)}  `, 'A'.repeat(SEARCH_MAX_LENGTH), 'the longest search with spaces at the ends'],
    ])('"%s" searches "%s" (%s)', (value, term) => {
        // Act
        const result = searchTermOf(value);

        // Assert
        expect(result).toEqual({ term });
    });

    test.each([
        [undefined, 'not sent'],
        ['', 'empty'],
        ['   ', 'only spaces'],
        [' - · ', 'only separators'],
    ])('%p is no search (%s)', (value) => {
        // Act
        const result = searchTermOf(value);

        // Assert
        expect(result).toEqual({ term: null });
    });

    test.each([
        ['ÑTU123', 'a letter that no plate has'],
        ['GHT%', 'a wildcard of SQL'],
        ['GHT_21', 'the other wildcard of SQL'],
        ['ıBC123', 'a letter of another alphabet'],
    ])('"%s" matches nothing (%s)', (value) => {
        // Act
        const result = searchTermOf(value);

        // Assert
        expect(result).toEqual({ term: null, nothing: true });
    });

    test.each([
        [['GHT421', 'ABC123'], 'twice in the address'],
        [421, 'not a text'],
        ['a'.repeat(SEARCH_MAX_LENGTH + 1), 'longer than 30 characters'],
    ])('%p is refused with the field (%s)', (value) => {
        // Act
        const result = searchTermOf(value);

        // Assert
        expect(result.error).toEqual({ path: 'search', msg: expect.any(String) });
    });
});
