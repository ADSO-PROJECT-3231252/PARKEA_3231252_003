import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AdminZones from '../src/pages/AdminZones';
import EditZone from '../src/pages/EditZone';
import { getAllZones, getZone, toggleZone, updateZone } from '../src/services/zoneService';

// #503: the dialog to activate or deactivate a zone counts the Pending or
// Active reservations of the moment its button is pressed, in "Gestión de
// zonas" and in "Editar zona". Before, it used the count read when the page
// opened, so with reservations made meanwhile it said 0 when there were 3.

// The screens do not call the real API
jest.mock('../src/services/zoneService', () => ({
    getZone: jest.fn(),
    getAllZones: jest.fn(),
    toggleZone: jest.fn(),
    updateZone: jest.fn(),
}));
// #491: the reviews of the zone are not part of these tests
jest.mock('../src/services/reviewService', () => ({ getZoneReviews: jest.fn(() => new Promise(() => {})) }));

const CENTRO = {
    id: 'zone-1',
    name: 'Centro',
    address: 'Calle 1 # 2-3',
    latitude: '4.8100000',
    longitude: '-75.6900000',
    totalSlots: 10,
    availableSlots: 10,
    isActive: true,
    open24h: true,
    schedule: [],
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 10, availableSlots: 10, hourlyRate: 3000 }],
};
// The zone in the admin list (GET /zones/all), with its open reservations
const listed = (activeReservations, values = {}) => ({
    ...CENTRO,
    activeReservations,
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 10, availableSlots: 10, hourlyRate: 3000, isAccepting: true, spotsInUse: 0, openReservations: activeReservations }],
    ...values,
});
const answer = (zones) => ({ data: { zones } });

const DEACTIVATE = 'Vas a desactivar la zona Centro. Dejará de aparecer en la lista pública y no aceptará reservas nuevas.';
const WITHOUT_COUNT = `${DEACTIVATE} Si tiene reservas pendientes o activas, seguirán válidas hasta que terminen.`;
const NO_ANSWER = { request: {} };
const SERVER_ERROR = { response: { status: 500, data: { code: 'INTERNAL_ERROR' } } };

// A request that answers when the test says so, to look at the button while it waits
function answerLater(mock) {
    let settle;
    mock.mockReturnValueOnce(new Promise((resolve, reject) => {
        settle = { resolve, reject };
    }));
    return {
        resolve: (value) => act(async () => settle.resolve(value)),
        reject: (error) => act(async () => settle.reject(error)),
    };
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('"Gestión de zonas" counts the reservations when the switch is pressed (#503)', () => {
    // The list loads with `loaded`; the switch reads the list again
    const renderList = (loaded) => {
        getAllZones.mockResolvedValueOnce(answer([loaded]));
        render(<MemoryRouter><AdminZones /></MemoryRouter>);
    };
    // The screen draws a table and cards: the first switch is the one of the table
    const zoneSwitch = async () => (await screen.findAllByRole('switch', { name: 'Zona activa: Centro' }))[0];

    test('with 0 reservations when the list loaded and 3 when the switch is pressed, the dialog says 3', async () => {
        // Arrange
        const user = userEvent.setup();
        renderList(listed(0));
        getAllZones.mockResolvedValueOnce(answer([listed(3)]));

        // Act
        await user.click(await zoneSwitch());

        // Assert: the list was read again
        expect(getAllZones).toHaveBeenCalledTimes(2);
        expect(await screen.findByRole('alertdialog')).toHaveAccessibleDescription(
            `${DEACTIVATE} Tiene 3 reservas pendientes o activas, que seguirán válidas hasta que terminen.`,
        );
    });

    test('while it reads, the switch keeps the focus, waits aria-disabled, and a second click reads nothing more', async () => {
        // Arrange
        const user = userEvent.setup();
        renderList(listed(0));
        const later = answerLater(getAllZones);
        const button = await zoneSwitch();

        // Act
        await user.click(button);
        await user.click(button);

        // Assert
        expect(getAllZones).toHaveBeenCalledTimes(2);
        expect(button).toHaveAttribute('aria-disabled', 'true');
        expect(button).not.toBeDisabled();
        expect(button).toHaveFocus();
        expect(button).toHaveAttribute('aria-checked', 'true');
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

        // Act: the list answers
        await later.resolve(answer([listed(1)]));

        // Assert
        expect(await screen.findByRole('alertdialog')).toHaveAccessibleDescription(
            `${DEACTIVATE} Tiene 1 reserva pendiente o activa, que seguirá válida hasta que termine.`,
        );
        expect(button).not.toHaveAttribute('aria-disabled');
    });

    test('without an answer of the server, the dialog has no number, says why, and the zone can still be deactivated', async () => {
        // Arrange
        const user = userEvent.setup();
        renderList(listed(0));
        getAllZones.mockRejectedValueOnce(NO_ANSWER);
        toggleZone.mockResolvedValue({ data: { zone: { ...listed(0), isActive: false } } });

        // Act
        await user.click(await zoneSwitch());
        const dialog = await screen.findByRole('alertdialog');

        // Assert
        expect(dialog).toHaveAccessibleDescription(
            `${WITHOUT_COUNT} No pudimos consultar el número de reservas. El servidor no respondió. Intenta de nuevo en unos segundos.`,
        );

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Desactivar zona' }));

        // Assert
        expect(toggleZone).toHaveBeenCalledWith('zone-1', false);
        expect(await zoneSwitch()).toHaveAttribute('aria-checked', 'false');
    });

    test('with an error of the server, the dialog has no number and says that it could not be read', async () => {
        // Arrange
        const user = userEvent.setup();
        renderList(listed(0));
        getAllZones.mockRejectedValueOnce(SERVER_ERROR);

        // Act
        await user.click(await zoneSwitch());

        // Assert
        expect(await screen.findByRole('alertdialog')).toHaveAccessibleDescription(
            `${WITHOUT_COUNT} No pudimos consultar el número de reservas.`,
        );
    });

    test('a zone that another administrator turned off meanwhile is shown off, and the dialog activates it', async () => {
        // Arrange
        const user = userEvent.setup();
        renderList(listed(0));
        getAllZones.mockResolvedValueOnce(answer([listed(0, { isActive: false })]));
        const button = await zoneSwitch();

        // Act
        await user.click(button);

        // Assert
        const dialog = await screen.findByRole('alertdialog');
        expect(within(dialog).getByRole('heading', { name: 'Activar zona' })).toBeInTheDocument();
        expect(button).toHaveAttribute('aria-checked', 'false');
    });

    test('activating says nothing about the reservations, even when they could not be read', async () => {
        // Arrange
        const user = userEvent.setup();
        renderList(listed(0, { isActive: false }));
        getAllZones.mockRejectedValueOnce(NO_ANSWER);

        // Act
        await user.click(await zoneSwitch());

        // Assert
        expect(await screen.findByRole('alertdialog')).toHaveAccessibleDescription(
            'Vas a activar la zona Centro. Volverá a aparecer en la lista pública y aceptará reservas.',
        );
    });

    test('"Cancelar" closes the dialog, gives the focus back to the switch and changes nothing', async () => {
        // Arrange
        const user = userEvent.setup();
        renderList(listed(0));
        getAllZones.mockResolvedValueOnce(answer([listed(2)]));
        const button = await zoneSwitch();
        await user.click(button);

        // Act
        await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));

        // Assert
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(button).toHaveFocus();
        expect(toggleZone).not.toHaveBeenCalled();
    });
});

