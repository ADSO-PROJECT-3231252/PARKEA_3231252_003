// #429: what the field of the brand says. The brand is chosen from the list
// of the type of the vehicle (GET /vehicles/brands?type=), so these texts
// depend on the type: a bicycle has no licencia de tránsito, and its list has
// "Ensamblada (sin marca)" for the ones without a brand.
import { brandByName, suggestBrands } from './brandRules';
import { normalizeVehicleText } from './vehicleRules';
import { MAX_LENGTH } from './vehicleFieldLimits';
import { REQUIRED_MESSAGE } from './validators';

const BICYCLE = 'bicycle';

// The example inside the field, a brand of the list of each type
export const BRAND_PLACEHOLDER = {
    car: 'Ejemplo: Mazda',
    motorcycle: 'Ejemplo: Yamaha',
    bicycle: 'Ejemplo: GW',
    tricycle: 'Ejemplo: Bajaj',
    truck: 'Ejemplo: Hino',
};

// Under the field, while there is no error
export function brandHint(vehicleType) {
    if (!vehicleType) return 'Primero elige el tipo de vehículo.';
    if (vehicleType === BICYCLE) return 'Escríbela y elígela de la lista. Si no tiene marca o es armada, elige Ensamblada (sin marca).';
    return 'Escríbela y elígela de la lista. Aparece en tu licencia de tránsito.';
}

// When what is typed starts no brand of the list
export function brandNotFound(vehicleType) {
    if (vehicleType === BICYCLE) return 'No encontramos esa marca. Si tu bicicleta no tiene marca o es armada, elige Ensamblada (sin marca).';
    return 'No encontramos esa marca. Revísala en tu licencia de tránsito, donde aparece tal como debe ir.';
}

// A text typed and not chosen from the list
export const BRAND_NOT_IN_LIST = 'Elige una marca de la lista.';

// The list did not arrive, or has not arrived yet, when the form is sent
export const BRAND_LIST_FAILED = 'Para elegir la marca, primero carga la lista con el botón Reintentar.';
export const BRAND_LIST_LOADING = 'Espera a que carguen las marcas y elige una.';

// Names joined as Spanish does: "A", "A o B", "A, B o C". Before a word that
// starts with the sound "o" ("Opel", "Honda"), "o" is written "u".
export function orList(names) {
    if (names.length <= 1) return names.join('');
    const last = names[names.length - 1];
    const or = /^h?o/i.test(last) ? 'u' : 'o';
    return `${names.slice(0, -1).join(', ')} ${or} ${last}`;
}

// The names of the list closest to what is typed, for "¿Quisiste decir…?". A
// text longer than any name of the lists (50 characters) gets none, as in the
// API, where the cost of comparing grows with the length of the text.
export function brandSuggestions(brands, text) {
    const typed = normalizeVehicleText(typeof text === 'string' ? text : '');
    if ([...typed].length > MAX_LENGTH.brand) return [];
    return suggestBrands(brands, typed);
}

// The brand of a form when it is sent. `list` is the answer of
// useVehicleBrands. It gives { name } with the name as the list writes it
// ("mazda" typed is the brand "Mazda", the same rule as the API), or { error }
// with the message of the field.
export function checkBrand(list, text, vehicleType) {
    const typed = normalizeVehicleText(typeof text === 'string' ? text : '');
    if (!typed) return { error: REQUIRED_MESSAGE };
    if (list.state === 'error') return { error: BRAND_LIST_FAILED };
    if (list.state !== 'done') return { error: BRAND_LIST_LOADING };

    const brand = brandByName(list.brands, typed);
    if (brand) return { name: brand.name };

    const suggestions = brandSuggestions(list.brands, typed);
    if (suggestions.length > 0) return { error: `${BRAND_NOT_IN_LIST} ¿Quisiste decir ${orList(suggestions)}?` };
    return { error: brandNotFound(vehicleType) };
}
