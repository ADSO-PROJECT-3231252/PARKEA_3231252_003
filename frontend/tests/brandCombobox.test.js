import { useState } from 'react';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BrandCombobox from '../src/components/BrandCombobox';
import { useVehicleBrands } from '../src/hooks/useVehicleBrands';
import { getVehicleBrands } from '../src/services/vehicleService';
import { VEHICLE_TYPES } from '../src/utils/vehicleTypes';
import { answerBrands, chooseType, TEST_BRANDS } from './helpers/vehicleBrands';

jest.mock('../src/services/vehicleService', () => ({ getVehicleBrands: jest.fn() }));

// #429: the brand of a new vehicle is chosen from the list of its type, in a
// combobox of ARIA 1.2 with a listbox. These tests use it in a small form,
// with a select of the type that empties the brand like Agregar vehículo;
// vehicleForms.test.js tests it in that screen.
const LICENCIA = 'No encontramos esa marca. Revísala en tu licencia de tránsito, donde aparece tal como debe ir.';
const NO_BRAND_BICYCLE = 'No encontramos esa marca. Si tu bicicleta no tiene marca o es armada, elige Ensamblada (sin marca).';
const CAR_HINT = 'Escríbela y elígela de la lista. Aparece en tu licencia de tránsito.';

const brandField = () => screen.getByRole('combobox', { name: /Marca/ });
const listbox = () => document.getElementById('brand-listbox');
const optionNames = () => within(listbox()).queryAllByRole('option').map((option) => option.textContent);
const activeOption = () => {
    const id = brandField().getAttribute('aria-activedescendant');
    return id ? document.getElementById(id) : null;
};
const status = () => document.querySelector('[role="status"].sr-only');
// The box that opens under the field, with the listbox and its messages
const popup = () => within(listbox().parentElement);
const errorOfBrand = () => document.getElementById('brand-error');
const fill = (id, value) => fireEvent.change(document.getElementById(id), { target: { value } });

const onChange = jest.fn();
const onSubmit = jest.fn();

