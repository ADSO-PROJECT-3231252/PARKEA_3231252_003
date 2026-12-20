import api from '../src/services/api';
import { removeZonePhoto, uploadZonePhoto } from '../src/services/zoneService';
import { getMyRequestPhoto } from '../src/services/zoneRequestService';
import { getZoneRequestPhoto } from '../src/services/adminService';

// HU-35 (#489): the requests of the photos, with the real services and a
// mock of the HTTP client, so no test calls the real API
jest.mock('../src/services/api', () => ({ __esModule: true, default: { get: jest.fn(), put: jest.fn(), delete: jest.fn() } }));

beforeEach(() => {
    jest.clearAllMocks();
});

describe('The photo of a zone (HU-35 AC-01)', () => {
    test('saving it sends PUT /zones/:id/photo with the photo and its small version, and nothing else', async () => {
        // Arrange
        const response = { data: { photoVersion: 1 } };
        api.put.mockResolvedValue(response);

        // Act
        const result = await uploadZonePhoto('zone-1', { photo: 'AAA', thumbnail: 'BBB', contentType: 'image/webp', preview: 'data:x', large: 'data:y' });

        // Assert
        expect(api.put).toHaveBeenCalledWith('/zones/zone-1/photo', { photo: 'AAA', thumbnail: 'BBB' });
        expect(result).toBe(response);
    });

    test('removing it sends DELETE /zones/:id/photo', async () => {
        // Arrange
        const response = { data: { photoVersion: null } };
        api.delete.mockResolvedValue(response);

        // Act
        const result = await removeZonePhoto('zone-1');

        // Assert
        expect(api.delete).toHaveBeenCalledWith('/zones/zone-1/photo');
        expect(result).toBe(response);
    });
});

describe('The photo of a request of the account (HU-35)', () => {
    test.each([
        ['thumbnail', '/zone-requests/r-1/photo/thumbnail'],
        ['photo', '/zone-requests/r-1/photo'],
    ])('the %s is read with the token, as a file, and given as a data: address', async (size, path) => {
        // Arrange
        api.get.mockResolvedValue({ data: new Blob(['hola'], { type: 'image/webp' }) });

        // Act
        const result = await getMyRequestPhoto('r-1', size);

        // Assert
        expect(api.get).toHaveBeenCalledWith(path, { responseType: 'blob', slowNotice: false });
        expect(result).toBe(`data:image/webp;base64,${btoa('hola')}`);
    });

    test('without a size it reads the small version', async () => {
        // Arrange
        api.get.mockResolvedValue({ data: new Blob(['x'], { type: 'image/webp' }) });

        // Act
        await getMyRequestPhoto('r-1');

        // Assert
        expect(api.get).toHaveBeenCalledWith('/zone-requests/r-1/photo/thumbnail', expect.anything());
    });

    test('an error of the API reaches the screen', async () => {
        // Arrange
        const error = new Error('Not found');
        api.get.mockRejectedValue(error);

        // Act / Assert
        await expect(getMyRequestPhoto('r-1')).rejects.toBe(error);
    });
});

describe('The photo of a request, for the super admin in "Solicitudes" (HU-35)', () => {
    test.each([
        ['thumbnail', '/admin/zone-requests/r-1/photo/thumbnail'],
        ['photo', '/admin/zone-requests/r-1/photo'],
    ])('the %s is read with the token, as a file, and given as a data: address', async (size, path) => {
        // Arrange
        api.get.mockResolvedValue({ data: new Blob(['hola'], { type: 'image/webp' }) });

        // Act
        const result = await getZoneRequestPhoto('r-1', size);

        // Assert
        expect(api.get).toHaveBeenCalledWith(path, { responseType: 'blob', slowNotice: false });
        expect(result).toBe(`data:image/webp;base64,${btoa('hola')}`);
    });

    test('without a size it reads the small version', async () => {
        // Arrange
        api.get.mockResolvedValue({ data: new Blob(['x'], { type: 'image/webp' }) });

        // Act
        await getZoneRequestPhoto('r-1');

        // Assert
        expect(api.get).toHaveBeenCalledWith('/admin/zone-requests/r-1/photo/thumbnail', expect.anything());
    });
});
