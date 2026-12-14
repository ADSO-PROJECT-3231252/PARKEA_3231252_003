// HU-35: the photo of a zone and the photo of a request are sent only by
// their own routes, as files, never inside a JSON answer
const { ZonePhoto, ZoneRequestPhoto } = require('../src/models');

const BYTES = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]);

describe('The photos as JSON (HU-35)', () => {
    test('the photo of a zone sends its version and its type, without the photo or the small version', () => {
        // Arrange
        const foto = ZonePhoto.build({ zoneId: 'zona-1', photo: BYTES, thumbnail: BYTES, contentType: 'image/jpeg', version: 2, updatedBy: 'cuenta-1' });

        // Act
        const json = foto.toJSON();

        // Assert
        expect(json).toMatchObject({ zoneId: 'zona-1', contentType: 'image/jpeg', version: 2, updatedBy: 'cuenta-1' });
        expect(json).not.toHaveProperty('photo');
        expect(json).not.toHaveProperty('thumbnail');
        expect(foto.photo).toBe(BYTES);
    });

    test('the photo of a request sends its type, without the photo or the small version', () => {
        // Arrange
        const foto = ZoneRequestPhoto.build({ requestId: 'solicitud-1', photo: BYTES, thumbnail: BYTES, contentType: 'image/webp' });

        // Act
        const json = foto.toJSON();

        // Assert
        expect(json).toMatchObject({ requestId: 'solicitud-1', contentType: 'image/webp' });
        expect(json).not.toHaveProperty('photo');
        expect(json).not.toHaveProperty('thumbnail');
    });
});
