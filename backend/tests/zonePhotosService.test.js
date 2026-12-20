// HU-35: the version of the photo of each zone, as the API sends it
// (services/zonePhotos.js). The query is replaced by a spy; it runs on MySQL
// in tests/integration/zonePhotos.test.js.
const { Op } = require('sequelize');
const { Zona, ZonePhoto } = require('../src/models');
const { withPhotoVersions } = require('../src/services/zonePhotos');

const CENTRO = '22222222-2222-4222-8222-222222222222';
const NORTE = '55555555-5555-4555-8555-555555555555';
const TRANSACTION = { id: 'zone-reads' };

afterEach(() => {
    jest.restoreAllMocks();
});

describe('The version of the photo of each zone (HU-35)', () => {
    test('a zone with a photo gets its version, and one without a photo gets null, with one query that reads no photo', async () => {
        // Arrange
        const findAll = jest.spyOn(ZonePhoto, 'findAll').mockResolvedValue([ZonePhoto.build({ zoneId: NORTE, version: 4 })]);
        const zonas = [Zona.build({ id: CENTRO, name: 'Centro' }), Zona.build({ id: NORTE, name: 'Norte' })];

        // Act
        const result = await withPhotoVersions(zonas, { transaction: TRANSACTION });

        // Assert
        expect(result).toBe(zonas);
        expect(zonas.map((zona) => zona.toJSON().photoVersion)).toEqual([null, 4]);
        expect(findAll).toHaveBeenCalledTimes(1);
        expect(findAll).toHaveBeenCalledWith({
            where: { zoneId: [CENTRO, NORTE], contentType: { [Op.ne]: null } },
            attributes: ['zoneId', 'version'],
            transaction: TRANSACTION,
        });
    });

    test('without zones it does not ask the database', async () => {
        // Arrange
        const findAll = jest.spyOn(ZonePhoto, 'findAll');

        // Act and assert
        expect(await withPhotoVersions([])).toEqual([]);
        expect(findAll).not.toHaveBeenCalled();
    });
});
