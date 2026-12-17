import { photoAlt, zonePhotoUrl, PHOTO_HINT } from '../src/utils/zonePhoto';
import { base64Of, dataUrlOf, fitWithin, preparePhoto, PhotoError, PHOTO_MAX_BYTES, THUMBNAIL_MAX_BYTES, SOURCE_MAX_BYTES } from '../src/utils/photoResize';

// HU-35 (#489): the address of the photo of a zone, and the photo that the
// browser makes smaller before sending it (utils/zonePhoto.js and
// utils/photoResize.js). jsdom cannot draw, so the canvas and the opened
// image are fakes that say how they were used.

const KB = 1024;
const API = 'http://localhost:3000/api';

describe('The address of the photo of a zone (HU-35 AC-05)', () => {
    test('the small version and the photo carry the version of the photo', () => {
        // Arrange
        const zone = { id: 'zona-1', name: 'Centro', photoVersion: 3 };

        // Act and assert
        expect(zonePhotoUrl(zone)).toBe(`${API}/zones/zona-1/photo/thumbnail?v=3`);
        expect(zonePhotoUrl(zone, 'thumbnail')).toBe(`${API}/zones/zona-1/photo/thumbnail?v=3`);
        expect(zonePhotoUrl(zone, 'photo')).toBe(`${API}/zones/zona-1/photo?v=3`);
    });

    test.each([
        ['a zone without photoVersion', { id: 'zona-1' }],
        ['a zone with photoVersion null', { id: 'zona-1', photoVersion: null }],
        ['a zone with a version that is not a whole number', { id: 'zona-1', photoVersion: '3' }],
        ['a zone with version 0', { id: 'zona-1', photoVersion: 0 }],
        ['a zone without id', { photoVersion: 1 }],
        ['no zone at all', null],
    ])('%s has no photo', (_case, zone) => {
        expect(zonePhotoUrl(zone)).toBeNull();
        expect(zonePhotoUrl(zone, 'photo')).toBeNull();
    });

    test('an id with odd characters goes encoded in the address', () => {
        expect(zonePhotoUrl({ id: 'a/b?c', photoVersion: 1 })).toBe(`${API}/zones/a%2Fb%3Fc/photo/thumbnail?v=1`);
    });

    test('its text for a screen reader is "Foto de <zona>" (AC-03), and the hint is the one of AC-02', () => {
        expect(photoAlt('Centro')).toBe('Foto de Centro');
        expect(photoAlt('')).toBe('Foto del parqueadero');
        expect(PHOTO_HINT).toBe('Que no se vean personas ni placas.');
    });
});

describe('The size of the photo', () => {
    test.each([
        [4000, 3000, 1280, { width: 1280, height: 960 }],
        [3000, 4000, 1280, { width: 960, height: 1280 }],
        [1280, 720, 1280, { width: 1280, height: 720 }],
        [640, 480, 1280, { width: 640, height: 480 }],
        [5000, 3, 480, { width: 480, height: 1 }],
    ])('%i x %i in %i px is %p, never bigger than it was', (width, height, side, size) => {
        expect(fitWithin(width, height, side)).toEqual(size);
    });

    test('a file is read as a data: address, and its base64 is the part after the comma', async () => {
        // Act
        const dataUrl = await dataUrlOf(new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }));

        // Assert
        expect(dataUrl).toBe('data:image/jpeg;base64,/9j/');
        expect(base64Of(dataUrl)).toBe('/9j/');
    });
});

// A fake canvas whose files weigh `bytesPerPixel` for each pixel at quality
// 1, times the quality. `webp` says whether the browser can make a WebP:
// Safari gives a PNG when it cannot.
function fakeBrowser({ webp = true, bytesPerPixel = 0.5 } = {}) {
    const drawn = [];
    const made = [];
    const createCanvas = () => {
        const canvas = {
            width: 0,
            height: 0,
            getContext: () => ({
                fillRect: (...args) => drawn.push({ fill: canvas.context.fillStyle, args }),
                drawImage: (_image, x, y, width, height) => drawn.push({ image: [width, height] }),
                set fillStyle(value) {
                    canvas.context.fillStyle = value;
                },
            }),
            context: {},
            toBlob(done, type, quality) {
                const madeType = type === 'image/webp' && !webp ? 'image/png' : type;
                const size = Math.round(canvas.width * canvas.height * bytesPerPixel * quality);
                made.push({ type: madeType, width: canvas.width, quality, size });
                done(new Blob([new Uint8Array(size)], { type: madeType }));
            },
        };
        return canvas;
    };
    return { createCanvas, drawn, made };
}

const file = (type = 'image/jpeg', size = 2 * KB * KB) => ({ type, size, name: 'foto.jpg' });
const bitmapOf = (width, height) => ({ width, height, close: jest.fn() });