// A form with the type and the brand: another type empties the brand
function Form({ error }) {
    const [vehicleType, setVehicleType] = useState('');
    const [brand, setBrand] = useState('');
    const list = useVehicleBrands(vehicleType);
    const handleSubmit = (e) => {
        e.preventDefault();
        onSubmit(brand);
    };
    return (
        <form onSubmit={handleSubmit}>
            <select id="vehicleType" aria-label="Tipo de vehículo" value={vehicleType} onChange={(e) => { setVehicleType(e.target.value); setBrand(''); }}>
                <option value="">Ninguno</option>
                {VEHICLE_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
            <BrandCombobox
                value={brand}
                onChange={(text, how) => { setBrand(text); onChange(text, how); }}
                vehicleType={vehicleType}
                list={list}
                error={error}
            />
            <button type="submit">Enviar</button>
        </form>
    );
}

const renderForm = (props = {}) => render(<Form {...props} />);

beforeEach(() => {
    onChange.mockReset();
    onSubmit.mockReset();
    getVehicleBrands.mockReset().mockImplementation(answerBrands);
});

describe('The brand field before a type is chosen', () => {
    test('is disabled, says to choose the type first and asks for no list', () => {
        // Act
        renderForm();

        // Assert
        expect(brandField()).toBeDisabled();
        expect(brandField()).toHaveAccessibleDescription('Primero elige el tipo de vehículo.');
        expect(getVehicleBrands).not.toHaveBeenCalled();
    });

    test('is a combobox of ARIA 1.2 that controls a listbox, and not a datalist', () => {
        // Act
        renderForm();

        // Assert
        expect(brandField()).toHaveAttribute('aria-autocomplete', 'list');
        expect(brandField()).toHaveAttribute('aria-expanded', 'false');
        expect(brandField()).toHaveAttribute('aria-controls', 'brand-listbox');
        expect(brandField()).toHaveAttribute('autocomplete', 'off');
        expect(brandField()).not.toHaveAttribute('list');
        expect(listbox()).toHaveAttribute('role', 'listbox');
        expect(document.querySelector('datalist')).toBeNull();
    });
});

describe('The list of the chosen type', () => {
    test('is asked for the type chosen, and the field is enabled with the help of that type', async () => {
        // Arrange
        renderForm();

        // Act
        await chooseType('car');

        // Assert
        expect(getVehicleBrands).toHaveBeenCalledTimes(1);
        expect(getVehicleBrands).toHaveBeenCalledWith('car', expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(brandField()).toBeEnabled();
        expect(brandField()).toHaveAccessibleDescription('Escríbela y elígela de la lista. Aparece en tu licencia de tránsito.');
        expect(brandField()).toHaveAttribute('placeholder', 'Ejemplo: Mazda');
    });

    test.each([
        ['motorcycle', 'Ejemplo: Yamaha'],
        ['bicycle', 'Ejemplo: GW'],
        ['tricycle', 'Ejemplo: Bajaj'],
        ['truck', 'Ejemplo: Hino'],
    ])('the example of a %s is a brand of its list (%s)', async (vehicleType, placeholder) => {
        // Arrange
        renderForm();

        // Act
        await chooseType(vehicleType);

        // Assert
        expect(brandField()).toHaveAttribute('placeholder', placeholder);
    });

    test('a bicycle has no licencia de tránsito: its help says how to choose one without a brand', async () => {
        // Arrange
        renderForm();

        // Act
        await chooseType('bicycle');

        // Assert
        expect(brandField()).toHaveAccessibleDescription('Escríbela y elígela de la lista. Si no tiene marca o es armada, elige Ensamblada (sin marca).');
    });

    test('Down opens the whole list of the type with the first brand marked, and the count is said', async () => {
        // Arrange
        renderForm();
        await chooseType('motorcycle');

        // Act
        brandField().focus();
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });

        // Assert
        expect(brandField()).toHaveAttribute('aria-expanded', 'true');
        expect(listbox()).toBeVisible();
        expect(listbox()).toHaveAccessibleName('Lista de marcas');
        // A box that scrolls must be able to take the focus (axe
        // scrollable-region-focusable), but not with Tab: the focus stays in
        // the field
        expect(listbox()).toHaveAttribute('tabindex', '-1');
        expect(optionNames()).toEqual(['AKT', 'Honda', 'Suzuki', 'Yamaha']);
        expect(activeOption()).toHaveTextContent('AKT');
        expect(activeOption()).toHaveAttribute('aria-selected', 'true');
        expect(status()).toHaveTextContent('4 marcas encontradas.');
        // The focus stays in the field, so the text can still be edited
        expect(brandField()).toHaveFocus();
    });

    test('another type shows its own list, and the help and the example of that type', async () => {
        // Arrange
        renderForm();
        await chooseType('car');
        fill('brand', 'maz');

        // Act: the form empties the brand
        await chooseType('truck');

        // Assert: what was typed for the car does not filter the trucks
        expect(brandField()).toHaveValue('');
        expect(brandField()).toHaveAttribute('placeholder', 'Ejemplo: Hino');
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });
        expect(optionNames()).toEqual(['Chevrolet', 'Hino']);
    });

    test('a list that arrives after the type changed is not shown: its request is cancelled', async () => {
        // Arrange: the list of cars does not arrive until its request is cancelled
        const signals = [];
        getVehicleBrands.mockImplementation((vehicleType, { signal }) => {
            signals.push(signal);
            return vehicleType === 'car' ? new Promise(() => {}) : answerBrands(vehicleType);
        });
        renderForm();
        await chooseType('car');

        // Act
        await chooseType('motorcycle');

        // Assert
        expect(signals[0].aborted).toBe(true);
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });
        expect(optionNames()).toEqual(['AKT', 'Honda', 'Suzuki', 'Yamaha']);
    });

    test('while the list is coming, the open list says that it is loading', async () => {
        // Arrange
        getVehicleBrands.mockImplementation(() => new Promise(() => {}));
        renderForm();
        await chooseType('car');

        // Act
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });

        // Assert
        expect(popup().getByText('Cargando las marcas…')).toBeVisible();
        // Only a message is shown: the listbox is not
        expect(brandField()).toHaveAttribute('aria-expanded', 'false');
        expect(screen.getByRole('button', { name: 'Mostrar las marcas' })).toHaveAttribute('aria-expanded', 'false');
        expect(status()).toHaveTextContent('Cargando las marcas…');
        expect(optionNames()).toEqual([]);
    });

    test('a list that does not arrive says so with a button to try again, which brings it', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValueOnce({ response: { data: { code: 'INTERNAL_ERROR' } } });
        renderForm();
        await chooseType('car');

        // Assert
        expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar las marcas. Intenta de nuevo.');
        expect(brandField()).toHaveAccessibleDescription('No pudimos cargar las marcas. Intenta de nuevo. Reintentar');

        // Act
        fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
        await act(async () => {});

        // Assert
        expect(getVehicleBrands).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });
        expect(optionNames()).toHaveLength(TEST_BRANDS.car.length);
    });

    test('Reintentar, which goes away as soon as the list is asked again, leaves the focus in the field', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValueOnce({ response: { data: { code: 'INTERNAL_ERROR' } } });
        const user = userEvent.setup();
        renderForm();
        await chooseType('car');

        // Act: a click takes the focus to the button
        await user.click(screen.getByRole('button', { name: 'Reintentar' }));

        // Assert: while the list comes, and once it arrived
        expect(brandField()).toHaveFocus();
        await act(async () => {});
        expect(brandField()).toHaveFocus();
    });

    test('without an answer of the API, it says that the server did not answer', async () => {
        // Arrange: no response, as without network
        getVehicleBrands.mockRejectedValueOnce(new Error('Network Error'));
        renderForm();

        // Act
        await chooseType('car');

        // Assert
        expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar las marcas. El servidor no respondió. Intenta de nuevo en unos segundos.');
    });

    test('an answer without a list is a list that did not arrive, not a list without brands', async () => {
        // Arrange
        getVehicleBrands.mockResolvedValueOnce({ data: { vehicleType: 'car' } });
        renderForm();

        // Act
        await chooseType('car');

        // Assert
        expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar las marcas. Intenta de nuevo.');
    });

    test('a list that failed is not asked again by going back to its type, only with the button', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValueOnce({ response: { data: { code: 'INTERNAL_ERROR' } } });
        renderForm();
        await chooseType('car');
        await chooseType('truck');

        // Act
        await chooseType('car');

        // Assert
        expect(getVehicleBrands.mock.calls.map(([type]) => type)).toEqual(['car', 'truck']);
        expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
    });
});

