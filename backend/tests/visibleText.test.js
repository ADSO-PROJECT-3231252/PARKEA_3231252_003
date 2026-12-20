const { visibleLength } = require('../src/utils/visibleText');

// #544: the reason of a rejection needs 20 characters that show something,
// counted like the form does (visibleLengthOf, #526). The rejections
// themselves, against MySQL, are in integration/zoneRequests.test.js.
describe('visibleLength', () => {
    test('counts letters, digits, punctuation and the spaces between words, not the ones around', () => {
        expect(visibleLength('Falta la foto.')).toBe(14);
        expect(visibleLength('   La dirección no existe   ')).toBe(22);
        expect(visibleLength('')).toBe(0);
    });

    test('an emoji is one character, and so is each part of a compound emoji without its joiners', () => {
        expect(visibleLength('\u{1F600}')).toBe(1);
        // A family: three people joined by two zero width joiners
        expect(visibleLength('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}')).toBe(3);
    });

    test.each([
        ['a zero width space', '\u200B'],
        ['a zero width non-joiner', '\u200C'],
        ['a zero width joiner', '\u200D'],
        ['a left-to-right mark', '\u200E'],
        ['a word joiner', '\u2060'],
        ['a byte order mark', '\uFEFF'],
        ['a soft hyphen', '\u00AD'],
        ['a combining grapheme joiner', '\u034F'],
        ['a Hangul filler', '\u3164'],
        ['a halfwidth Hangul filler', '\uFFA0'],
        ['a Hangul choseong filler', '\u115F'],
        ['a variation selector', '\uFE0F'],
        ['a Mongolian vowel separator', '\u180E'],
        ['a tag character', '\u{E0041}'],
        ['a null character', '\u0000'],
        ['a bell', '\u0007'],
        ['an escape', '\u001B'],
        ['a delete', '\u007F'],
        ['a next line (C1 control)', '\u0085'],
        ['a line break', '\n'],
        ['a tab', '\t'],
        ['a blank braille cell', '\u2800'],
    ])('%s shows nothing, so it does not count, alone or between letters', (_, char) => {
        expect(visibleLength(char.repeat(20))).toBe(0);
        expect(visibleLength(`ab${char}cd`)).toBe(4);
    });

    test('a braille cell with a dot and a space without break between words do count', () => {
        expect(visibleLength('\u2801')).toBe(1);
        expect(visibleLength('a\u00A0b')).toBe(3);
    });

    test('19 letters with a control character, with zero width joiners or on two lines are 19', () => {
        expect(visibleLength(`${'a'.repeat(19)}\u0007`)).toBe(19);
        expect(visibleLength('a\u200D'.repeat(19))).toBe(19);
        expect(visibleLength(`${'a'.repeat(10)}\n\n${'a'.repeat(9)}`)).toBe(19);
    });
});
