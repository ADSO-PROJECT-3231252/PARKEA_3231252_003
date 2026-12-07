import { render } from '@testing-library/react';
import PlateText from '../src/components/PlateText';
import { NO_PLATE, plateText } from '../src/utils/vehicleIdentity';

// #428: the one helper that says what goes where the plate goes, so no screen
// checks the type of the vehicle by itself
describe('plateText (#428)', () => {
    test.each([
        [{ plate: 'ABC123', vehicleType: 'car' }, 'ABC123', 'a plate'],
        [{ plate: '123ABC', vehicleType: 'tricycle' }, '123ABC', 'a motocarro plate'],
        [{ plate: null, vehicleType: 'bicycle' }, 'Sin placa', 'a bicycle'],
        [{ plate: '', vehicleType: 'bicycle' }, 'Sin placa', 'an empty plate'],
        [null, '—', 'no vehicle'],
        [undefined, '—', 'no vehicle'],
    ])('%o is "%s" (%s)', (vehicle, text) => {
        expect(plateText(vehicle)).toBe(text);
    });

    test('says "Sin placa"', () => {
        expect(NO_PLATE).toBe('Sin placa');
    });
});

describe('PlateText (#428)', () => {
    test('a plate is in the font of the plates, with the classes of the screen', () => {
        // Act
        const { container } = render(<PlateText vehicle={{ plate: 'ABC123' }} className="text-label" />);

        // Assert
        expect(container.firstChild).toHaveTextContent('ABC123');
        expect(container.firstChild).toHaveClass('font-mono', 'text-label');
    });

    test('"Sin placa" is in normal text, since it is not a plate', () => {
        // Act
        const { container } = render(<PlateText vehicle={{ plate: null, vehicleType: 'bicycle' }} />);

        // Assert
        expect(container.firstChild).toHaveTextContent('Sin placa');
        expect(container.firstChild).toHaveClass('font-sans');
        expect(container.firstChild).not.toHaveClass('font-mono');
    });
});
