import { act, fireEvent } from '@testing-library/react';

// #429: small lists of brands for the tests of the vehicle forms, in the
// shape of GET /vehicles/brands?type=. They are not the lists of the API, so
// these tests do not change when those do.
const brand = (name, ...aliases) => ({ name, aliases });
export const TEST_BRANDS = {
    car: [
        brand('Chevrolet', 'Chevy'),
        brand('Citroën'),
        brand('Kia'),
        brand('Mazda'),
        brand('Mercedes-Benz', 'Mercedes', 'Benz'),
        brand('Opel'),
        brand('Renault'),
        brand('Suzuki'),
        brand('Volkswagen', 'VW'),
    ],
    motorcycle: [brand('AKT'), brand('Honda'), brand('Suzuki'), brand('Yamaha')],
    bicycle: [brand('Ensamblada (sin marca)', 'Sin marca', 'Armada'), brand('GW'), brand('Specialized'), brand('Trek')],
    tricycle: [brand('Bajaj'), brand('Piaggio', 'Ape')],
    truck: [brand('Chevrolet', 'Chevy', 'GM'), brand('Hino')],
};

// The answer of getVehicleBrands for a type, for mockImplementation
export const answerBrands = (vehicleType) => Promise.resolve({ data: { vehicleType, brands: TEST_BRANDS[vehicleType] ?? [] } });

// Chooses the type of a vehicle form and waits for its list of brands
export async function chooseType(vehicleType) {
    fireEvent.change(document.getElementById('vehicleType'), { target: { value: vehicleType } });
    await act(async () => {});
}
