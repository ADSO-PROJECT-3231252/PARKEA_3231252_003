import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import VehicleList from '../src/pages/VehicleList';
import { getVehicles } from '../src/services/vehicleService';

jest.mock('../src/services/vehicleService', () => ({
    getVehicles: jest.fn(),
    setDefaultVehicle: jest.fn(),
    deleteVehicle: jest.fn(),
}));

// #465: jsdom has no layout, so these tests check the hooks that the rules of
// index.css use with a bigger text or more spacing (a11yStyles.test.js checks
// the rules), and the classes that keep the card inside 320 px

const bicycle = {
    id: 7,
    plate: null,
    frameSerial: 'WSBC604123456K',
    brand: 'Specialized',
    model: 'Rockhopper Expert 29',
    color: 'Negro mate',
    vehicleType: 'bicycle',
    visualDescription: 'Canasta trasera',
    isDefault: true,
};

async function renderCard() {
    getVehicles.mockResolvedValue({ data: { vehicles: [bicycle] } });
    render(
        <MemoryRouter initialEntries={['/vehicles']}>
            <VehicleList />
        </MemoryRouter>,
    );
    await screen.findByText('Rockhopper Expert 29');
}

test('the data of the card, its description and its buttons carry the hooks of the rules of large text', async () => {
    // Act
    await renderCard();

    // Assert: the four data and the description, in this order, are the cells of the grid
    const details = document.querySelector('[data-vehicle-details]');
    const cells = [...details.children].map((cell) => cell.querySelector('p').textContent);
    expect(cells).toEqual(['Marca', 'Modelo', 'Color', 'Tipo', 'Descripción visual']);
    expect(document.querySelectorAll('[data-vehicle-description]')).toHaveLength(1);
    expect(details.lastElementChild).toHaveAttribute('data-vehicle-description');

    // the four data keep their words whole, and the description, free text, does not
    expect([...details.children].map((cell) => cell.hasAttribute('data-whole-words'))).toEqual([true, true, true, true, false]);
    expect(document.querySelectorAll('[data-whole-words]')).toHaveLength(4);

    const actions = document.querySelector('[data-vehicle-actions]');
    expect(within(actions).getAllByRole('button').map((button) => button.textContent.trim())).toEqual(['Editar', 'Eliminar']);
});

test('below 360 px the circle of the type is 56 px and the buttons have less padding, so they fit in the card', async () => {
    // Act
    await renderCard();

    // Assert
    expect(document.querySelectorAll('svg.lucide-bike')).toHaveLength(1);
    const circle = document.querySelector('svg.lucide-bike').parentElement;
    expect(circle).toHaveClass('h-14', 'w-14', 'min-[22.5rem]:h-16', 'min-[22.5rem]:w-16');
    for (const name of [/^Editar /, /^Eliminar /]) {
        expect(screen.getByRole('button', { name })).toHaveClass('px-3', 'min-[22.5rem]:px-4');
    }
});

test('the delete dialog keeps the brand and the model whole, in a sentence that reads the same', async () => {
    // Arrange
    const user = userEvent.setup();
    await renderCard();

    // Act
    await user.click(screen.getByRole('button', { name: /^Eliminar / }));

    // Assert
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.querySelectorAll('[data-whole-words]')).toHaveLength(1);
    expect(dialog.querySelector('[data-whole-words]')).toHaveTextContent(/^Specialized Rockhopper Expert 29$/);
    const sentence = '¿Estás seguro de que deseas eliminar tu Specialized Rockhopper Expert 29 (referencia WSBC604123456K)? Esta acción no se puede deshacer.';
    expect(dialog).toHaveAccessibleDescription(sentence);
    expect(dialog.querySelector('#confirm-dialog-message').textContent).toBe(sentence);
});

test('the tag on the top border of each card, its badge or its button, is the hook of the panel to put it in the flow', async () => {
    // Arrange: a default vehicle and one that is not
    const car = { id: 8, plate: 'ABC123', frameSerial: null, brand: 'Mazda', model: '3', color: 'Rojo', vehicleType: 'car', visualDescription: null, isDefault: false };
    getVehicles.mockResolvedValue({ data: { vehicles: [bicycle, car] } });

    // Act
    render(
        <MemoryRouter initialEntries={['/vehicles']}>
            <VehicleList />
        </MemoryRouter>,
    );

    // Assert: the first element of each card, on its top border
    await screen.findByText('Rockhopper Expert 29');
    const tags = [...document.querySelectorAll('[data-vehicle-tag]')];
    expect(tags).toHaveLength(2);
    for (const tag of tags) {
        expect(tag).toHaveClass('absolute', '-top-3', 'left-4');
        expect(tag.parentElement.firstElementChild).toBe(tag);
    }
    expect(tags[0]).toHaveTextContent(/^Predeterminado$/);
    const mark = within(tags[1]).getByText('Marcar como predeterminado');
    expect(mark).toHaveAccessibleName(`${mark.textContent}: Mazda 3, placa ABC123`);
});
