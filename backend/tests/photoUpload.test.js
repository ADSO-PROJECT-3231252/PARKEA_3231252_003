// HU-35 (#489): the photo and the small version that the browser sends in
// base64: their type by their first bytes, exact base64, their sizes, and the
// two together (utils/photoUpload.js)
const { PHOTO_MAX_BYTES, THUMBNAIL_MAX_BYTES, photoTypeOf, bytesOfBase64, photoOf } = require('../src/utils/photoUpload');

const KB = 1024;
// The first bytes of each kind of file, filled up to `size` bytes
const fill = (head, size) => Buffer.concat([head, Buffer.alloc(Math.max(0, size - head.length), 0x41)]);
const jpeg = (size = 2 * KB) => fill(Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), size);
const webp = (chunk = 'VP8 ', size = 2 * KB) => fill(Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0x08, 0, 0]), Buffer.from(`WEBP${chunk}`)]), size);
const base64 = (bytes) => bytes.toString('base64');
const body = (photo, thumbnail) => ({ photo: base64(photo), thumbnail: base64(thumbnail) });

afterEach(() => {
    jest.restoreAllMocks();
});

describe('The type of a photo by its first bytes (HU-35)', () => {
    test.each([
        ['a JPEG', 'image/jpeg', jpeg()],
        ['the three bytes of a JPEG', 'image/jpeg', Buffer.from([0xFF, 0xD8, 0xFF])],
        ['a lossy WebP', 'image/webp', webp('VP8 ')],
        ['a lossless WebP', 'image/webp', webp('VP8L')],
        ['an extended WebP', 'image/webp', webp('VP8X')],
    ])('%s is %s', (_case, type, bytes) => {
        expect(photoTypeOf(bytes)).toBe(type);
    });

    test.each([
        ['a PNG', Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D, 0x49, 0x48, 0x44, 0x52])],
        ['a GIF', Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00\x00\x00\x00', 'latin1')],
        ['an HTML page named foto.jpg', Buffer.from('<!DOCTYPE html><script>alert(1)</script>')],
        ['an SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
        ['a WAV, which is RIFF too', fill(Buffer.from('RIFF\x24\x08\x00\x00WAVEfmt ', 'latin1'), 64)],
        ['a RIFF of another kind with the chunk of a WebP', fill(Buffer.from('RIFF\x24\x08\x00\x00AVI VP8 ', 'latin1'), 64)],
        ['a RIFF that says WEBP with another chunk', fill(Buffer.from('RIFF\x24\x08\x00\x00WEBPJUNK', 'latin1'), 64)],
        ['a WebP cut before its chunk', Buffer.from('RIFF\x24\x08\x00\x00WEBPVP8', 'latin1')],
        ['two bytes of a JPEG', Buffer.from([0xFF, 0xD8])],
        ['FF 00 FF, which is not the start of a JPEG', fill(Buffer.from([0xFF, 0x00, 0xFF, 0xE0]), 64)],
        ['00 D8 FF, which is not either', fill(Buffer.from([0x00, 0xD8, 0xFF, 0xE0]), 64)],
        ['WEBP with its chunk but without RIFF', fill(Buffer.from('RIFX\x24\x08\x00\x00WEBPVP8 ', 'latin1'), 64)],
        ['a JPEG that does not start at the first byte', Buffer.concat([Buffer.from([0x00]), jpeg()])],
        ['an empty file', Buffer.alloc(0)],
    ])('%s is not a photo', (_case, bytes) => {
        expect(photoTypeOf(bytes)).toBeNull();
    });
});

