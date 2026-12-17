import { API_URL } from '../config';

// HU-35 (#489): the photo of a zone. The API keeps it with a small version
// for the lists, and each zone says the version of its photo (photoVersion,
// null without one), so the address is built without asking for the photo
// first. The version is in the address: a new photo has a new address, so
// the browser never shows an old one (AC-05).

// AC-02: what the screen says while the photo is chosen
export const PHOTO_HINT = 'Que no se vean personas ni placas.';

// The files the browser can open to make the photo. It always sends a JPEG
// or a WebP, whatever it opened.
export const PHOTO_INPUT_ACCEPT = 'image/jpeg,image/png,image/webp';

// The address of the photo of a zone (size 'photo') or of its small version
// ('thumbnail'), or null when the zone has no photo
export function zonePhotoUrl(zone, size = 'thumbnail') {
    const version = zone?.photoVersion;
    if (!zone?.id || !Number.isInteger(version) || version < 1) return null;
    const file = size === 'photo' ? 'photo' : 'photo/thumbnail';
    return `${API_URL}/zones/${encodeURIComponent(zone.id)}/${file}?v=${version}`;
}

// AC-03: the text of the photo for a screen reader
export const photoAlt = (name) => (name ? `Foto de ${name}` : 'Foto del parqueadero');
