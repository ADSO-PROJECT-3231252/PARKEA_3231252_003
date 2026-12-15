import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminParkingRequests from '../src/pages/AdminParkingRequests';
import { getZoneRequests, rejectZoneRequest } from '../src/services/adminService';
import { answer, request } from './helpers/zoneRequests';

// The screen does not call the real API
jest.mock('../src/services/adminService', () => ({
    getZoneRequests: jest.fn(),
    approveZoneRequest: jest.fn(),
    rejectZoneRequest: jest.fn(),
}));

// #485 (HU-33 AC-07): "Rechazar" asks for a reason of 20 to 500 characters,
// counted without the spaces at the ends (an emoji is one, and the characters
// that show nothing do not count for the minimum), and updates the list
// without reloading the page

const MESSAGE = 'Vas a rechazar la solicitud de Carlos Mejía para la zona Parqueadero La Pradera. Le llegará un correo con el motivo y podrá enviar una nueva solicitud.';
const SUCCESS = 'Rechazaste la solicitud de Carlos Mejía para la zona Parqueadero La Pradera.';
const ERROR = 'El motivo debe tener entre 20 y 500 caracteres.';
const REASON = 'La dirección no coincide con la ubicación del mapa.';

async function openRejection({ requests = [request()], pendingCount = 1, filterLabel = null } = {}) {
    getZoneRequests.mockResolvedValue(answer({ requests, pendingCount }));
    const user = userEvent.setup();
    render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
    if (filterLabel) {
        await screen.findByRole('button', { name: `Pendientes (${pendingCount})` });
        await user.click(screen.getByRole('button', { name: filterLabel }));
    }
    await user.click(await screen.findByRole('button', { name: `Ver detalle de ${requests[0].name}` }));
    await user.click(screen.getByRole('button', { name: 'Rechazar' }));
    const dialog = screen.getByRole('alertdialog');
    return { user, dialog, field: within(dialog).getByRole('textbox', { name: 'Motivo del rechazo' }) };
}

const confirm = (user, dialog) => user.click(within(dialog).getByRole('button', { name: 'Rechazar solicitud' }));

beforeEach(() => {
    jest.clearAllMocks();
    rejectZoneRequest.mockResolvedValue({ data: {} });
});