describe('"Editar zona" counts the reservations when "Desactivar zona" is pressed (#503)', () => {
    // The form loads with `loaded` in the admin list; the button reads it again
    async function renderForm(loaded) {
        getZone.mockResolvedValue({ data: { zone: CENTRO } });
        getAllZones.mockResolvedValueOnce(answer([loaded]));
        render(
            <MemoryRouter initialEntries={['/admin/zones/zone-1/edit']}>
                <Routes>
                    <Route path="/admin/zones/:id/edit" element={<EditZone />} />
                </Routes>
            </MemoryRouter>,
        );
        await screen.findByLabelText(/Nombre de la zona/);
    }

    test('with 0 reservations when the form loaded and 3 when the button is pressed, the dialog says 3', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await renderForm(listed(0));
        getAllZones.mockResolvedValueOnce(answer([listed(3)]));

        // Act
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));

        // Assert
        expect(getAllZones).toHaveBeenCalledTimes(2);
        expect(await screen.findByRole('alertdialog')).toHaveAccessibleDescription(
            `${DEACTIVATE} Tiene 3 reservas pendientes o activas, que seguirán válidas hasta que terminen.`,
        );
    });

    test('while it reads, the button keeps the focus, waits aria-disabled, and "Guardar cambios" waits too', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await renderForm(listed(0));
        const later = answerLater(getAllZones);
        const button = screen.getByRole('button', { name: 'Desactivar zona' });

        // Act
        await user.click(button);
        await user.click(button);

        // Assert
        expect(getAllZones).toHaveBeenCalledTimes(2);
        expect(button).toHaveAttribute('aria-disabled', 'true');
        expect(button).not.toBeDisabled();
        expect(button).toHaveFocus();
        expect(screen.getByRole('button', { name: 'Guardar cambios' })).toHaveAttribute('aria-disabled', 'true');

        // Act: "Guardar cambios" while it reads
        await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        // Assert: nothing is sent
        expect(updateZone).not.toHaveBeenCalled();

        // Act: the list answers
        await later.resolve(answer([listed(0)]));

        // Assert: with 0 reservations, the dialog says nothing about them
        expect(await screen.findByRole('alertdialog')).toHaveAccessibleDescription(DEACTIVATE);
        expect(button).not.toHaveAttribute('aria-disabled');
    });

    test('without an answer of the server, the dialog has no number, says why, and the zone can still be deactivated', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await renderForm(listed(0));
        getAllZones.mockRejectedValueOnce(NO_ANSWER);
        toggleZone.mockResolvedValue({ data: { zone: { ...CENTRO, isActive: false } } });

        // Act
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));
        const dialog = await screen.findByRole('alertdialog');

        // Assert
        expect(dialog).toHaveAccessibleDescription(
            `${WITHOUT_COUNT} No pudimos consultar el número de reservas. El servidor no respondió. Intenta de nuevo en unos segundos.`,
        );

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Desactivar zona' }));

        // Assert
        expect(toggleZone).toHaveBeenCalledWith('zone-1', false);
        expect(await screen.findByRole('button', { name: 'Activar zona' })).toBeInTheDocument();
    });

    test('a zone that another administrator turned off meanwhile gets the dialog to activate it', async () => {
        // Arrange
        const user = userEvent.setup({ delay: null });
        await renderForm(listed(0));
        getAllZones.mockResolvedValueOnce(answer([listed(0, { isActive: false })]));

        // Act
        await user.click(screen.getByRole('button', { name: 'Desactivar zona' }));

        // Assert
        const dialog = await screen.findByRole('alertdialog');
        expect(within(dialog).getByRole('heading', { name: 'Activar zona' })).toBeInTheDocument();
        // The button of the page says it too, besides the one of the dialog
        const outside = screen.getAllByRole('button', { name: 'Activar zona' }).filter((button) => !dialog.contains(button));
        expect(outside).toHaveLength(1);
    });
});