describe('Exact base64', () => {
    test.each([
        ['bytes with padding', 'AAEC/w==', [0, 1, 2, 255]],
        ['+ and /', '+/+/', [0xFB, 0xFF, 0xBF]],
    ])('%s', (_case, text, bytes) => {
        expect([...bytesOfBase64(text)]).toEqual(bytes);
    });

    test.each([
        ['a data URL', `data:image/jpeg;base64,${base64(jpeg(30))}`],
        ['no padding', 'AAECAw'],
        ['a line break', `${base64(jpeg(60)).slice(0, 40)}\n${base64(jpeg(60)).slice(40)}`],
        ['spaces', ` ${base64(jpeg(30))} `],
        ['base64url', base64(Buffer.from([0xFB, 0xFF, 0xBF])).replace(/\+/g, '-').replace(/\//g, '_')],
        ['a character that is not base64', '/9j/4AAQ$A=='],
        ['padding where it does not go', 'AA==AA=='],
        ['bits after the end', 'AAEC/x=='],
    ])('with %s it is refused', (_case, text) => {
        expect(bytesOfBase64(text)).toBeNull();
    });
});

describe('The photo and the small version of a body (HU-35)', () => {
    test('a JPEG photo with its JPEG small version gives their bytes and the type', () => {
        // Arrange
        const photo = jpeg(300 * KB);
        const thumbnail = jpeg(25 * KB);

        // Act
        const result = photoOf(body(photo, thumbnail));

        // Assert
        expect(result.errors).toBeUndefined();
        expect(result.value.contentType).toBe('image/jpeg');
        expect(result.value.photo.equals(photo)).toBe(true);
        expect(result.value.thumbnail.equals(thumbnail)).toBe(true);
    });

    test('a WebP photo with a WebP small version is image/webp', () => {
        expect(photoOf(body(webp('VP8 ', 200 * KB), webp('VP8L', 20 * KB))).value.contentType).toBe('image/webp');
    });

    test('400 KB and 40 KB exactly are allowed; one byte more of each is refused with its field', () => {
        // Act
        const limits = photoOf(body(jpeg(PHOTO_MAX_BYTES), jpeg(THUMBNAIL_MAX_BYTES)));
        const over = photoOf(body(jpeg(PHOTO_MAX_BYTES + 1), jpeg(THUMBNAIL_MAX_BYTES + 1)));

        // Assert
        expect([PHOTO_MAX_BYTES, THUMBNAIL_MAX_BYTES]).toEqual([409600, 40960]);
        expect(limits.errors).toBeUndefined();
        expect(over).toEqual({
            errors: [
                { path: 'photo', msg: 'photo must be at most 400 KB' },
                { path: 'thumbnail', msg: 'thumbnail must be at most 40 KB' },
            ],
        });
    });

    test('a text much longer than the limit is refused without decoding it', () => {
        // Arrange
        const decode = jest.spyOn(Buffer, 'from');
        const long = 'A'.repeat(Math.ceil(PHOTO_MAX_BYTES / 3) * 4 + 4);

        // Act
        const result = photoOf({ photo: long, thumbnail: base64(jpeg()) });

        // Assert: only the small version was decoded
        expect(result).toEqual({ errors: [{ path: 'photo', msg: 'photo must be at most 400 KB' }] });
        expect(decode.mock.calls.filter(([value]) => value === long)).toEqual([]);
    });

    test('a file that is not JPEG or WebP is refused, whatever it says it is', () => {
        // Arrange: a PNG and an HTML page
        const png = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        const html = Buffer.from('<html><script>alert(1)</script></html>');

        // Act and assert
        expect(photoOf(body(png, html))).toEqual({
            errors: [
                { path: 'photo', msg: 'photo must be a JPEG or WebP image' },
                { path: 'thumbnail', msg: 'thumbnail must be a JPEG or WebP image' },
            ],
        });
    });

    test('a JPEG photo with a WebP small version is refused', () => {
        expect(photoOf(body(jpeg(), webp()))).toEqual({
            errors: [{ path: 'thumbnail', msg: 'thumbnail must be the same type as photo' }],
        });
    });

    test.each([
        ['a data URL', `data:image/jpeg;base64,${base64(jpeg())}`],
        ['a number', 12345],
        ['a list', [base64(jpeg())]],
        ['an object', { data: base64(jpeg()) }],
        ['an empty text', ''],
    ])('a photo sent as %s is refused with its field', (_case, photo) => {
        // Act
        const result = photoOf({ photo, thumbnail: base64(jpeg()) });

        // Assert: an empty text is base64 of no bytes, which is not an image
        expect(result.errors).toHaveLength(1);
        expect(result.errors[0].path).toBe('photo');
        expect(result.errors[0].msg).toMatch(photo === '' ? /JPEG or WebP image/ : /base64/);
    });

    test('without photo and small version, a route that needs them names both', () => {
        expect(photoOf({})).toEqual({
            errors: [
                { path: 'photo', msg: 'photo is required' },
                { path: 'thumbnail', msg: 'thumbnail is required' },
            ],
        });
    });

    test.each([{}, { photo: null, thumbnail: null }, { photo: undefined }])('%p is no photo where it is optional', (sentBody) => {
        expect(photoOf(sentBody, { required: false })).toEqual({ value: null });
    });

    test.each([
        ['the photo without the small version', () => ({ photo: base64(jpeg()) }), 'thumbnail'],
        ['the small version without the photo', () => ({ thumbnail: base64(jpeg()), photo: null }), 'photo'],
    ])('%s is refused also where they are optional', (_case, makeBody, missing) => {
        expect(photoOf(makeBody(), { required: false })).toEqual({ errors: [{ path: missing, msg: `${missing} is required` }] });
    });
});
