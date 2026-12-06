const { VEHICLE_BRANDS, brandsOf } = require('../src/constants/vehicleBrands');
const { VEHICLE_TYPES } = require('../src/constants/vehicleTypes');
const { brandKey, brandByName, suggestBrands } = require('../src/utils/brandRules');
const { normalizeVehicleText } = require('../src/utils/vehicleRules');

// #429: the brand lists of constants/vehicleBrands.js
const names = (vehicleType) => brandsOf(vehicleType).map((brand) => brand.name);

describe('The brand lists (#429)', () => {
    test('there is one list for each vehicle type, and nothing else', () => {
        // Act + Assert
        expect(Object.keys(VEHICLE_BRANDS)).toEqual([...VEHICLE_TYPES]);
        for (const vehicleType of VEHICLE_TYPES) {
            expect(brandsOf(vehicleType).length).toBeGreaterThan(0);
        }
    });

    test.each(VEHICLE_TYPES)('the list of %s is in alphabetical order', (vehicleType) => {
        // Arrange
        const sorted = [...names(vehicleType)].sort((a, b) => a.localeCompare(b, 'es'));

        // Act + Assert
        expect(names(vehicleType)).toEqual(sorted);
    });

    test.each(VEHICLE_TYPES)('in the list of %s no two names or aliases are the same brand written otherwise', (vehicleType) => {
        // Arrange: the key of every name and alias, with the brand it belongs to
        const owners = new Map();
        const repeated = [];
        for (const { name, aliases } of brandsOf(vehicleType)) {
            for (const written of new Set([name, ...aliases].map(brandKey))) {
                if (owners.has(written)) repeated.push(`${written} (${owners.get(written)} and ${name})`);
                owners.set(written, name);
            }
        }

        // Act + Assert
        expect(repeated).toEqual([]);
    });

    test.each(VEHICLE_TYPES)('every name of %s is saved as it is written: normalized, without extra spaces, at most 50 characters', (vehicleType) => {
        // Act + Assert: the column vehicles.brand is VARCHAR(50), and a
        // registration saves the name after normalizeVehicleText
        for (const { name, aliases } of brandsOf(vehicleType)) {
            expect(normalizeVehicleText(name)).toBe(name);
            expect(name.length).toBeLessThanOrEqual(50);
            for (const alias of aliases) {
                expect(normalizeVehicleText(alias)).toBe(alias);
                expect(brandKey(alias)).not.toBe(brandKey(name));
            }
        }
    });

    test('each name keeps the spelling of its maker', () => {
        // Act + Assert
        expect(names('car')).toEqual(expect.arrayContaining(['BMW', 'BYD', 'Mercedes-Benz', 'Citroën', 'Škoda', 'MINI', 'SEAT', 'RAM']));
        expect(names('motorcycle')).toEqual(expect.arrayContaining(['KTM', 'AKT', 'Royal Enfield', 'Harley-Davidson', 'CFMoto', 'TVS']));
        expect(names('tricycle')).toEqual(expect.arrayContaining(['AKT', 'Bajaj', 'TVS', 'Piaggio']));
    });

    test.each([
        ['car', 'VW', 'Volkswagen'],
        ['car', 'Chevy', 'Chevrolet'],
        ['car', 'Range Rover', 'Land Rover'],
        ['car', 'GWM', 'Great Wall'],
        ['motorcycle', 'Harley', 'Harley-Davidson'],
        ['motorcycle', 'AKT-SYM', 'SYM'],
        ['bicycle', 'Sin marca', 'Ensamblada (sin marca)'],
        ['truck', 'Howo', 'Sinotruk'],
        ['truck', 'VW', 'Volkswagen'],
    ])('in the list of %s the alias %p is %p', (vehicleType, alias, name) => {
        // Act + Assert
        expect(suggestBrands(brandsOf(vehicleType), alias)).toEqual([name]);
    });

    test.each([
        ['motorcycle', 'moto', ['Moto Guzzi', 'BMW', 'UM']],
        ['car', 'cha', ['Chana', 'Changan']],
        ['car', 'Mersedez Bens', ['Mercedes-Benz']],
        ['car', 'Chevrolet Spark', ['Chevrolet']],
        ['car', 'au', []],
    ])('in the list of %s, %p suggests %p', (vehicleType, text, suggested) => {
        // Act + Assert
        expect(suggestBrands(brandsOf(vehicleType), text)).toEqual(suggested);
    });

    test('the bicycle list has "Ensamblada (sin marca)", for a bicycle built from parts', () => {
        // Act + Assert
        expect(names('bicycle')).toContain('Ensamblada (sin marca)');
    });

    // The brands of the bulletins of FENALCO and ANDI with RUNT data of 2026,
    // as the bulletins write them: every one is a name of its list
    test.each([
        ['car', ['KIA', 'RENAULT', 'TOYOTA', 'CHEVROLET', 'SUZUKI', 'MAZDA', 'NISSAN', 'HYUNDAI', 'VOLKSWAGEN', 'BYD', 'CHERY', 'TESLA', 'FORD', 'FOTON', 'MERCEDES BENZ', 'GREAT WALL', 'MG', 'CITROEN', 'GEELY', 'DEEPAL', 'DONGFENG', 'JAC', 'BMW']],
        ['motorcycle', ['Bajaj', 'Suzuki', 'Honda', 'AKT', 'Yamaha', 'TVS', 'Hero', 'Victory', 'Vento', 'SYM', 'Ceronte', 'Bera', 'Fratelli', 'Royal Enfield', 'KTM', 'Vaisand', 'CFMoto', 'Kymco', 'Kameyo']],
        ['truck', ['Foton', 'Chevrolet', 'JAC', 'Dongfeng', 'Kenworth', 'Sinotruk', 'Forland', 'International', 'JMC', 'Mercedes Benz', 'FAW', 'Shacman', 'Volkswagen', 'Daewoo', 'Freightliner', 'Scania']],
    ])('the brands of the 2026 bulletins of %s are in its list', (vehicleType, bulletin) => {
        // Act
        const missing = bulletin.filter((written) => !brandByName(brandsOf(vehicleType), written));

        // Assert
        expect(missing).toEqual([]);
    });

    test.each([['boat'], [''], [undefined], ['__proto__'], ['toString'], ['constructor']])('a type that does not exist (%p) has no list', (vehicleType) => {
        // Act + Assert
        expect(brandsOf(vehicleType)).toEqual([]);
    });

    test('the lists cannot be changed by the code that reads them', () => {
        // Act + Assert
        expect(Object.isFrozen(VEHICLE_BRANDS)).toBe(true);
        for (const vehicleType of VEHICLE_TYPES) {
            expect(Object.isFrozen(brandsOf(vehicleType))).toBe(true);
            expect(Object.isFrozen(brandsOf(vehicleType)[0])).toBe(true);
            expect(Object.isFrozen(brandsOf(vehicleType)[0].aliases)).toBe(true);
        }
    });
});