describe('Typing filters the list', () => {
    async function typeInBrand(vehicleType, text) {
        renderForm();
        await chooseType(vehicleType);
        fill('brand', text);
    }

    test.each([
        ['ma', ['Mazda']],
        ['MAZ', ['Mazda']],
        ['citroen', ['Citroën']],
        ['benz', ['Mercedes-Benz']],
        ['mercedes b', ['Mercedes-Benz']],
        ['vw', ['Volkswagen (VW)']],
        ['chev', ['Chevrolet']],
    ])('"%s" shows %p, ignoring capitals and accents, by the start of a word or of an alias', async (text, names) => {
        // Act
        await typeInBrand('car', text);

        // Assert
        expect(brandField()).toHaveAttribute('aria-expanded', 'true');
        expect(optionNames()).toEqual(names);
        expect(status()).toHaveTextContent('1 marca encontrada.');
    });

    test('typing opens the list without marking an option', async () => {
        // Act
        await typeInBrand('car', 'm');

        // Assert
        expect(optionNames()).toEqual(['Mazda', 'Mercedes-Benz']);
        expect(activeOption()).toBeNull();
        expect(brandField()).not.toHaveAttribute('aria-activedescendant');
        expect(status()).toHaveTextContent('2 marcas encontradas.');
    });

    test('a misspelled brand says that it was not found, where to check it, and suggests the closest one', async () => {
        // Act
        await typeInBrand('car', 'Suzuqui');

        // Assert
        expect(popup().getByText(LICENCIA)).toBeVisible();
        expect(optionNames()).toEqual(['¿Quisiste decir Suzuki?']);
        expect(status()).toHaveTextContent(`${LICENCIA} ¿Quisiste decir Suzuki?`);
    });

    test('a brand written with its model suggests the brand', async () => {
        // Act
        await typeInBrand('car', 'Chevrolet Spark');

        // Assert
        expect(optionNames()).toEqual(['¿Quisiste decir Chevrolet?']);
    });

    test('a text close to no brand only says that it was not found', async () => {
        // Act
        await typeInBrand('car', 'Batimovil');

        // Assert
        expect(popup().getByText(LICENCIA)).toBeVisible();
        expect(optionNames()).toEqual([]);
        expect(listbox()).not.toBeVisible();
        expect(brandField()).toHaveAttribute('aria-expanded', 'false');
        expect(status()).toHaveTextContent(LICENCIA);
    });

    test('for a bicycle, the text of a brand not found says how to choose one without a brand', async () => {
        // Act
        await typeInBrand('bicycle', 'Batimovil');

        // Assert
        expect(popup().getByText(NO_BRAND_BICYCLE)).toBeVisible();
        expect(screen.queryAllByText(LICENCIA)).toEqual([]);
    });

    test('a bicycle without a brand is found as "sin marca" or "armada"', async () => {
        // Act
        await typeInBrand('bicycle', 'armada');

        // Assert
        expect(optionNames()).toEqual(['Ensamblada (sin marca) (Armada)']);

        // Act
        fill('brand', 'sin');

        // Assert
        expect(optionNames()).toEqual(['Ensamblada (sin marca)']);
    });

    test('a very long text finds nothing and suggests nothing', async () => {
        // Act
        await typeInBrand('car', 'Mazda'.repeat(2000));

        // Assert
        expect(optionNames()).toEqual([]);
        expect(popup().getByText(LICENCIA)).toBeVisible();
    });
});

