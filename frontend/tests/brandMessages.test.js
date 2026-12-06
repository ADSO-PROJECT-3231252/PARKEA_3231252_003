import {
    BRAND_PLACEHOLDER,
    brandHint,
    brandNotFound,
    BRAND_NOT_IN_LIST,
    BRAND_LIST_FAILED,
    BRAND_LIST_LOADING,
    orList,
    brandSuggestions,
    checkBrand,
} from '../src/utils/brandMessages';
import { VEHICLE_TYPES } from '../src/utils/vehicleTypes';
import { TEST_BRANDS } from './helpers/vehicleBrands';

// #429: what the field of the brand says, for each type
const LICENCIA = 'No encontramos esa marca. Revísala en tu licencia de tránsito, donde aparece tal como debe ir.';
const NO_BRAND_BICYCLE = 'No encontramos esa marca. Si tu bicicleta no tiene marca o es armada, elige Ensamblada (sin marca).';
const done = (vehicleType) => ({ state: 'done', brands: TEST_BRANDS[vehicleType] });

describe('BRAND_PLACEHOLDER', () => {
    test('has an example for every type', () => {
        // Assert
        expect(Object.keys(BRAND_PLACEHOLDER)).toEqual(VEHICLE_TYPES);
    });
});

describe('brandHint', () => {
    test.each([
        ['', 'Primero elige el tipo de vehículo.'],
        [undefined, 'Primero elige el tipo de vehículo.'],
        ['car', 'Escríbela y elígela de la lista. Aparece en tu licencia de tránsito.'],
        ['tricycle', 'Escríbela y elígela de la lista. Aparece en tu licencia de tránsito.'],
        ['bicycle', 'Escríbela y elígela de la lista. Si no tiene marca o es armada, elige Ensamblada (sin marca).'],
    ])('for %p says %p', (vehicleType, text) => {
        // Act + Assert
        expect(brandHint(vehicleType)).toBe(text);
    });
});

describe('brandNotFound', () => {
    test.each(['car', 'motorcycle', 'tricycle', 'truck'])('a %s, which has a licencia de tránsito, is sent to check it there', (vehicleType) => {
        // Act + Assert
        expect(brandNotFound(vehicleType)).toBe(LICENCIA);
    });

    test('a bicycle, which has none, is told how to choose one without a brand', () => {
        // Act + Assert
        expect(brandNotFound('bicycle')).toBe(NO_BRAND_BICYCLE);
    });
});

describe('orList', () => {
    test.each([
        [[], ''],
        [['Suzuki'], 'Suzuki'],
        [['Suzuki', 'Subaru'], 'Suzuki o Subaru'],
        [['Mazda', 'Suzuki', 'Subaru'], 'Mazda, Suzuki o Subaru'],
        [['Apex', 'Opel'], 'Apex u Opel'],
        [['Apex', 'opel'], 'Apex u opel'],
        [['Acura', 'Honda'], 'Acura u Honda'],
        [['Hino', 'Hyundai'], 'Hino o Hyundai'],
        [['Opel', 'Apex'], 'Opel o Apex'],
    ])('%p is %p', (names, text) => {
        // Act + Assert
        expect(orList(names)).toBe(text);
    });
});

describe('brandSuggestions', () => {
    test('gives the closest names of the list', () => {
        // Act + Assert
        expect(brandSuggestions(TEST_BRANDS.car, 'Suzuqui')).toEqual(['Suzuki']);
        expect(brandSuggestions(TEST_BRANDS.car, '  chevy  ')).toEqual(['Chevrolet']);
    });

    test('a text of 50 characters still gets them, and one of 51 does not, like in the API', () => {
        // Arrange: "Chevrolet" and spaces, which count once normalized
        const fifty = `Chevrolet ${'a'.repeat(40)}`;
        const fiftyOne = `${fifty}a`;

        // Act + Assert
        expect([...fifty]).toHaveLength(50);
        expect(brandSuggestions(TEST_BRANDS.car, fifty)).toEqual(['Chevrolet']);
        expect(brandSuggestions(TEST_BRANDS.car, fiftyOne)).toEqual([]);
    });

    test('the length is counted after normalizing: 17 "ﬃ" are 51 letters', () => {
        // Act + Assert
        expect(brandSuggestions([{ name: 'ffi'.repeat(16), aliases: [] }], 'ﬃ'.repeat(16))).toEqual(['ffi'.repeat(16)]);
        expect(brandSuggestions([{ name: 'ffi'.repeat(17), aliases: [] }], 'ﬃ'.repeat(17))).toEqual([]);
    });

    test.each([[undefined], [null], [5]])('a value that is not text (%p) gets none', (value) => {
        // Act + Assert
        expect(brandSuggestions(TEST_BRANDS.car, value)).toEqual([]);
    });
});

describe('checkBrand', () => {
    test.each([
        ['Mazda', 'Mazda'],
        ['mazda', 'Mazda'],
        ['  MERCEDES   BENZ ', 'Mercedes-Benz'],
        ['Ｍａｚｄａ', 'Mazda'],
        ['﻿Mazda﻿', 'Mazda'],
        ['citroen', 'Citroën'],
    ])('%p is the brand %p of the list', (text, name) => {
        // Act + Assert
        expect(checkBrand(done('car'), text, 'car')).toEqual({ name });
    });

    test.each([[''], ['   '], [undefined], [null]])('%p is required', (text) => {
        // Act + Assert
        expect(checkBrand(done('car'), text, 'car')).toEqual({ error: 'Este campo es obligatorio.' });
    });

    test('an alias is not the name: it is marked, suggesting its brand', () => {
        // Act + Assert
        expect(checkBrand(done('car'), 'VW', 'car')).toEqual({ error: `${BRAND_NOT_IN_LIST} ¿Quisiste decir Volkswagen?` });
    });

    test('a misspelled brand is marked with the closest names', () => {
        // Act + Assert
        expect(checkBrand(done('car'), 'Suzuqui', 'car')).toEqual({ error: 'Elige una marca de la lista. ¿Quisiste decir Suzuki?' });
    });

    test('a text close to no brand says it was not found, as the type says it', () => {
        // Act + Assert
        expect(checkBrand(done('car'), 'Batimovil', 'car')).toEqual({ error: LICENCIA });
        expect(checkBrand(done('bicycle'), 'Batimovil', 'bicycle')).toEqual({ error: NO_BRAND_BICYCLE });
    });

    test('a text longer than any brand is not found, without suggestions', () => {
        // Act + Assert
        expect(checkBrand(done('car'), 'Mazda'.repeat(11), 'car')).toEqual({ error: LICENCIA });
    });

    test.each([
        [{ state: 'error', failure: true }, BRAND_LIST_FAILED],
        [{ state: 'loading' }, BRAND_LIST_LOADING],
        [{ state: 'idle' }, BRAND_LIST_LOADING],
    ])('a text when the list is %p says %p', (list, error) => {
        // Act + Assert
        expect(checkBrand(list, 'Mazda', 'car')).toEqual({ error });
    });

    test('the messages of the list', () => {
        // Assert
        expect(BRAND_NOT_IN_LIST).toBe('Elige una marca de la lista.');
        expect(BRAND_LIST_FAILED).toBe('Para elegir la marca, primero carga la lista con el botón Reintentar.');
        expect(BRAND_LIST_LOADING).toBe('Espera a que carguen las marcas y elige una.');
    });
});
