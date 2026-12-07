import { act, render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import RegisterVehicle from '../src/pages/RegisterVehicle';
import EditVehicle from '../src/pages/EditVehicle';
import { createVehicle, getVehicle, getVehicleBrands, updateVehicle } from '../src/services/vehicleService';
import { VEHICLE_TEXT_RULE_MESSAGE } from '../src/utils/vehicleRules';
import { answerBrands, chooseType, TEST_BRANDS } from './helpers/vehicleBrands';

// The screens do not call the real API
jest.mock('../src/services/vehicleService', () => ({
    createVehicle: jest.fn(),
    getVehicle: jest.fn(),
    getVehicleBrands: jest.fn(),
    updateVehicle: jest.fn(),
}));

beforeEach(() => {
    getVehicleBrands.mockReset().mockImplementation(answerBrands);
});

const REQUIRED = 'Este campo es obligatorio.';
const field = (id) => document.getElementById(id);
const errorOf = (id) => document.getElementById(`${id}-error`);
const fill = (id, value) => fireEvent.change(field(id), { target: { value } });

// A rejection of the server for the fields it names, like express-validator sends it
const serverRejects = (...paths) => ({
    response: { data: { code: 'VALIDATION_ERROR', errors: paths.map((path) => ({ path, msg: 'x' })) } },
});

// Pastes a text over the value of a field
async function pasteInto(user, id, value) {
    await user.clear(field(id));
    await user.click(field(id));
    await user.paste(value);
}

// Real texts as long as the limit of each field once normalized, with more
// code units than that: a letter written with two code units, and accents
// written apart (as some phones and computers paste them)
const longRealValues = (limit) => [
    ['letters written with two code units each', '\u{20BB7}'.repeat(limit), '\u{20BB7}'.repeat(limit)],
    ['letters, 10 of them with the accent written apart', `${'e\u0301'.repeat(10)}${'a'.repeat(limit - 10)}`, `${'\u00E9'.repeat(10)}${'a'.repeat(limit - 10)}`],
];
// #429: the brand is chosen from a list (brandCombobox.test.js), so only the
// model and the color have these rules
const FIELD_LIMITS = [['model', 50], ['color', 30]];
const LONG_REAL_VALUES = FIELD_LIMITS
    .flatMap(([id, limit]) => longRealValues(limit).map(([label, pasted, sent]) => [id, limit, label, pasted, sent]));

// The values the rules reject in the tests: a symbol, two symbols that NFKC
// would write as letters, a letter drawn as nothing and a text without a letter
const REJECTED = [
    ['model', 'Spark <b>', 'angle brackets'],
    ['model', '\u24C2', 'a circled letter, which NFKC would write as M'],
    ['color', 'Gris\u2122', 'a trade mark sign, which NFKC would write as TM'],
    ['color', '\u3164', 'a Hangul filler, drawn as nothing'],
    ['model', '...', 'only periods'],
];

describe('Register a vehicle: brand, model and color (#234)', () => {
    // pasted: fields filled by pasting, as a person would, so the browser
    // limits of the field apply
    async function submitWith(overrides = {}, pasted = {}) {
        const user = userEvent.setup();
        render(<MemoryRouter initialEntries={['/vehicles/new']}>
            <Routes>
                <Route path="/vehicles/new" element={<RegisterVehicle />} />
                <Route path="/vehicles" element={<p>Mis vehículos</p>} />
            </Routes>
        </MemoryRouter>);
        const values = { plate: 'ABC123', brand: 'Mazda', model: '3', color: 'Rojo', ...overrides };
        await chooseType('car');
        for (const [id, value] of Object.entries(values)) fill(id, value);
        for (const [id, value] of Object.entries(pasted)) await pasteInto(user, id, value);
        await user.click(screen.getByRole('button', { name: 'Registrar vehículo' }));
    }

    beforeEach(() => {
        createVehicle.mockReset().mockResolvedValue({ data: {} });
    });

    test.each(REJECTED)('the %s "%s" (%s) is marked on its own field and nothing is sent', async (name, value) => {
        // Act
        await submitWith({ [name]: value });

        // Assert
        expect(errorOf(name)).toHaveTextContent(VEHICLE_TEXT_RULE_MESSAGE[name]);
        expect(field(name)).toHaveAttribute('aria-invalid', 'true');
        for (const other of ['brand', 'model', 'color'].filter((id) => id !== name)) {
            expect(errorOf(other)).toBeNull();
        }
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a brand with only spaces still says that the field is required', async () => {
        // Act
        await submitWith({ brand: '   ' });

        // Assert
        expect(errorOf('brand')).toHaveTextContent(REQUIRED);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test.each(FIELD_LIMITS)('a %s of one letter more than its limit (%i) is marked with that limit and nothing is sent', async (id, limit) => {
        // Act
        await submitWith({ [id]: 'a'.repeat(limit + 1) });

        // Assert
        expect(errorOf(id)).toHaveTextContent(`Usa máximo ${limit} caracteres.`);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('real values are sent as normal text: full width letters, an accent written apart, extra spaces', async () => {
        // Act
        await submitWith({ brand: '\uFF2D\uFF41\uFF5A\uFF44\uFF41', model: '  Spark   GT ', color: 'Citroe\u0308n' });

        // Assert: the brand is the name of the list (#429)
        expect(createVehicle).toHaveBeenCalledTimes(1);
        expect(createVehicle.mock.calls[0][0]).toMatchObject({ brand: 'Mazda', model: 'Spark GT', color: 'Citro\u00EBn' });
    });

    test('a brand pasted with the invisible U+FEFF at its ends is sent without it, as the backend takes it', async () => {
        // Act
        await submitWith({ brand: '\uFEFFMazda\uFEFF' });

        // Assert
        expect(errorOf('brand')).toBeNull();
        expect(createVehicle.mock.calls[0][0]).toMatchObject({ brand: 'Mazda' });
    });

    test('a text that normalization makes longer than the limit is marked, and one that fits is sent', async () => {
        // Arrange: the ligature \uFB03 is one character that NFKC writes as "ffi" (three)
        // Act
        await submitWith({ model: '\uFB03'.repeat(17) });

        // Assert: 17 become 51 characters, the limit of the model is 50
        expect(errorOf('model')).toHaveTextContent('Usa máximo 50 caracteres.');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a text that is 50 characters once normalized is sent', async () => {
        // Act: 16 ligatures become 48 characters
        await submitWith({ model: '\uFB03'.repeat(16) });

        // Assert
        expect(createVehicle.mock.calls[0][0]).toMatchObject({ model: 'ffi'.repeat(16) });
    });

    // The limit is counted in letters after normalizing, like the backend. The
    // field has no maxLength: it counts code units and would cut these texts.
    test.each(LONG_REAL_VALUES)('a %s of %i %s can be pasted whole and is sent', async (id, _limit, _label, pasted, sent) => {
        // Act
        await submitWith({}, { [id]: pasted });

        // Assert
        expect(createVehicle).toHaveBeenCalledTimes(1);
        expect(createVehicle.mock.calls[0][0]).toMatchObject({ [id]: sent });
    });

    // #429: the brand, which the server rejects when it is not in the list of
    // the type (the list changed after the page loaded it)
    test.each([
        ['brand', 'Elige una marca de la lista.'],
        ['model', VEHICLE_TEXT_RULE_MESSAGE.model],
        ['color', VEHICLE_TEXT_RULE_MESSAGE.color],
    ])('if the server rejects the %s, only that field is marked and the banner says to check the marked fields', async (name, message) => {
        // Arrange
        createVehicle.mockRejectedValue(serverRejects(name));

        // Act
        await submitWith();

        // Assert
        expect(errorOf(name)).toHaveTextContent(message);
        expect(field(name)).toHaveAttribute('aria-invalid', 'true');
        for (const other of ['brand', 'model', 'color'].filter((id) => id !== name)) {
            expect(errorOf(other)).toBeNull();
        }
        expect(screen.getByText('Revisa los campos marcados')).toBeInTheDocument();
    });

    test('if the server names a field this form does not mark, the banner does not point at marked fields', async () => {
        // Arrange
        createVehicle.mockRejectedValue(serverRejects('visualDescription'));

        // Act
        await submitWith();

        // Assert
        expect(screen.getByText('Ocurrió un error inesperado. Intenta de nuevo')).toBeInTheDocument();
        expect(screen.queryByText('Revisa los campos marcados')).toBeNull();
        expect(errorOf('brand')).toBeNull();
    });
});

describe('Register a vehicle: the brand of the list (#429)', () => {
    const LICENCIA = 'No encontramos esa marca. Revísala en tu licencia de tránsito, donde aparece tal como debe ir.';

    function renderForm() {
        render(<MemoryRouter initialEntries={['/vehicles/new']}>
            <Routes>
                <Route path="/vehicles/new" element={<RegisterVehicle />} />
                <Route path="/vehicles" element={<p>Mis vehículos</p>} />
            </Routes>
        </MemoryRouter>);
    }

    const submit = () => userEvent.setup().click(screen.getByRole('button', { name: 'Registrar vehículo' }));

    beforeEach(() => {
        createVehicle.mockReset().mockResolvedValue({ data: {} });
    });

    async function submitWith(vehicleType, brand) {
        renderForm();
        await chooseType(vehicleType);
        if (vehicleType !== 'bicycle') fill('plate', vehicleType === 'tricycle' ? '123ABC' : 'ABC123');
        else fill('visualDescription', 'Canasta delantera');
        fill('brand', brand);
        fill('model', 'Uno');
        fill('color', 'Rojo');
        await submit();
    }

    test.each([
        ['car', 'Mazda', 'Mazda'],
        ['car', 'mazda', 'Mazda'],
        ['car', 'CITROEN', 'Citroën'],
        ['car', '  mercedes   benz ', 'Mercedes-Benz'],
        ['bicycle', 'ensamblada (sin marca)', 'Ensamblada (sin marca)'],
        ['tricycle', 'Bajaj', 'Bajaj'],
    ])('a %s with the brand "%s" is sent as %p, the name as the list writes it', async (vehicleType, typed, sent) => {
        // Act
        await submitWith(vehicleType, typed);

        // Assert
        expect(createVehicle).toHaveBeenCalledTimes(1);
        expect(createVehicle.mock.calls[0][0]).toMatchObject({ vehicleType, brand: sent });
    });

    test('a text typed and not chosen is marked with the closest names, and nothing is sent', async () => {
        // Act
        await submitWith('car', 'Suzuqui');

        // Assert
        expect(errorOf('brand')).toHaveTextContent('Elige una marca de la lista. ¿Quisiste decir Suzuki?');
        expect(field('brand')).toHaveAttribute('aria-invalid', 'true');
        expect(field('brand')).toHaveAccessibleDescription('Elige una marca de la lista. ¿Quisiste decir Suzuki?');
        expect(field('brand')).toHaveFocus();
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('an alias typed and not chosen is marked with its brand: "VW" is Volkswagen', async () => {
        // Act
        await submitWith('car', 'VW');

        // Assert
        expect(errorOf('brand')).toHaveTextContent('Elige una marca de la lista. ¿Quisiste decir Volkswagen?');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('several close names are joined with "o", or "u" before a name that starts with "o"', async () => {
        // Arrange: "Opex" is one letter from Apex and from Opel
        getVehicleBrands.mockImplementation((vehicleType) => Promise.resolve({
            data: { vehicleType, brands: [{ name: 'Apex', aliases: [] }, { name: 'Opel', aliases: [] }] },
        }));

        // Act
        await submitWith('car', 'Opex');

        // Assert
        expect(errorOf('brand')).toHaveTextContent('Elige una marca de la lista. ¿Quisiste decir Apex u Opel?');
    });

    test('a text close to no brand says that it was not found and where to check it', async () => {
        // Act
        await submitWith('car', 'Batimovil');

        // Assert
        expect(errorOf('brand')).toHaveTextContent(LICENCIA);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('a brand of another type is not in the list of this one', async () => {
        // Act: Yamaha is a motorcycle
        await submitWith('car', 'Yamaha');

        // Assert
        expect(errorOf('brand')).toHaveTextContent(LICENCIA);
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('choosing a brand of the list takes the error away', async () => {
        // Arrange
        await submitWith('car', 'Suzuqui');

        // Act
        fireEvent.keyDown(field('brand'), { key: 'ArrowDown' });
        fireEvent.keyDown(field('brand'), { key: 'Enter' });

        // Assert
        expect(errorOf('brand')).toBeNull();
        expect(field('brand')).toHaveAttribute('aria-invalid', 'false');
        expect(field('brand')).toHaveAccessibleDescription('Escríbela y elígela de la lista. Aparece en tu licencia de tránsito.');
    });

    test('typing the name of a brand and leaving the field takes the error away too, as choosing it', async () => {
        // Arrange
        await submitWith('car', 'Suzuqui');

        // Act
        fill('brand', 'suzuki');
        fireEvent.blur(field('brand'));

        // Assert
        expect(field('brand')).toHaveValue('Suzuki');
        expect(errorOf('brand')).toBeNull();
    });

    test('a text that is not a brand keeps its error on leaving the field', async () => {
        // Arrange
        await submitWith('car', 'Suzuqui');

        // Act
        fill('brand', 'Suzuk');
        fireEvent.blur(field('brand'));

        // Assert
        expect(errorOf('brand')).toHaveTextContent('Elige una marca de la lista. ¿Quisiste decir Suzuki?');
    });

    test('a brand left empty says that the field is required', async () => {
        // Act
        await submitWith('car', '   ');

        // Assert
        expect(errorOf('brand')).toHaveTextContent('Este campo es obligatorio.');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('while the list is coming, the form asks to wait for it', async () => {
        // Arrange
        getVehicleBrands.mockImplementation(() => new Promise(() => {}));

        // Act
        await submitWith('car', 'Mazda');

        // Assert
        expect(errorOf('brand')).toHaveTextContent('Espera a que carguen las marcas y elige una.');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('when the list did not arrive, the form says to load it with the button, which stays next to the error', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValue({ response: { data: { code: 'INTERNAL_ERROR' } } });

        // Act
        await submitWith('car', 'Mazda');

        // Assert
        expect(errorOf('brand')).toHaveTextContent('Para elegir la marca, primero carga la lista con el botón Reintentar.');
        expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
        expect(field('brand')).toHaveAccessibleDescription(
            'Para elegir la marca, primero carga la lista con el botón Reintentar. No pudimos cargar las marcas. Intenta de nuevo. Reintentar',
        );
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('when Reintentar brings the list, its error goes away and the focus goes to the brand', async () => {
        // Arrange
        getVehicleBrands.mockRejectedValueOnce({ response: { data: { code: 'INTERNAL_ERROR' } } });
        await submitWith('car', 'Mazda');

        // Act: with a click, which takes the focus to the button
        await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }));
        await act(async () => {});

        // Assert
        expect(screen.queryByText('Para elegir la marca, primero carga la lista con el botón Reintentar.')).toBeNull();
        expect(field('brand')).toHaveAttribute('aria-invalid', 'false');
        expect(field('brand')).toHaveFocus();
    });

    test('while Reintentar brings the list, the error says to wait for it instead of pointing at a button that is gone', async () => {
        // Arrange: the second request does not arrive until the test says so
        let arrive;
        getVehicleBrands
            .mockRejectedValueOnce({ response: { data: { code: 'INTERNAL_ERROR' } } })
            .mockImplementationOnce((vehicleType) => new Promise((resolve) => {
                arrive = () => resolve({ data: { vehicleType, brands: TEST_BRANDS[vehicleType] } });
            }));
        await submitWith('car', 'Mazda');

        // Act
        fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(errorOf('brand')).toHaveTextContent('Espera a que carguen las marcas y elige una.');

        // Act
        await act(async () => arrive());

        // Assert
        expect(errorOf('brand')).toBeNull();
    });

    test('the error of a list that was still loading goes away when it arrives', async () => {
        // Arrange
        let arrive;
        getVehicleBrands.mockImplementation((vehicleType) => new Promise((resolve) => {
            arrive = () => resolve({ data: { vehicleType, brands: TEST_BRANDS[vehicleType] } });
        }));
        await submitWith('car', 'Mazda');

        // Act
        await act(async () => arrive());

        // Assert
        expect(screen.queryByText('Espera a que carguen las marcas y elige una.')).toBeNull();
        expect(field('brand')).toHaveAttribute('aria-invalid', 'false');
    });

    test('the error of a list that was still loading and then failed says to use Reintentar, which is there', async () => {
        // Arrange
        let fail;
        getVehicleBrands.mockImplementation(() => new Promise((_, reject) => {
            fail = () => reject({ response: { data: { code: 'INTERNAL_ERROR' } } });
        }));
        await submitWith('car', 'Mazda');

        // Act
        await act(async () => fail());

        // Assert
        expect(errorOf('brand')).toHaveTextContent('Para elegir la marca, primero carga la lista con el botón Reintentar.');
        expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
    });

    test('another type takes the error of the brand away with the brand', async () => {
        // Arrange
        await submitWith('car', 'Suzuqui');

        // Act
        await chooseType('motorcycle');

        // Assert
        expect(field('brand')).toHaveValue('');
        expect(errorOf('brand')).toBeNull();
    });

    test('another type empties the brand, so a brand of a car is not sent as a truck', async () => {
        // Arrange
        renderForm();
        await chooseType('car');
        fill('brand', 'Mazda');

        // Act
        await chooseType('truck');

        // Assert
        expect(field('brand')).toHaveValue('');
        expect(field('brand')).toHaveAttribute('placeholder', 'Ejemplo: Hino');
    });

    test('with the keyboard alone, a brand is chosen and the vehicle is registered with it', async () => {
        // Arrange
        const user = userEvent.setup();
        renderForm();
        await chooseType('car');
        await user.type(field('plate'), 'ABC123');

        // Act: brand, model, description and color, and Enter sends
        await user.tab();
        await user.keyboard('benz{ArrowDown}{Enter}');
        await user.tab();
        await user.keyboard('C 200');
        await user.tab();
        await user.tab();
        await user.keyboard('Negro{Enter}');

        // Assert
        expect(createVehicle).toHaveBeenCalledTimes(1);
        expect(createVehicle.mock.calls[0][0]).toMatchObject({ vehicleType: 'car', brand: 'Mercedes-Benz', model: 'C 200', color: 'Negro' });
    });
});

// #427: the old motorcycle plates have no final letter, and the plate is
// cleaned as it is typed (spaces, hyphens, periods, small letters)
describe('Register a vehicle: the plate (#427)', () => {
    function renderForm() {
        render(<MemoryRouter initialEntries={['/vehicles/new']}>
            <Routes>
                <Route path="/vehicles/new" element={<RegisterVehicle />} />
                <Route path="/vehicles" element={<p>Mis vehículos</p>} />
            </Routes>
        </MemoryRouter>);
    }

    // Answers the plate the field showed before it was sent
    async function submitWith(vehicleType, typedPlate) {
        const user = userEvent.setup();
        renderForm();
        await chooseType(vehicleType);
        await user.type(field('plate'), typedPlate);
        const brand = { motorcycle: 'Yamaha', car: 'Mazda', truck: 'Hino' }[vehicleType];
        for (const [id, value] of Object.entries({ brand, model: 'DT 125', color: 'Azul' })) fill(id, value);
        const shown = field('plate').value;
        await user.click(screen.getByRole('button', { name: 'Registrar vehículo' }));
        return shown;
    }

    beforeEach(() => {
        createVehicle.mockReset().mockResolvedValue({ data: {} });
    });

    test.each([
        ['nrj 95', 'NRJ95'],
        ['NRJ-95', 'NRJ95'],
        ['nrj.95', 'NRJ95'],
        ['ght 42d', 'GHT42D'],
    ])('a motorcycle typed as "%s" shows and sends %s', async (typed, clean) => {
        // Act
        const shown = await submitWith('motorcycle', typed);

        // Assert
        expect(shown).toBe(clean);
        expect(createVehicle).toHaveBeenCalledTimes(1);
        expect(createVehicle.mock.calls[0][0]).toMatchObject({ plate: clean, vehicleType: 'motorcycle' });
        expect(await screen.findByText('Mis vehículos')).toBeInTheDocument();
    });

    test.each([
        ['car', 'NRJ95'],
        ['truck', 'NRJ95'],
    ])('a %s with an old motorcycle plate is marked on the plate and nothing is sent', async (vehicleType, typed) => {
        // Act
        await submitWith(vehicleType, typed);

        // Assert
        expect(errorOf('plate')).toHaveTextContent('El formato de la placa no corresponde al tipo de vehículo seleccionado');
        expect(field('plate')).toHaveAttribute('aria-invalid', 'true');
        expect(createVehicle).not.toHaveBeenCalled();
    });

    test('the example and the text under the plate say both motorcycle formats', async () => {
        // Arrange
        renderForm();

        // Act
        await chooseType('motorcycle');

        // Assert
        expect(field('plate')).toHaveAttribute('placeholder', 'Ejemplo: GHT42D o GHT42');
        expect(screen.getByText('Tres letras, dos números y una letra. Las placas antiguas no tienen la letra final.')).toBeInTheDocument();
    });

    test.each(['car', 'truck'])('the text under the plate of a %s says its format', async (vehicleType) => {
        // Arrange
        renderForm();

        // Act
        await chooseType(vehicleType);

        // Assert
        expect(screen.getByText('Tres letras y tres números.')).toBeInTheDocument();
    });

    test('before a type is chosen, the text under the plate asks for it as it is on the vehicle', () => {
        // Act
        renderForm();

        // Assert
        expect(screen.getByText('Escríbela como aparece en tu vehículo.')).toBeInTheDocument();
    });

    test('the screen reader reads the text under the plate as its description', async () => {
        // Arrange
        renderForm();

        // Assert: before a type is chosen
        expect(field('plate')).toHaveAttribute('aria-describedby', 'plate-hint');
        expect(field('plate')).toHaveAccessibleDescription('Escríbela como aparece en tu vehículo.');

        // Act
        await chooseType('motorcycle');

        // Assert: the format of the chosen type
        expect(field('plate')).toHaveAccessibleDescription('Tres letras, dos números y una letra. Las placas antiguas no tienen la letra final.');
    });

    test('when the plate is wrong, the screen reader reads the error instead of the text under it', async () => {
        // Act
        await submitWith('car', 'NRJ95');

        // Assert
        expect(field('plate')).toHaveAttribute('aria-describedby', 'plate-error');
        expect(field('plate')).toHaveAccessibleDescription('El formato de la placa no corresponde al tipo de vehículo seleccionado');
        expect(document.getElementById('plate-hint')).toBeNull();
    });
});

describe('Edit a vehicle: model and color (#234)', () => {
    const VEHICLE = { id: 'veh-1', plate: 'ABC123', vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo', visualDescription: '' };

    async function openEdit(vehicle = {}) {
        getVehicle.mockResolvedValue({ data: { vehicle: { ...VEHICLE, ...vehicle } } });
        render(<MemoryRouter initialEntries={['/vehicles/veh-1/edit']}>
            <Routes>
                <Route path="/vehicles/:id/edit" element={<EditVehicle />} />
                <Route path="/vehicles" element={<p>Mis vehículos</p>} />
            </Routes>
        </MemoryRouter>);
        await screen.findByRole('button', { name: 'Guardar cambios' });
    }

    const save = () => userEvent.setup().click(screen.getByRole('button', { name: 'Guardar cambios' }));

    beforeEach(() => {
        getVehicle.mockReset();
        updateVehicle.mockReset().mockResolvedValue({ data: {} });
    });

    // #429: the brand is not edited, so a brand saved before the list keeps
    // working: it is sent as it is saved, and the API keeps it
    test('a vehicle saved before the list, with a symbol in its brand, is saved with its other changes', async () => {
        // Arrange
        await openEdit({ brand: 'Mazda <b>' });
        fill('model', 'CX-30');

        // Act
        await save();

        // Assert
        expect(errorOf('brand')).toBeNull();
        expect(updateVehicle).toHaveBeenCalledTimes(1);
        expect(updateVehicle.mock.calls[0][1]).toMatchObject({ vehicleType: 'car', brand: 'Mazda <b>', model: 'CX-30' });
    });

    test.each(REJECTED)('the %s "%s" (%s) is marked on its own field and nothing is saved', async (name, value) => {
        // Arrange
        await openEdit();
        fill(name, value);

        // Act
        await save();

        // Assert
        expect(errorOf(name)).toHaveTextContent(VEHICLE_TEXT_RULE_MESSAGE[name]);
        expect(field(name)).toHaveAttribute('aria-invalid', 'true');
        expect(updateVehicle).not.toHaveBeenCalled();
    });

    test('real values are saved as normal text', async () => {
        // Arrange
        await openEdit();
        fill('model', '  Spark   GT ');
        fill('color', 'Citroën');

        // Act
        await save();

        // Assert
        expect(updateVehicle.mock.calls[0][1]).toMatchObject({ brand: 'Mazda', model: 'Spark GT', color: 'Citroën' });
    });

    test('a model pasted with the invisible U+FEFF at its ends is saved without it, as the backend takes it', async () => {
        // Arrange
        await openEdit();
        fill('model', '﻿CX-30﻿');

        // Act
        await save();

        // Assert
        expect(errorOf('model')).toBeNull();
        expect(updateVehicle.mock.calls[0][1]).toMatchObject({ model: 'CX-30' });
    });

    test.each(LONG_REAL_VALUES)('a %s of %i %s can be pasted whole and is saved', async (id, _limit, _label, pasted, sent) => {
        // Arrange
        await openEdit();
        await pasteInto(userEvent.setup(), id, pasted);

        // Act
        await save();

        // Assert
        expect(updateVehicle).toHaveBeenCalledTimes(1);
        expect(updateVehicle.mock.calls[0][1]).toMatchObject({ [id]: sent });
    });

    test.each(['model', 'color'])('a %s left empty says that the field is required and nothing is saved', async (id) => {
        // Arrange
        await openEdit();
        fill(id, '   ');

        // Act
        await save();

        // Assert
        expect(errorOf(id)).toHaveTextContent(REQUIRED);
        expect(updateVehicle).not.toHaveBeenCalled();
    });

    test.each(FIELD_LIMITS)('a %s of one letter more than its limit (%i) is marked with that limit and nothing is saved', async (id, limit) => {
        // Arrange
        await openEdit();
        fill(id, 'a'.repeat(limit + 1));

        // Act
        await save();

        // Assert
        expect(errorOf(id)).toHaveTextContent(`Usa máximo ${limit} caracteres.`);
        expect(updateVehicle).not.toHaveBeenCalled();
    });

    test('a text that normalization makes longer than the limit is marked', async () => {
        // Arrange: 17 ligatures become 51 characters, the limit of the model is 50
        await openEdit();
        fill('model', 'ﬃ'.repeat(17));

        // Act
        await save();

        // Assert
        expect(errorOf('model')).toHaveTextContent('Usa máximo 50 caracteres.');
        expect(updateVehicle).not.toHaveBeenCalled();
    });

    test.each(['model', 'color'])('if the server rejects the %s, only that field is marked and the banner says to check the marked fields', async (name) => {
        // Arrange
        await openEdit();
        updateVehicle.mockRejectedValue(serverRejects(name));

        // Act
        await save();

        // Assert
        expect(errorOf(name)).toHaveTextContent(VEHICLE_TEXT_RULE_MESSAGE[name]);
        expect(field(name)).toHaveAttribute('aria-invalid', 'true');
        for (const other of ['model', 'color'].filter((id) => id !== name)) {
            expect(errorOf(other)).toBeNull();
        }
        expect(screen.getByText('Revisa los campos marcados')).toBeInTheDocument();
    });

    test('if the server names a field this form does not mark, the banner does not point at marked fields', async () => {
        // Arrange: the brand is not edited, so it is not marked either
        await openEdit();
        updateVehicle.mockRejectedValue(serverRejects('brand'));

        // Act
        await save();

        // Assert
        expect(screen.getByText('Ocurrió un error inesperado. Intenta de nuevo')).toBeInTheDocument();
        expect(screen.queryByText('Revisa los campos marcados')).toBeNull();
        expect(errorOf('brand')).toBeNull();
        expect(errorOf('color')).toBeNull();
    });
});

// #429: the model has its example under the field, where it is read whole
describe('The example of the model (#429)', () => {
    const MODEL_HINT = 'Ejemplo: CX-30 o V-Strom 650. Puedes agregar el año.';

    test('Agregar vehículo says it under the model, as its description, and not inside the field', () => {
        // Act
        render(<MemoryRouter><RegisterVehicle /></MemoryRouter>);

        // Assert
        expect(field('model')).toHaveAccessibleDescription(MODEL_HINT);
        expect(field('model')).not.toHaveAttribute('placeholder');
    });

    test('Editar vehículo says it under the model, as its description', async () => {
        // Arrange
        getVehicle.mockResolvedValue({ data: { vehicle: { id: 'veh-1', plate: 'ABC123', vehicleType: 'car', brand: 'Mazda', model: '3', color: 'Rojo' } } });

        // Act
        render(<MemoryRouter initialEntries={['/vehicles/veh-1/edit']}>
            <Routes>
                <Route path="/vehicles/:id/edit" element={<EditVehicle />} />
            </Routes>
        </MemoryRouter>);

        // Assert
        expect(await screen.findByLabelText(/Modelo/)).toHaveAccessibleDescription(MODEL_HINT);
    });

    test('when the model is wrong, the error is read instead of the example', async () => {
        // Arrange
        render(<MemoryRouter><RegisterVehicle /></MemoryRouter>);

        // Act
        await userEvent.setup().click(screen.getByRole('button', { name: 'Registrar vehículo' }));

        // Assert
        expect(field('model')).toHaveAccessibleDescription(REQUIRED);
        expect(document.getElementById('model-hint')).toBeNull();
    });
});