describe('"Rechazar" (#485)', () => {
    test('the dialog says what will happen and asks for the reason, with its help and its counter', async () => {
        // Act
        const { dialog, field } = await openRejection();

        // Assert
        expect(within(dialog).getByRole('heading', { name: 'Rechazar solicitud' })).toBeInTheDocument();
        expect(dialog).toHaveTextContent(MESSAGE);
        expect(within(dialog).getByText('Motivo del rechazo').closest('label')).toHaveTextContent('Motivo del rechazo *');
        expect(field).toBeRequired();
        expect(field).not.toHaveAttribute('maxlength');
        expect(field).toHaveAccessibleDescription('Entre 20 y 500 caracteres. La persona lo verá en el correo y en "Mi solicitud". 0 de 500 caracteres');
        // The counter is joined to the field, not read aloud with each key
        const counter = within(dialog).getByText('0 de 500 caracteres');
        expect(counter).not.toHaveAttribute('aria-live');
        expect(counter.closest('[aria-live]')).toBeNull();
        expect(within(dialog).getByRole('button', { name: 'Rechazar solicitud' })).toHaveClass('bg-danger');
    });

    test('the counter counts like the API: without the spaces at the ends, and an emoji is one', async () => {
        // Arrange
        const { user, dialog, field } = await openRejection();

        // Act
        await user.type(field, '  Falta el NIT 🚗  ');

        // Assert
        expect(within(dialog).getByText('14 de 500 caracteres')).toBeInTheDocument();
    });

    test.each([
        ['19 characters', 'a'.repeat(19)],
        ['20 spaces around 19 characters', `          ${'a'.repeat(19)}          `],
        ['501 characters', 'a'.repeat(501)],
        // #526: characters that show nothing are no reason
        ['20 zero width spaces', '\u200B'.repeat(20)],
        ['20 blanks of braille', '\u2800'.repeat(20)],
    ])('with %s it is not sent: the error goes under the field, which gets the focus', async (_what, text) => {
        // Arrange
        const { user, dialog, field } = await openRejection();
        await user.click(field);
        await user.paste(text);

        // Act
        await confirm(user, dialog);

        // Assert
        expect(rejectZoneRequest).not.toHaveBeenCalled();
        expect(within(dialog).getByText(ERROR)).toBeInTheDocument();
        expect(field).toHaveAttribute('aria-invalid', 'true');
        expect(field).toHaveAccessibleDescription(expect.stringContaining(ERROR));
        expect(field).toHaveFocus();
    });

    test.each([
        ['20 characters', 'a'.repeat(20)],
        ['19 letters and an emoji (21 in UTF-16)', `${'a'.repeat(19)}🚗`],
        ['500 characters', 'a'.repeat(500)],
    ])('with %s it is sent', async (_what, text) => {
        // Arrange
        const { user, dialog, field } = await openRejection();
        await user.click(field);
        await user.paste(text);

        // Act
        await confirm(user, dialog);

        // Assert
        expect(rejectZoneRequest).toHaveBeenCalledWith(1, text);
    });

    test('the error goes away as soon as the reason is long enough', async () => {
        // Arrange
        const { user, dialog, field } = await openRejection();
        await user.type(field, 'Falta el NIT.');
        await confirm(user, dialog);
        expect(within(dialog).getByText(ERROR)).toBeInTheDocument();

        // Act
        await user.type(field, ' Envíala de nuevo.');

        // Assert
        expect(within(dialog).queryByText(ERROR)).not.toBeInTheDocument();
        expect(field).not.toHaveAttribute('aria-invalid');
    });

    test('in "Pendientes" the card leaves the list, the reason goes without its spaces and the focus goes to the message', async () => {
        // Arrange
        const { user, dialog, field } = await openRejection({ requests: [request(), request({ id: 2, name: 'Parking Centro Victoria' })], pendingCount: 2 });
        getZoneRequests.mockResolvedValue(answer({ requests: [request({ id: 2, name: 'Parking Centro Victoria' })], pendingCount: 1 }));
        await user.click(field);
        await user.paste(`  ${REASON}  `);

        // Act
        await confirm(user, dialog);

        // Assert
        expect(rejectZoneRequest).toHaveBeenCalledWith(1, REASON);
        const message = await screen.findByText(SUCCESS);
        await waitFor(() => expect(message).toHaveFocus());
        expect(screen.queryByRole('heading', { level: 2, name: 'Parqueadero La Pradera' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Pendientes (1)' })).toBeInTheDocument();
        await waitFor(() => expect(getZoneRequests).toHaveBeenCalledTimes(2));
    });

    test('in "Todas" the card stays, says "Rechazada" and shows its reason', async () => {
        // Arrange
        const { user, dialog, field } = await openRejection({ filterLabel: 'Todas' });
        getZoneRequests.mockReturnValue(new Promise(() => {}));
        await user.click(field);
        await user.paste(REASON);

        // Act
        await confirm(user, dialog);

        // Assert
        await screen.findByText(SUCCESS);
        const card = screen.getByRole('heading', { level: 2, name: 'Parqueadero La Pradera' }).closest('li');
        expect(within(card).getByText('Rechazada')).toBeInTheDocument();
        expect(within(card).getByText(REASON)).toBeInTheDocument();
        expect(within(card).queryByRole('button', { name: 'Rechazar' })).not.toBeInTheDocument();
    });

    test('while the rejection is being sent the reason cannot change (#526)', async () => {
        // Arrange: the API has not answered yet
        rejectZoneRequest.mockReturnValue(new Promise(() => {}));
        const { user, dialog, field } = await openRejection();
        await user.click(field);
        await user.paste(REASON);

        // Act
        await confirm(user, dialog);
        await user.type(field, ' Y algo más.');

        // Assert
        expect(rejectZoneRequest).toHaveBeenCalledWith(1, REASON);
        expect(field).toHaveAttribute('readonly');
        expect(field).toHaveValue(REASON);
    });

    test('"Cancelar" rejects nothing, and the dialog opens again empty', async () => {
        // Arrange
        const { user, dialog, field } = await openRejection();
        await user.type(field, 'Un motivo a medio escribir');

        // Act
        await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
        await user.click(screen.getByRole('button', { name: 'Rechazar' }));

        // Assert
        expect(rejectZoneRequest).not.toHaveBeenCalled();
        expect(within(screen.getByRole('alertdialog')).getByRole('textbox', { name: 'Motivo del rechazo' })).toHaveValue('');
    });
});

describe('The errors of the API in the dialog of "Rechazar" (#485)', () => {
    test('a request another admin answered: its text, the button off and the list read again', async () => {
        // Arrange
        rejectZoneRequest.mockRejectedValue({ response: { status: 409, data: { code: 'ZONE_REQUEST_ALREADY_REVIEWED' } } });
        const { user, dialog, field } = await openRejection();
        await user.click(field);
        await user.paste(REASON);

        // Act
        await confirm(user, dialog);

        // Assert
        expect(await within(dialog).findByRole('alert')).toHaveTextContent(/^Otro administrador ya respondió esta solicitud\.$/);
        expect(within(dialog).getByRole('button', { name: 'Rechazar solicitud' })).toBeDisabled();
        expect(field).toHaveAttribute('readonly');
        await waitFor(() => expect(getZoneRequests).toHaveBeenCalledTimes(2));
    });

    test('a reason the API refuses: the error goes under the field', async () => {
        // Arrange
        rejectZoneRequest.mockRejectedValue({ response: { status: 400, data: { code: 'VALIDATION_ERROR', errors: [{ field: 'reason' }] } } });
        const { user, dialog, field } = await openRejection();
        await user.click(field);
        await user.paste(REASON);

        // Act
        await confirm(user, dialog);

        // Assert
        expect(await within(dialog).findByText(ERROR)).toBeInTheDocument();
        expect(field).toHaveAttribute('aria-invalid', 'true');
        expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    });
});
