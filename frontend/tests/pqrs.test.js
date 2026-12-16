import { inUtc } from './helpers/pqrsTime';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Pqrs from '../src/pages/Pqrs';
import { createPqrs, getMyPqrs } from '../src/services/pqrsService';
import { getZones } from '../src/services/zoneService';

jest.mock('../src/services/pqrsService', () => ({
    createPqrs: jest.fn(),
    getMyPqrs: jest.fn(),
}));

jest.mock('../src/services/zoneService', () => ({
    getZones: jest.fn(),
}));

const item = (changes = {}) => ({
    id: 'pqrs-1',
    type: 'Complaint',
    subject: 'Acceso',
    message: 'La entrada estaba cerrada.',
    status: 'New',
    answer: null,
    zoneId: null,
    createdAt: '2026-12-15T15:00:00.000Z',
    ...changes,
});

function renderScreen() {
    return render(
        <MemoryRouter>
            <Pqrs />
        </MemoryRouter>,
    );
}

async function fill(subject = ' Acceso ', message = ' Entrada ') {
    renderScreen();
    await screen.findByRole('option', { name: 'Centro' });
    fireEvent.change(screen.getByLabelText('Tipo *'), { target: { value: 'Complaint' } });
    fireEvent.change(screen.getByLabelText('Asunto *'), { target: { value: subject } });
    fireEvent.change(screen.getByLabelText('Mensaje *'), { target: { value: message } });
    return screen.getByRole('button', { name: 'Enviar PQRS' });
}

beforeEach(() => {
    jest.clearAllMocks();

    getMyPqrs.mockResolvedValue({
        data: {
            pqrs: [],
        },
    });

    getZones.mockResolvedValue({
        data: {
            zones: [{ id: 'zone-1', name: 'Centro' }],
        },
    });
});

