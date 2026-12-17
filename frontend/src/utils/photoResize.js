// HU-35 AC-02 (#489): the browser makes the photo smaller before sending it,
// and makes its small version for the lists. The API refuses a photo over
// 400 KB or a small version over 40 KB, and checks that both are JPEG or
// WebP by their first bytes, so here they are made well below that: a
// photo of at most 1280 px and a small version of at most 480 px.

const KB = 1024;
export const PHOTO_MAX_BYTES = 400 * KB;
export const THUMBNAIL_MAX_BYTES = 40 * KB;
// A file larger than this is not opened: a phone photo is 2 to 10 MB
export const SOURCE_MAX_BYTES = 20 * KB * KB;
const SOURCE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// Each size is tried with these qualities, and then smaller, until it fits
const PHOTO_SIDES = [1280, 1024, 800];
const THUMBNAIL_SIDES = [480, 400, 320];
const QUALITIES = [0.82, 0.72, 0.62, 0.5];

// Why a photo could not be made, as the screen tells it
export const PHOTO_ERRORS = {
    not_image: 'Elige una foto en JPG, PNG o WebP.',
    too_heavy: 'La foto pesa más de 20 MB. Elige una más liviana.',
    unreadable: 'No pudimos abrir esa foto. Prueba con otra en JPG, PNG o WebP.',
    too_large: 'No pudimos hacer la foto lo bastante liviana. Prueba con otra.',
};

export class PhotoError extends Error {
    constructor(code) {
        super(PHOTO_ERRORS[code]);
        this.code = code;
    }
}

// The width and the height that fit in a square of `side`, keeping the shape
// and never making a small image bigger
export function fitWithin(width, height, side) {
    const scale = Math.min(1, side / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// A file as a data: address ("data:image/webp;base64,...")
export function dataUrlOf(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

// The bytes of a data: address in base64, as the API takes them (without
// "data:...;base64,")
export const base64Of = (dataUrl) => dataUrl.slice(dataUrl.indexOf(',') + 1);

const canvasToBlob = (canvas, type, quality) =>
    new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), type, quality);
    });

// The image drawn in a canvas of that size. A JPEG has no transparency, so a
// PNG with transparent parts gets a white background instead of a black one.
function draw(bitmap, { width, height }, createCanvas) {
    const canvas = createCanvas();
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    return canvas;
}

// The first version of the image that fits in `maxBytes`, trying each side
// with each quality. null if none fits.
async function smallest(bitmap, { sides, maxBytes, type, createCanvas }) {
    for (const side of sides) {
        const canvas = draw(bitmap, fitWithin(bitmap.width, bitmap.height, side), createCanvas);
        for (const quality of QUALITIES) {
            const blob = await canvasToBlob(canvas, type, quality);
            if (!blob) return null;
            if (blob.size <= maxBytes) return blob;
        }
    }
    return null;
}

// The type the browser can make: WebP when it can (lighter), or JPEG. Safari
// gives a PNG when it cannot make a WebP, so the answer is checked.
async function outputType(createCanvas) {
    const canvas = createCanvas();
    canvas.width = 1;
    canvas.height = 1;
    const blob = await canvasToBlob(canvas, 'image/webp', 0.8);
    return blob?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
}

const defaultCreateCanvas = () => document.createElement('canvas');
// imageOrientation turns a phone photo as it was taken (EXIF)
const defaultCreateBitmap = (file) => createImageBitmap(file, { imageOrientation: 'from-image' });

// The photo and its small version of a chosen file: { photo, thumbnail } in
// base64 for the API, contentType, and the two as data: addresses (preview
// and large) to show them before sending. Throws a PhotoError.
export async function preparePhoto(file, { createBitmap = defaultCreateBitmap, createCanvas = defaultCreateCanvas } = {}) {
    if (!file || !SOURCE_TYPES.includes(file.type)) throw new PhotoError('not_image');
    if (file.size > SOURCE_MAX_BYTES) throw new PhotoError('too_heavy');

    let bitmap;
    try {
        bitmap = await createBitmap(file);
    } catch {
        throw new PhotoError('unreadable');
    }
    try {
        const type = await outputType(createCanvas);
        const photo = await smallest(bitmap, { sides: PHOTO_SIDES, maxBytes: PHOTO_MAX_BYTES, type, createCanvas });
        const thumbnail = await smallest(bitmap, { sides: THUMBNAIL_SIDES, maxBytes: THUMBNAIL_MAX_BYTES, type, createCanvas });
        if (!photo || !thumbnail) throw new PhotoError('too_large');

        const [large, preview] = await Promise.all([dataUrlOf(photo), dataUrlOf(thumbnail)]);
        return { photo: base64Of(large), thumbnail: base64Of(preview), contentType: type, preview, large };
    } finally {
        bitmap.close?.();
    }
}