describe('The keys of the combobox', () => {
    async function openList(text) {
        renderForm();
        await chooseType('car');
        if (text) fill('brand', text);
        else fireEvent.keyDown(brandField(), { key: 'ArrowDown' });
    }

    test('Down and Up move through the options and go around at the ends', async () => {
        // Arrange: Chevrolet is marked
        await openList();

        // Act + Assert
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });
        expect(activeOption()).toHaveTextContent('Citroën');
        fireEvent.keyDown(brandField(), { key: 'ArrowUp' });
        fireEvent.keyDown(brandField(), { key: 'ArrowUp' });
        expect(activeOption()).toHaveTextContent('Volkswagen');
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });
        expect(activeOption()).toHaveTextContent('Chevrolet');
        // Only one option is marked
        expect(within(listbox()).getAllByRole('option', { selected: true })).toHaveLength(1);
    });

    test('Up on the closed list opens it with the last brand marked', async () => {
        // Arrange
        renderForm();
        await chooseType('car');

        // Act
        fireEvent.keyDown(brandField(), { key: 'ArrowUp' });

        // Assert
        expect(activeOption()).toHaveTextContent('Volkswagen');
    });

    test('Alt+Down opens the list without marking an option', async () => {
        // Arrange
        renderForm();
        await chooseType('car');

        // Act
        fireEvent.keyDown(brandField(), { key: 'ArrowDown', altKey: true });

        // Assert
        expect(brandField()).toHaveAttribute('aria-expanded', 'true');
        expect(activeOption()).toBeNull();
    });

    test('Enter chooses the marked brand, closes the list and does not send the form', async () => {
        // Arrange
        await openList('m');
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });

        // Act
        const enter = fireEvent.keyDown(brandField(), { key: 'Enter' });

        // Assert: preventDefault keeps the form from being sent
        expect(enter).toBe(false);
        expect(brandField()).toHaveValue('Mazda');
        expect(brandField()).toHaveAttribute('aria-expanded', 'false');
        expect(brandField()).not.toHaveAttribute('aria-activedescendant');
        expect(onChange).toHaveBeenLastCalledWith('Mazda', { chosen: true });
    });

    test('Enter without a marked brand closes the list and lets the form be sent', async () => {
        // Arrange
        await openList('m');

        // Act
        const enter = fireEvent.keyDown(brandField(), { key: 'Enter' });

        // Assert
        expect(enter).toBe(true);
        expect(brandField()).toHaveAttribute('aria-expanded', 'false');
    });

    test('with the keys alone, a brand is chosen with Enter and a second Enter sends the form', async () => {
        // Arrange
        const user = userEvent.setup();
        renderForm();
        await chooseType('car');

        // Act: the type, then the brand
        await user.tab();
        await user.tab();
        await user.keyboard('benz{ArrowDown}{Enter}');

        // Assert
        expect(onSubmit).not.toHaveBeenCalled();
        expect(brandField()).toHaveFocus();

        // Act
        await user.keyboard('{Enter}');

        // Assert
        expect(onSubmit).toHaveBeenCalledWith('Mercedes-Benz');
    });

    test('Escape closes the list and keeps the text; a second Escape empties the field', async () => {
        // Arrange
        await openList('maz');

        // Act
        fireEvent.keyDown(brandField(), { key: 'Escape' });

        // Assert
        expect(brandField()).toHaveAttribute('aria-expanded', 'false');
        expect(brandField()).toHaveValue('maz');
        expect(status()).toHaveTextContent('');

        // Act
        fireEvent.keyDown(brandField(), { key: 'Escape' });

        // Assert
        expect(brandField()).toHaveValue('');
    });

    test.each(['Home', 'End', 'ArrowLeft', 'ArrowRight'])('%s moves in the text, so no option stays marked', async (key) => {
        // Arrange
        await openList('m');
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });

        // Act
        fireEvent.keyDown(brandField(), { key });

        // Assert
        expect(activeOption()).toBeNull();
        expect(brandField()).toHaveAttribute('aria-expanded', 'true');
    });

    test('the chosen brand has a check in the list, and only that one', async () => {
        // Arrange
        await openList('kia');
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });
        fireEvent.keyDown(brandField(), { key: 'Enter' });

        // Act
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });

        // Assert
        const withCheck = within(listbox()).getAllByRole('option').filter((option) => option.querySelector('svg'));
        expect(withCheck.map((option) => option.textContent)).toEqual(['Kia']);
        expect(withCheck[0].querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    });

    test('the list opens from its start, wherever it was scrolled the last time', async () => {
        // Arrange: jsdom does not scroll, so the scroll is a value the test sets
        await openList();
        let scrollTop = 0;
        Object.defineProperty(listbox(), 'scrollTop', { get: () => scrollTop, set: (value) => { scrollTop = value; }, configurable: true });
        scrollTop = 600;
        fireEvent.keyDown(brandField(), { key: 'Escape' });

        // Act
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });

        // Assert
        expect(scrollTop).toBe(0);
    });

    test('opened again after choosing, the list shows every brand with the chosen one marked', async () => {
        // Arrange
        await openList('vw');
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });
        fireEvent.keyDown(brandField(), { key: 'Enter' });

        // Act
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });

        // Assert
        expect(optionNames()).toHaveLength(TEST_BRANDS.car.length);
        expect(activeOption()).toHaveTextContent('Volkswagen');
    });

    test('the suggestion is chosen with the keys too', async () => {
        // Arrange
        await openList('Suzuqui');

        // Act
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });
        fireEvent.keyDown(brandField(), { key: 'Enter' });

        // Assert
        expect(brandField()).toHaveValue('Suzuki');
    });
});