describe('Sending a PQRS (HU-37, #493)', () => {
    test('shows the PQRS form and its character counters', async () => {
        // Act
        renderScreen();

        // Assert
        expect(await screen.findByRole('heading', { name: 'PQRS' })).toBeInTheDocument();
        expect(screen.getByLabelText('Tipo *')).toBeInTheDocument();
        expect(screen.getByLabelText('Asunto *')).not.toHaveAttribute('maxlength');
        expect(screen.getByLabelText('Mensaje *')).not.toHaveAttribute('maxlength');
        expect(screen.getByText('0 de 2000 caracteres')).toBeInTheDocument();
        expect(await screen.findByRole('option', { name: 'Centro' })).toBeInTheDocument();
    });

    test('sends a PQRS with its optional zone', async () => {
        // Arrange
        const user = userEvent.setup();

        createPqrs.mockResolvedValue({
            data: {
                pqrs: item(),
            },
        });

        renderScreen();

        // Act
        await user.selectOptions(screen.getByLabelText('Tipo *'), 'Complaint');
        await user.type(screen.getByLabelText('Asunto *'), 'Acceso');
        await user.type(screen.getByLabelText('Mensaje *'), 'La entrada estaba cerrada.');

        await screen.findByRole('option', { name: 'Centro' });

        await user.selectOptions(screen.getByLabelText(/Zona relacionada/), 'zone-1');

        await user.click(screen.getByRole('button', { name: 'Enviar PQRS' }));

        // Assert
        await waitFor(() => {
            expect(createPqrs).toHaveBeenCalledTimes(1);
        });

        expect(createPqrs).toHaveBeenCalledWith({
            type: 'Complaint',
            subject: 'Acceso',
            message: 'La entrada estaba cerrada.',
            zoneId: 'zone-1',
        });
    });
});
describe('Mis PQRS (HU-37, #493)', () => {
    test('shows the user PQRS with its status and answer', async () => {
        // Arrange
        getMyPqrs.mockResolvedValue({
            data: {
                pqrs: [
                    item({
                        status: 'Answered',
                        answer: 'La situación fue revisada.',
                    }),
                ],
            },
        });

        // Act
        renderScreen();

        // Assert
        expect(await screen.findByText('Acceso')).toBeInTheDocument();
        expect(screen.getByText('Respondida')).toBeInTheDocument();
        expect(screen.getByText('La situación fue revisada.')).toBeInTheDocument();
    });
});
describe('Form validation and submission (HU-37, #493)', () => {
    test('does not send an empty PQRS', async () => {
        // Arrange
        const user = userEvent.setup();

        renderScreen();

        await screen.findByRole('heading', { name: 'PQRS' });

        // Act
        await user.click(screen.getByRole('button', { name: 'Enviar PQRS' }));

        // Assert
        expect(await screen.findByText('Escribe un asunto.')).toBeInTheDocument();

        expect(screen.getByText('Escribe el mensaje.')).toBeInTheDocument();
        expect(screen.getByLabelText('Tipo *')).toHaveFocus();
        expect(createPqrs).not.toHaveBeenCalled();
    });

    test('one submission trims both fields, sends null, clears the form, focuses success and reloads the list', async () => {
        // Arrange
        const button = await fill();
        let finish;
        createPqrs.mockReturnValueOnce(
            new Promise((resolve) => {
                finish = resolve;
            }),
        );
        getMyPqrs.mockResolvedValueOnce({ data: { pqrs: [item()] } });

        // Act
        fireEvent.click(button);

        // Assert
        expect(button).toHaveAttribute('aria-disabled', 'true');
        fireEvent.submit(button.closest('form'));
        expect(createPqrs).toHaveBeenCalledTimes(1);
        expect(createPqrs).toHaveBeenCalledWith({
            type: 'Complaint',
            subject: 'Acceso',
            message: 'Entrada',
            zoneId: null,
        });
        finish({});
        expect(await screen.findByText('Acceso')).toBeInTheDocument();
        expect(screen.getByText(/Tu PQRS fue enviada/)).toHaveFocus();
        for (const label of ['Tipo *', 'Asunto *', 'Mensaje *']) expect(screen.getByLabelText(label)).toHaveValue('');
    });

    test('trimmed emoji counts match the API at both limits', async () => {
        // Act
        const button = await fill(' ' + '😀'.repeat(100) + ' ', '😀'.repeat(2000));

        // Assert
        expect(screen.getByLabelText('Asunto *')).toHaveAccessibleDescription('100 de 100 caracteres');
        expect(screen.getByLabelText('Mensaje *')).toHaveAccessibleDescription('2000 de 2000 caracteres');
        createPqrs.mockResolvedValueOnce({});
        fireEvent.click(button);
        await screen.findByText(/Tu PQRS fue enviada/);
        expect(createPqrs).toHaveBeenCalledTimes(1);
    });
    test.each([
        ['Asunto *', '😀'.repeat(101), 'ok'],
        ['Mensaje *', 'ok', '😀'.repeat(2001)],
        ['Asunto *', '\u200b', 'ok'],
        ['Mensaje *', 'ok', '\u200b'],
    ])('invalid %s receives focus (%#)', async (label, subject, message) => {
        // Act
        fireEvent.click(await fill(subject, message));

        // Assert
        expect(screen.getByLabelText(label)).toHaveFocus();
        expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
        expect(createPqrs).not.toHaveBeenCalled();
    });
    test.each([
        ['subject', 'Asunto *', /Revisa el asunto/],
        ['zoneId', /Zona relacionada/, /Selecciona una zona válida/],
    ])('a 400 marks %s in Spanish', async (path, label, hint) => {
        // Arrange
        createPqrs.mockRejectedValueOnce({
            response: { status: 400, data: { code: 'VALIDATION_ERROR', errors: [{ path, msg: 'Invalid value' }] } },
        });

        // Act
        fireEvent.click(await fill());

        // Assert
        expect(await screen.findByText(hint)).toBeInTheDocument();
        expect(screen.getByLabelText(label)).toHaveFocus();
        expect(screen.queryByText('Invalid value')).not.toBeInTheDocument();
    });
    test.each([
        [{}, /servidor no respondió/],
        [{ response: { status: 429, data: { code: 'TOO_MANY_REQUESTS' } } }, /demasiados intentos/],
    ])('request failure shows a focused alert (%#)', async (error, text) => {
        // Arrange
        createPqrs.mockRejectedValueOnce(error);

        // Act
        fireEvent.click(await fill());

        // Assert
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent(text);
        expect(alert).toHaveFocus();
        expect(screen.getByLabelText('Asunto *')).toHaveValue(' Acceso ');
    });
});
describe('Loading the list (HU-37, #493)', () => {
    test('retry removes the error while loading and restores the list', async () => {
        // Arrange
        getMyPqrs.mockRejectedValueOnce({}).mockResolvedValueOnce({ data: { pqrs: [item()] } });
        renderScreen();

        // Act
        expect(await screen.findByRole('alert')).toBeInTheDocument();
        fireEvent.click(await screen.findByRole('button', { name: /Reintentar/ }));
        expect(screen.getByRole('heading', { name: 'Mis PQRS' })).toHaveFocus();

        // Assert
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(await screen.findByText('Acceso')).toBeInTheDocument();
    });
});