describe('The browser makes the photo smaller before sending it (HU-35 AC-02)', () => {
    test('a phone photo becomes a WebP of 1280 px and a small version of 480 px, under their limits', async () => {
        // Arrange
        const browser = fakeBrowser({ bytesPerPixel: 0.25 });
        const bitmap = bitmapOf(4000, 3000);

        // Act
        const result = await preparePhoto(file(), { createBitmap: async () => bitmap, createCanvas: browser.createCanvas });

        // Assert
        expect(result.contentType).toBe('image/webp');
        expect(result.preview).toMatch(/^data:image\/webp;base64,/);
        expect(result.large).toMatch(/^data:image\/webp;base64,/);
        expect(result.photo).toBe(base64Of(result.large));
        expect(result.thumbnail).toBe(base64Of(result.preview));
        const photoBytes = atob(result.photo).length;
        const thumbnailBytes = atob(result.thumbnail).length;
        expect(photoBytes).toBeLessThanOrEqual(PHOTO_MAX_BYTES);
        expect(thumbnailBytes).toBeLessThanOrEqual(THUMBNAIL_MAX_BYTES);
        expect(browser.drawn.filter((d) => d.image).map((d) => d.image)).toEqual([[1280, 960], [480, 360]]);
        expect(bitmap.close).toHaveBeenCalled();
    });

    test('a browser that cannot make a WebP sends a JPEG, the two of the same type, on a white background', async () => {
        // Arrange
        const browser = fakeBrowser({ webp: false, bytesPerPixel: 0.25 });

        // Act
        const result = await preparePhoto(file('image/png'), { createBitmap: async () => bitmapOf(1600, 1200), createCanvas: browser.createCanvas });

        // Assert
        expect(result.contentType).toBe('image/jpeg');
        expect(result.preview).toMatch(/^data:image\/jpeg;base64,/);
        expect(browser.made.slice(1).every((blob) => blob.type === 'image/jpeg')).toBe(true);
        expect(browser.drawn.filter((d) => d.fill).every((d) => d.fill === '#ffffff')).toBe(true);
    });

    test('a heavy photo is made with less quality, and then smaller, until it fits', async () => {
        // Arrange: at 1280 px it never fits; at 1024 px it fits with quality 0.72
        const browser = fakeBrowser({ bytesPerPixel: 0.7 });

        // Act
        const result = await preparePhoto(file(), { createBitmap: async () => bitmapOf(4000, 3000), createCanvas: browser.createCanvas });

        // Assert
        const photos = browser.made.filter((blob) => blob.width >= 800);
        expect(photos.map((blob) => [blob.width, blob.quality])).toEqual([
            [1280, 0.82], [1280, 0.72], [1280, 0.62], [1280, 0.5],
            [1024, 0.82], [1024, 0.72],
        ]);
        expect(atob(result.photo).length).toBeLessThanOrEqual(PHOTO_MAX_BYTES);
    });

    test('a small image is not made bigger', async () => {
        // Arrange
        const browser = fakeBrowser();

        // Act
        await preparePhoto(file(), { createBitmap: async () => bitmapOf(300, 200), createCanvas: browser.createCanvas });

        // Assert
        expect(browser.drawn.filter((d) => d.image).map((d) => d.image)).toEqual([[300, 200], [300, 200]]);
    });

    test.each([
        ['a GIF', file('image/gif'), 'not_image', 'Elige una foto en JPG, PNG o WebP.'],
        ['a PDF', file('application/pdf'), 'not_image', 'Elige una foto en JPG, PNG o WebP.'],
        ['a file of more than 20 MB', file('image/jpeg', SOURCE_MAX_BYTES + 1), 'too_heavy', 'La foto pesa más de 20 MB. Elige una más liviana.'],
        ['no file at all', null, 'not_image', 'Elige una foto en JPG, PNG o WebP.'],
    ])('%s is refused before opening it', async (_case, chosen, code, message) => {
        // Arrange
        const createBitmap = jest.fn();

        // Act
        const error = await preparePhoto(chosen, { createBitmap, createCanvas: fakeBrowser().createCanvas }).catch((err) => err);

        // Assert
        expect(error).toBeInstanceOf(PhotoError);
        expect([error.code, error.message]).toEqual([code, message]);
        expect(createBitmap).not.toHaveBeenCalled();
    });

    test('a file that says it is a JPEG but cannot be opened is refused', async () => {
        // Act
        const error = await preparePhoto(file(), {
            createBitmap: async () => {
                throw new Error('The source image could not be decoded.');
            },
            createCanvas: fakeBrowser().createCanvas,
        }).catch((err) => err);

        // Assert
        expect([error.code, error.message]).toEqual(['unreadable', 'No pudimos abrir esa foto. Prueba con otra en JPG, PNG o WebP.']);
    });

    test('a photo that does not fit even at 800 px with the lowest quality is refused, and the image is closed', async () => {
        // Arrange
        const bitmap = bitmapOf(4000, 3000);

        // Act
        const error = await preparePhoto(file(), { createBitmap: async () => bitmap, createCanvas: fakeBrowser({ bytesPerPixel: 5 }).createCanvas }).catch((err) => err);

        // Assert
        expect([error.code, error.message]).toEqual(['too_large', 'No pudimos hacer la foto lo bastante liviana. Prueba con otra.']);
        expect(bitmap.close).toHaveBeenCalled();
    });
});