describe('The mouse and the button of the arrow', () => {
    test('a click on a brand chooses it and keeps the focus in the field', async () => {
        // Arrange
        renderForm();
        await chooseType('car');
        brandField().focus();
        fill('brand', 'm');

        // Act: the press of the mouse does not take the focus out of the field
        const press = fireEvent.mouseDown(screen.getByRole('option', { name: 'Mercedes-Benz' }));
        fireEvent.click(screen.getByRole('option', { name: 'Mercedes-Benz' }));

        // Assert
        expect(press).toBe(false);
        expect(brandField()).toHaveValue('Mercedes-Benz');
        expect(brandField()).toHaveFocus();
        expect(brandField()).toHaveAttribute('aria-expanded', 'false');
    });

    test('a click in the field opens the list', async () => {
        // Arrange
        renderForm();
        await chooseType('car');

        // Act
        fireEvent.click(brandField());

        // Assert
        expect(brandField()).toHaveAttribute('aria-expanded', 'true');
        expect(optionNames()).toHaveLength(TEST_BRANDS.car.length);
    });

    test('with a brand chosen, a click in the field or on the arrow opens the whole list with that brand marked', async () => {
        // Arrange
        renderForm();
        await chooseType('car');
        fill('brand', 'kia');
        fireEvent.blur(brandField());

        // Act
        fireEvent.click(brandField());

        // Assert
        expect(optionNames()).toHaveLength(TEST_BRANDS.car.length);
        expect(activeOption()).toHaveTextContent('Kia');

        // Act
        fireEvent.keyDown(brandField(), { key: 'Escape' });
        fireEvent.click(screen.getByRole('button', { name: 'Mostrar las marcas' }));

        // Assert
        expect(activeOption()).toHaveTextContent('Kia');
    });

    test('the button of the arrow opens and closes the list, is not reached with Tab and puts the focus in the field', async () => {
        // Arrange
        renderForm();
        await chooseType('car');
        const button = screen.getByRole('button', { name: 'Mostrar las marcas' });

        // Act
        fireEvent.click(button);

        // Assert
        expect(button).toHaveAttribute('tabindex', '-1');
        expect(button).toHaveAttribute('aria-expanded', 'true');
        expect(brandField()).toHaveAttribute('aria-expanded', 'true');
        expect(brandField()).toHaveFocus();

        // Act
        fireEvent.click(button);

        // Assert
        expect(brandField()).toHaveAttribute('aria-expanded', 'false');
    });

    test('on a narrow screen the list also takes the width of the icon of the row, so long brands fit with large text', async () => {
        // Arrange
        renderForm();
        await chooseType('car');

        // Act
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });

        // Assert: below 26rem it starts 3.5rem to the left (the icon of 2.5rem
        // and the gap of 1rem of FieldRow), and from 26rem it is as wide as the field
        expect(listbox().parentElement).toHaveClass('left-0', 'right-0', 'max-[26rem]:-left-14');
    });

    test('the button of the arrow is disabled before a type is chosen', () => {
        // Act
        renderForm();

        // Assert
        expect(screen.getByRole('button', { name: 'Mostrar las marcas' })).toBeDisabled();
    });

    test('leaving the field closes the list', async () => {
        // Arrange
        renderForm();
        await chooseType('car');
        fill('brand', 'm');

        // Act
        fireEvent.blur(brandField());

        // Assert
        expect(brandField()).toHaveAttribute('aria-expanded', 'false');
        expect(brandField()).toHaveValue('m');
    });

    test('a brand written with other capitals, accents or spaces is shown as the list writes it on leaving the field', async () => {
        // Arrange
        renderForm();
        await chooseType('car');
        fill('brand', 'mercedes benz');

        // Act
        fireEvent.blur(brandField());

        // Assert
        expect(brandField()).toHaveValue('Mercedes-Benz');
    });

    test('an alias is not changed on leaving the field: "VW" is not the name of the brand', async () => {
        // Arrange
        renderForm();
        await chooseType('car');
        fill('brand', 'VW');

        // Act
        fireEvent.blur(brandField());

        // Assert
        expect(brandField()).toHaveValue('VW');
    });
});

