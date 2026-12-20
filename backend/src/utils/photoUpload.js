// HU-35 (#489): the photo of a zone and its small version, as the browser
// sends them. The browser makes them smaller first (at most 1280 px, JPEG or
// WebP) and sends both in base64 in the JSON body. The API trusts neither the
// name nor the type the browser says: the type is the one of the first bytes
// of the file, and the size is the one of the file itself.

const KB = 1024;
const PHOTO_MAX_BYTES = 400 * KB;
const THUMBNAIL_MAX_BYTES = 40 * KB;
// The routes that take a photo read a body of up to 700 kB (app.js): the two
// files at their limit in base64 (4 characters for every 3 bytes) are about
// 587 kB, and the rest of a request (HU-33) fits in what is left. Every other
// route keeps the 100 kB of express.json().
const PHOTO_BODY_LIMIT = '700kb';

const FIELDS = [
    { path: 'photo', maxBytes: PHOTO_MAX_BYTES },
    { path: 'thumbnail', maxBytes: THUMBNAIL_MAX_BYTES },
];

// The first chunk of a WebP file says how it is compressed
const WEBP_CHUNKS = ['VP8 ', 'VP8L', 'VP8X'];

// The type of a file by its first bytes: image/jpeg, image/webp, or null for
// anything else (a PNG, an HTML page or a text renamed to .jpg)
function photoTypeOf(bytes) {
    // A file shorter than these bytes gives fewer of them, and is not either
    if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
        return 'image/jpeg';
    }
    if (bytes.toString('latin1', 0, 4) === 'RIFF'
        && bytes.toString('latin1', 8, 12) === 'WEBP'
        && WEBP_CHUNKS.includes(bytes.toString('latin1', 12, 16))) {
        return 'image/webp';
    }
    return null;
}

// The bytes of a text in base64, or null when it is not exactly base64: Node
// skips the characters it does not know (a "data:image/jpeg;base64," before
// it, line breaks, the - and _ of base64url), so a text that does not give
// itself back is refused
function bytesOfBase64(text) {
    const bytes = Buffer.from(text, 'base64');
    return bytes.toString('base64') === text ? bytes : null;
}

// The most characters of a file of `maxBytes` in base64. A longer text is
// refused before decoding it.
const base64Length = (maxBytes) => Math.ceil(maxBytes / 3) * 4;

// One of the two files, or the error of its field
function fileOf(value, { path, maxBytes }) {
    if (typeof value !== 'string') {
        return { error: { path, msg: `${path} must be the file in base64` } };
    }
    if (value.length > base64Length(maxBytes)) {
        return { error: { path, msg: `${path} must be at most ${maxBytes / KB} KB` } };
    }
    const bytes = bytesOfBase64(value);
    if (!bytes) {
        return { error: { path, msg: `${path} must be the file in base64` } };
    }
    if (bytes.length > maxBytes) {
        return { error: { path, msg: `${path} must be at most ${maxBytes / KB} KB` } };
    }
    const contentType = photoTypeOf(bytes);
    if (!contentType) {
        return { error: { path, msg: `${path} must be a JPEG or WebP image` } };
    }
    return { bytes, contentType };
}

const sent = (value) => value !== undefined && value !== null;

// The photo and the small version of a body: { photo, thumbnail, contentType }
// with their bytes, null when the body has neither and `required` is false
// (a request can be sent without a photo), or the errors of their fields,
// with the shape of express-validator. They come together: one without the
// other is an error.
function photoOf(body, { required = true } = {}) {
    if (!required && !sent(body.photo) && !sent(body.thumbnail)) {
        return { value: null };
    }

    const errors = [];
    const files = {};
    for (const field of FIELDS) {
        if (!sent(body[field.path])) {
            errors.push({ path: field.path, msg: `${field.path} is required` });
            continue;
        }
        const file = fileOf(body[field.path], field);
        if (file.error) errors.push(file.error);
        else files[field.path] = file;
    }
    if (files.photo && files.thumbnail && files.photo.contentType !== files.thumbnail.contentType) {
        errors.push({ path: 'thumbnail', msg: 'thumbnail must be the same type as photo' });
    }
    if (errors.length > 0) {
        return { errors };
    }
    return { value: { photo: files.photo.bytes, thumbnail: files.thumbnail.bytes, contentType: files.photo.contentType } };
}

module.exports = { PHOTO_MAX_BYTES, THUMBNAIL_MAX_BYTES, PHOTO_BODY_LIMIT, photoTypeOf, bytesOfBase64, photoOf };