describe('PQRS dates and zone (HU-37, #493)', () => {
    test('shows both dates in Colombia on a computer in UTC and hides a missing zone id', async () => {
        // Arrange
        getMyPqrs.mockResolvedValueOnce({
            data: {
                pqrs: [
                    item({
                        status: 'Answered',
                        answer: 'Recibida',
                        zoneId: 'unknown-id',
                        createdAt: '2026-12-13T02:30:00.000Z',
                        answeredAt: '2026-12-14T03:45:00.000Z',
                    }),
                ],
            },
        });

        // Act
        await inUtc(async () => {
            renderScreen();
            await screen.findByText('Recibida');
        });

        // Assert
        expect(screen.getByText('Enviada: 12 de dic de 2026, 09:30 p. m.')).toBeInTheDocument();
        expect(screen.getByText('Respondida el 13 de dic de 2026, 10:45 p. m.')).toBeInTheDocument();
        expect(screen.getByText('Zona relacionada: Zona no disponible')).toBeInTheDocument();
        expect(screen.queryByText(/unknown-id/)).not.toBeInTheDocument();
    });
});

describe('Optional zone and submission focus (HU-37, #493)', () => {
    test('ZONE_NOT_FOUND describes the zone field and moves focus there', async () => {
        // Arrange
        const button = await fill();
        const zone = screen.getByLabelText(/Zona relacionada/);
        fireEvent.change(zone, { target: { value: 'zone-1' } });
        createPqrs.mockRejectedValueOnce({ response: { status: 404, data: { code: 'ZONE_NOT_FOUND' } } });

        // Act
        fireEvent.click(button);

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent('Zona no encontrada');
        expect(zone).toHaveAccessibleDescription('Zona no encontrada');
        expect(zone).toHaveFocus();
    });

    test('a zone lookup failure leaves the form available', async () => {
        // Arrange
        getZones.mockRejectedValueOnce({});

        // Act
        renderScreen();

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'No pudimos cargar las zonas. Puedes enviar sin zona.',
        );
        expect(screen.getByRole('button', { name: 'Enviar PQRS' })).not.toHaveAttribute('aria-disabled');
    });

    test('Enter keeps focus on the read-only subject while submitting', async () => {
        // Arrange
        const user = userEvent.setup();
        const button = await fill();
        const subject = screen.getByLabelText('Asunto *');
        createPqrs.mockReturnValueOnce(new Promise(() => {}));
        subject.focus();

        // Act
        await user.keyboard('{Enter}');

        // Assert
        expect(button).toHaveAttribute('aria-disabled', 'true');
        expect(subject).toHaveFocus();
        expect(subject).toHaveAttribute('readonly');
        expect(subject).toBeEnabled();
        expect(screen.getByLabelText('Mensaje *')).toHaveAttribute('readonly');
    });
});

describe('Required fields and field styles (HU-37, #493)', () => {
    test('the asterisks are hidden from screen readers and the form says what they mean', async () => {
        // Act
        renderScreen();
        await screen.findByRole('option', { name: 'Centro' });

        // Assert
        expect(screen.getByRole('combobox', { name: 'Tipo' })).toBeRequired();
        expect(screen.getByRole('textbox', { name: 'Asunto' })).toBeRequired();
        expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBeRequired();
        expect(screen.getByRole('combobox', { name: 'Zona relacionada (opcional)' })).not.toBeRequired();
        const legend = screen.getByText(/son obligatorios/);
        expect(legend.querySelector('[aria-hidden="true"]')).toHaveTextContent('*');
        expect(legend).toHaveTextContent('asterisco');
    });

    test('the fields with an error have the red border of the other forms', async () => {
        // Arrange
        const user = userEvent.setup();
        renderScreen();
        await screen.findByRole('heading', { name: 'PQRS' });

        // Act
        await user.click(screen.getByRole('button', { name: 'Enviar PQRS' }));

        // Assert
        await screen.findByText('Escribe un asunto.');
        expect(screen.getByRole('combobox', { name: 'Tipo' })).toHaveClass('border-danger');
        expect(screen.getByRole('textbox', { name: 'Asunto' })).toHaveClass('border-danger');
        expect(screen.getByRole('textbox', { name: 'Mensaje' })).toHaveClass('border-danger');
        expect(screen.getByRole('combobox', { name: 'Zona relacionada (opcional)' })).toHaveClass('border-neutral-200');
    });

    test('the date of a PQRS uses the secondary text color', async () => {
        // Arrange
        getMyPqrs.mockResolvedValue({ data: { pqrs: [item()] } });

        // Act
        renderScreen();

        // Assert
        expect(await screen.findByText(/^Enviada:/)).toHaveClass('text-neutral-600');
    });
});