describe('The error of the field and what the form is told', () => {
    test('typing tells the text, and choosing or leaving with a brand of the list tells that it was chosen', async () => {
        // Arrange
        renderForm();
        await chooseType('car');

        // Act + Assert
        fill('brand', 'kia');
        expect(onChange).toHaveBeenLastCalledWith('kia', { chosen: false });
        fireEvent.blur(brandField());
        expect(onChange).toHaveBeenLastCalledWith('Kia', { chosen: true });
        fill('brand', 'Kiaa');
        fireEvent.blur(brandField());
        expect(onChange).toHaveBeenLastCalledWith('Kiaa', { chosen: false });
        fireEvent.keyDown(brandField(), { key: 'Escape' });
        expect(onChange).toHaveBeenLastCalledWith('', { chosen: false });
    });

    test('with an error, the field is marked and the screen reader reads the error instead of the help', async () => {
        // Act
        renderForm({ error: 'Elige una marca de la lista.' });
        await chooseType('car');

        // Assert
        expect(brandField()).toHaveAttribute('aria-invalid', 'true');
        expect(errorOfBrand()).toHaveAttribute('role', 'alert');
        expect(brandField()).toHaveAttribute('aria-describedby', 'brand-error');
        expect(brandField()).toHaveAccessibleDescription('Elige una marca de la lista.');
        expect(screen.queryByText(CAR_HINT)).toBeNull();
    });

    test('without an error, the help is the description and the field is not marked', async () => {
        // Act
        renderForm();
        await chooseType('car');

        // Assert
        expect(brandField()).toHaveAttribute('aria-invalid', 'false');
        expect(brandField()).toHaveAttribute('aria-describedby', 'brand-hint');
        expect(errorOfBrand()).toBeNull();
    });

    test('with an error and the list not loaded, the error and the way to load it are both read', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValue({ response: { data: { code: 'INTERNAL_ERROR' } } });

        // Act
        renderForm({ error: 'Para elegir la marca, primero carga la lista con el botón Reintentar.' });
        await chooseType('car');

        // Assert
        expect(brandField()).toHaveAttribute('aria-describedby', 'brand-error brand-hint');
        expect(brandField()).toHaveAccessibleDescription(
            'Para elegir la marca, primero carga la lista con el botón Reintentar. No pudimos cargar las marcas. Intenta de nuevo. Reintentar',
        );
    });

    test('with the list not loaded, the keys do not open an empty list', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValue({ response: { data: { code: 'INTERNAL_ERROR' } } });
        renderForm();
        await chooseType('car');

        // Act
        fireEvent.keyDown(brandField(), { key: 'ArrowDown' });
        fill('brand', 'maz');

        // Assert
        expect(brandField()).toHaveAttribute('aria-expanded', 'false');
        expect(status()).toHaveTextContent('');
    });
});
