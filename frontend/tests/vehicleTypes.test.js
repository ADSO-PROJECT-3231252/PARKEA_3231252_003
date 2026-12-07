import { render } from '@testing-library/react';
import { Bike, Car, Motorbike, Truck } from 'lucide-react';
import {
    VEHICLE_TYPES,
    VEHICLE_TYPE_INFO,
    VEHICLE_TYPE_OPTIONS,
    VEHICLE_TYPE_LABELS,
    vehicleTypeLabel,
    vehicleTypePlural,
    vehicleTypeOptionLabel,
    spotText,
    spotLabel,
} from '../src/utils/vehicleTypes';
import MotocarroIcon from '../src/components/MotocarroIcon';
import VehicleTypeIcon from '../src/components/VehicleTypeIcon';

// HU-31: one place for the names of the vehicle types, used by every screen.
// #428: bicycles and motocarros, and the truck is called "Vehículo pesado".
describe('The vehicle types of PARKEA (HU-31, #428)', () => {
    test('are car, motorcycle, bicycle, tricycle and truck, in that order, as in the backend', () => {
        expect(VEHICLE_TYPES).toEqual(['car', 'motorcycle', 'bicycle', 'tricycle', 'truck']);
    });

    test.each([
        ['car', 'Carro', 'carros', 'Automóvil, campero, camioneta o van'],
        ['motorcycle', 'Moto', 'motos', 'Motocicleta'],
        ['bicycle', 'Bicicleta', 'bicicletas', 'Sin placa'],
        ['tricycle', 'Motocarro', 'motocarros', 'De tres ruedas, placa como 123ABC'],
        ['truck', 'Vehículo pesado', 'vehículos pesados', 'Camión, bus, buseta o volqueta'],
    ])('%s is "%s", "%s" in a sentence, with the help "%s"', (type, label, plural, help) => {
        expect(vehicleTypeLabel(type)).toBe(label);
        expect(vehicleTypePlural(type)).toBe(plural);
        expect(VEHICLE_TYPE_INFO[type].help).toBe(help);
    });

    test('"Camión" is the name of no type: it is only in the help of a heavy vehicle', () => {
        // Act
        const names = VEHICLE_TYPES.flatMap((type) => [vehicleTypeLabel(type), vehicleTypePlural(type)]);
        const helps = VEHICLE_TYPES.filter((type) => /\bcami[oó]n\b/i.test(VEHICLE_TYPE_INFO[type].help));

        // Assert
        expect(names.filter((name) => /\bcami[oó]n\b/i.test(name))).toEqual([]);
        expect(helps).toEqual(['truck']);
    });

    test('the select of a vehicle shows each name with its help, in the order of the types', () => {
        expect(VEHICLE_TYPE_OPTIONS).toEqual([
            { value: 'car', label: 'Carro - (Automóvil, campero, camioneta o van)' },
            { value: 'motorcycle', label: 'Moto - (Motocicleta)' },
            { value: 'bicycle', label: 'Bicicleta - (Sin placa)' },
            { value: 'tricycle', label: 'Motocarro - (De tres ruedas, placa como 123ABC)' },
            { value: 'truck', label: 'Vehículo pesado - (Camión, bus, buseta o volqueta)' },
        ]);
        expect(vehicleTypeOptionLabel('bicycle')).toBe('Bicicleta - (Sin placa)');
    });

    test('the names alone, as a lookup table', () => {
        expect(VEHICLE_TYPE_LABELS).toEqual({
            car: 'Carro',
            motorcycle: 'Moto',
            bicycle: 'Bicicleta',
            tricycle: 'Motocarro',
            truck: 'Vehículo pesado',
        });
    });

    test('a type that is not of PARKEA is shown as it comes', () => {
        expect(vehicleTypeLabel('quadricycle')).toBe('quadricycle');
        expect(vehicleTypePlural('quadricycle')).toBe('quadricycle');
    });
});

describe('The icons of the vehicle types (HU-31, #428)', () => {
    test.each([
        ['car', Car],
        ['motorcycle', Motorbike],
        ['bicycle', Bike],
        ['tricycle', MotocarroIcon],
        ['truck', Truck],
    ])('%s has its own icon', (type, icon) => {
        expect(VEHICLE_TYPE_INFO[type].icon).toBe(icon);
    });

    test('the motocarro icon is drawn like the lucide ones: 24 x 24, the color of the text, lines 2 px wide, hidden from screen readers', () => {
        // Act
        const { container } = render(<MotocarroIcon className="h-5 w-5" />);

        // Assert
        const svg = container.querySelector('svg');
        expect(svg).toHaveAttribute('width', '24');
        expect(svg).toHaveAttribute('height', '24');
        expect(svg).toHaveAttribute('viewBox', '0 0 24 24');
        expect(svg).toHaveAttribute('stroke', 'currentColor');
        expect(svg).toHaveAttribute('stroke-width', '2');
        expect(svg).toHaveAttribute('fill', 'none');
        expect(svg).toHaveAttribute('aria-hidden', 'true');
        expect(svg).toHaveClass('h-5', 'w-5');
    });

    test('it has three wheels: one in front, one at the back and the other one at the back that peeks out', () => {
        // Act
        const { container } = render(<MotocarroIcon />);

        // Assert
        expect(container.querySelectorAll('circle')).toHaveLength(2);
        expect(container.querySelector('path[d="M10.6 16.2a1.6 1.6 0 0 1 .3 2.6"]')).not.toBeNull();
    });

    test('VehicleTypeIcon draws it for a motocarro, with the size it is given', () => {
        // Act
        const { container } = render(<VehicleTypeIcon type="tricycle" className="h-7 w-7" />);

        // Assert
        expect(container.querySelector('svg')).toHaveClass('h-7', 'w-7');
        expect(container.querySelector('path[d="M10.6 16.2a1.6 1.6 0 0 1 .3 2.6"]')).not.toBeNull();
    });
});

// HU-31 AC-03: the spots are numbered per type, so a spot is always shown
// with its type
describe('The text of a spot (HU-31 AC-03)', () => {
    test.each([
        [3, 'motorcycle', '3 · Moto', 'Cupo 3 · Moto'],
        [12, 'car', '12 · Carro', 'Cupo 12 · Carro'],
        [1, 'truck', '1 · Vehículo pesado', 'Cupo 1 · Vehículo pesado'],
        [2, 'bicycle', '2 · Bicicleta', 'Cupo 2 · Bicicleta'],
        [5, 'tricycle', '5 · Motocarro', 'Cupo 5 · Motocarro'],
    ])('spot %s of %s is "%s", or "%s" alone', (number, type, text, label) => {
        expect(spotText(number, type)).toBe(text);
        expect(spotLabel(number, type)).toBe(label);
    });

    test('without its type, only its number', () => {
        expect(spotText(4, null)).toBe('4');
        expect(spotLabel(4, undefined)).toBe('Cupo 4');
    });

    test('without a number, a dash', () => {
        expect(spotText(null, 'car')).toBe('— · Carro');
        expect(spotLabel(undefined, null)).toBe('Cupo —');
    });
});
