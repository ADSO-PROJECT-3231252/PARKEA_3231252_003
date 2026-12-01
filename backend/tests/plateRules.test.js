const { normalizePlate, plateMatchesType } = require('../src/utils/plateRules');

// The rules of the plate of a vehicle (HU-10 AC-03, #427). The frontend has a
// copy of these cases in tests/plateRules.test.js, because both sides must give
// the same answer.
describe('normalizePlate', () => {
    test.each([
        ['GHT42D', 'GHT42D', 'a plate already clean'],
        ['ght42d', 'GHT42D', 'small letters'],
        ['GHT 42D', 'GHT42D', 'a space'],
        ['GHT-42D', 'GHT42D', 'a hyphen'],
        ['GHT.42D', 'GHT42D', 'a period'],
        ['GHT·42D', 'GHT42D', 'the middle dot of the printed plate'],
        ['GHT–421', 'GHT421', 'an en dash'],
        ['  GHT 421  ', 'GHT421', 'spaces at the ends'],
        ['GHT 421', 'GHT421', 'a no-break space'],
        ['GHT　421', 'GHT421', 'a full width space'],
        ['﻿GHT421', 'GHT421', 'the invisible mark of some pasted texts'],
        ['ıBC123', 'ıBC123', 'a letter of another alphabet, which stays as it is'],
    ])('"%s" becomes "%s" (%s)', (typed, clean) => {
        // Act
        const result = normalizePlate(typed);

        // Assert
        expect(result).toBe(clean);
    });

    test.each([
        [undefined],
        [null],
        [123],
    ])('a value that is not text (%s) is returned as it is', (value) => {
        // Act
        const result = normalizePlate(value);

        // Assert
        expect(result).toBe(value);
    });
});

describe('plateMatchesType', () => {
    test.each([
        ['GHT421', 'car'],
        ['GHT421', 'truck'],
        ['GHT42D', 'motorcycle'],
        ['GHT42', 'motorcycle'],
        ['ght 42', 'motorcycle'],
    ])('accepts %s for a %s', (plate, vehicleType) => {
        // Act
        const result = plateMatchesType(plate, vehicleType);

        // Assert
        expect(result).toBe(true);
    });

    test.each([
        ['GHT42', 'car', 'an old motorcycle plate for a car'],
        ['GHT42', 'truck', 'an old motorcycle plate for a truck'],
        ['GHT421', 'motorcycle', 'a car plate for a motorcycle'],
        ['GHT42D', 'car', 'a motorcycle plate for a car'],
        ['GH421', 'car', 'two letters'],
        ['GHT4210', 'car', 'four digits'],
        ['GHT4', 'motorcycle', 'one digit'],
        ['GHT42DE', 'motorcycle', 'two final letters'],
        ['R12345', 'car', 'a trailer plate'],
        ['R12345', 'motorcycle', 'a trailer plate'],
        ['CD1234', 'car', 'a diplomatic plate'],
        ['CD1234', 'motorcycle', 'a diplomatic plate'],
        ['ıBC123', 'car', 'a letter of another alphabet'],
        ['ＧＨＴ４２１', 'car', 'full width letters and digits'],
        ['GHT421', 'bus', 'a type that does not exist'],
        ['GHT421', 'constructor', 'a name that every object has'],
        [undefined, 'car', 'no plate'],
    ])('rejects %s for a %s (%s)', (plate, vehicleType) => {
        // Act
        const result = plateMatchesType(plate, vehicleType);

        // Assert
        expect(result).toBe(false);
    });
});
