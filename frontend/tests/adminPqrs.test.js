import { inUtc } from './helpers/pqrsTime';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminPqrs from '../src/pages/AdminPqrs';
import { answerPqrs, getAdminPqrs, markPqrsInReview } from '../src/services/pqrsService';

jest.mock('../src/services/pqrsService', () => ({
    answerPqrs: jest.fn(),
    getAdminPqrs: jest.fn(),
    markPqrsInReview: jest.fn(),
}));

const item = (changes = {}) => ({
    id: 'pqrs-1',
    type: 'Suggestion',
    subject: 'Mejora',
    message: 'Sería útil tener más zonas.',
    status: 'New',
    answer: null,
    userId: 'user-1',
    user: {
        fullName: 'Ana Rojas',
        email: 'ana@test.co',
    },
    createdAt: '2026-12-15T15:00:00.000Z',
    ...changes,
});

function renderScreen() {
    return render(
        <MemoryRouter>
            <AdminPqrs />
        </MemoryRouter>,
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    getAdminPqrs.mockResolvedValue({
        data: {
            pqrs: [item()],
        },
    });
});

describe('Inbox filters (HU-37, #493)', () => {
    test('loads the administrator inbox and filters by status', async () => {
        // Arrange
        const user = userEvent.setup();
        renderScreen();

        expect(await screen.findByText('Mejora')).toBeInTheDocument();

        // Act
        await user.selectOptions(screen.getByLabelText('Filtrar por estado'), 'InReview');

        // Assert
        await waitFor(() => expect(getAdminPqrs).toHaveBeenLastCalledWith('InReview'));
    });
});
describe('Review and reply (HU-37, #493)', () => {
    test('marks a new PQRS as in review', async () => {
        // Arrange
        const user = userEvent.setup();
        markPqrsInReview.mockResolvedValue({ data: { pqrs: item({ status: 'InReview' }) } });
        renderScreen();

        await screen.findByText('Mejora');

        // Act
        await user.click(screen.getByRole('button', { name: 'Marcar en revisión: Mejora' }));

        // Assert
        expect(await screen.findByText(/fue marcada/)).toHaveFocus();
        expect(getAdminPqrs).toHaveBeenCalledTimes(2);
        await waitFor(() => expect(markPqrsInReview).toHaveBeenCalledWith('pqrs-1'));
    });

    test('requires an answer before sending it', async () => {
        // Arrange
        const user = userEvent.setup();
        renderScreen();

        await screen.findByText('Mejora');

        // Act
        await user.click(screen.getByRole('button', { name: 'Responder: Mejora' }));

        // Assert
        expect(await screen.findByText('Escribe una respuesta antes de enviarla.')).toBeInTheDocument();
        expect(answerPqrs).not.toHaveBeenCalled();
    });

    test('sends an answer', async () => {
        // Arrange
        const user = userEvent.setup();
        answerPqrs.mockResolvedValue({
            data: {
                pqrs: item({
                    status: 'Answered',
                    answer: 'Gracias por tu sugerencia.',
                }),
            },
        });

        renderScreen();

        await screen.findByText('Mejora');

        // Act
        await user.type(screen.getByRole('textbox', { name: 'Respuesta: Mejora' }), '  Gracias por tu sugerencia.  ');
        await user.click(screen.getByRole('button', { name: 'Responder: Mejora' }));

        // Assert
        expect(answerPqrs).not.toHaveBeenCalled();
        expect(screen.getByRole('alertdialog')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Enviar respuesta' }));
        await waitFor(() => expect(answerPqrs).toHaveBeenCalledWith('pqrs-1', 'Gracias por tu sugerencia.'));

        expect(await screen.findByText(/fue enviada correctamente/)).toHaveFocus();
        expect(getAdminPqrs).toHaveBeenCalledTimes(2);
        expect(await screen.findByRole('textbox')).toHaveValue('');
    });
    test.each(['\u200b', '😀'.repeat(2001)])('an invalid answer gets focus (%#)', async (value) => {
        // Arrange
        renderScreen();
        const input = await screen.findByRole('textbox');

        // Act
        fireEvent.change(input, { target: { value } });
        fireEvent.click(screen.getByRole('button', { name: /^Responder:/ }));

        // Assert
        expect(input).toHaveAttribute('aria-invalid', 'true');
        expect(input).toHaveFocus();
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(answerPqrs).not.toHaveBeenCalled();
    });
});
describe('Stale data and duplicate actions (HU-37, #493)', () => {
    test.each([
        [409, 'PQRS_ALREADY_ANSWERED', /ya respondió/],
        [404, 'PQRS_NOT_FOUND', /ya no está disponible/],
    ])('stale action %s refreshes the inbox', async (status, code, text) => {
        // Arrange
        renderScreen();
        const button = await screen.findByRole('button', { name: /^Marcar/ });
        getAdminPqrs.mockResolvedValueOnce({ data: { pqrs: [] } });
        markPqrsInReview.mockRejectedValueOnce({ response: { status, data: { code } } });

        // Act
        fireEvent.click(button);

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(text);
        expect(await screen.findByText(text)).toHaveFocus();
        expect(getAdminPqrs).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole('button', { name: /^Responder:/ })).not.toBeInTheDocument();
    });
    test('a repeated click cannot start a second review or a reply', async () => {
        // Arrange
        renderScreen();
        const button = await screen.findByRole('button', { name: /^Marcar/ });
        markPqrsInReview.mockReturnValueOnce(new Promise(() => {}));

        // Act
        fireEvent.click(button);
        fireEvent.click(button);
        const reply = screen.getByRole('button', { name: /^Responder:/ });

        // Assert
        expect(reply).toHaveAttribute('aria-disabled', 'true');
        expect(button).toHaveAttribute('aria-disabled', 'true');
        fireEvent.click(reply);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(markPqrsInReview).toHaveBeenCalledTimes(1);
    });
    test('confirming twice sends one answer at the emoji limit', async () => {
        // Arrange
        renderScreen();
        const input = await screen.findByRole('textbox');
        fireEvent.change(input, { target: { value: '😀'.repeat(2000) } });
        expect(input).toHaveAccessibleDescription('2000 de 2000 caracteres');
        answerPqrs.mockReturnValueOnce(new Promise(() => {}));

        // Act
        fireEvent.click(screen.getByRole('button', { name: /^Responder:/ }));
        const send = screen.getByRole('button', { name: 'Enviar respuesta' });
        fireEvent.click(send);
        fireEvent.click(send);

        // Assert
        expect(answerPqrs).toHaveBeenCalledTimes(1);
    });
});
describe('Loading the inbox (HU-37, #493)', () => {
    test('retry restores the inbox after a failure', async () => {
        // Arrange
        getAdminPqrs.mockRejectedValueOnce({});
        renderScreen();

        // Act
        expect(await screen.findByRole('alert')).toBeInTheDocument();
        fireEvent.click(await screen.findByRole('button', { name: /Reintentar/ }));
        expect(screen.getByRole('heading', { name: 'Gestión de PQRS' })).toHaveFocus();

        // Assert
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(await screen.findByText('Mejora')).toBeInTheDocument();
    });
    test('a delayed response cannot overwrite a newer filter', async () => {
        // Arrange
        renderScreen();
        await screen.findByText('Mejora');
        let resolveOld;
        getAdminPqrs
            .mockReturnValueOnce(
                new Promise((resolve) => {
                    resolveOld = resolve;
                }),
            )
            .mockResolvedValueOnce({ data: { pqrs: [item({ subject: 'Actual', status: 'Answered' })] } });
        const select = screen.getByLabelText('Filtrar por estado');

        // Act
        fireEvent.change(select, { target: { value: 'New' } });
        fireEvent.change(select, { target: { value: 'Answered' } });
        await screen.findByText('Actual');

        // Assert
        expect(getAdminPqrs).toHaveBeenLastCalledWith('Answered');
        await act(async () => resolveOld({ data: { pqrs: [item()] } }));
        expect(screen.getByText('Actual')).toBeInTheDocument();
        expect(screen.queryByText('Mejora')).not.toBeInTheDocument();
    });
});

describe('PQRS dates and zone (HU-37, #493)', () => {
    test('shows both dates in Colombia on a computer in UTC and hides a missing zone id', async () => {
        // Arrange
        getAdminPqrs.mockResolvedValueOnce({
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

describe('Answer preview and field errors (HU-37, #493)', () => {
    test('a long preview is scrollable by keyboard and matches the submitted answer', async () => {
        // Arrange
        const user = userEvent.setup();
        const answer = 'Primera línea\n\t' + 'a'.repeat(1980);
        answerPqrs.mockResolvedValueOnce({});
        renderScreen();
        fireEvent.change(await screen.findByRole('textbox'), { target: { value: '  ' + answer + '  ' } });

        // Act
        await user.click(screen.getByRole('button', { name: /^Responder:/ }));
        const preview = screen.getByRole('region', { name: 'Respuesta que se enviará' });
        await user.tab({ shift: true });

        // Assert
        expect(preview).toHaveFocus();
        expect(preview).toHaveClass('max-h-40', 'overflow-y-auto', 'whitespace-pre-wrap', 'wrap-anywhere');
        expect(preview.textContent).toBe(answer);
        await user.click(screen.getByRole('button', { name: 'Enviar respuesta' }));
        await screen.findByText(/fue enviada correctamente/);
        expect(answerPqrs).toHaveBeenCalledWith('pqrs-1', preview.textContent);
    });

    test('a 400 error describes the answer until it is edited', async () => {
        // Arrange
        answerPqrs.mockRejectedValueOnce({ response: { status: 400, data: { code: 'VALIDATION_ERROR' } } });
        renderScreen();
        const input = await screen.findByRole('textbox');
        fireEvent.change(input, { target: { value: 'Gracias' } });

        // Act
        fireEvent.click(screen.getByRole('button', { name: /^Responder:/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Enviar respuesta' }));

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent(/Revisa la respuesta/);
        expect(input).toHaveFocus();
        expect(input).toHaveAccessibleDescription(/Revisa la respuesta/);
        expect(input).toHaveAttribute('aria-invalid', 'true');
        fireEvent.change(input, { target: { value: 'Gracias por escribirnos' } });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(input).toHaveAttribute('aria-invalid', 'false');
    });

    test('only new items can be marked for review', async () => {
        // Arrange
        getAdminPqrs.mockResolvedValueOnce({
            data: {
                pqrs: ['New', 'InReview', 'Answered'].map((status) => item({ id: status, subject: status, status })),
            },
        });

        // Act
        renderScreen();
        await screen.findByText('InReview');

        // Assert
        expect(screen.getAllByRole('button', { name: /^Marcar en revisión:/ })).toHaveLength(1);
        expect(screen.getByRole('button', { name: 'Marcar en revisión: New' })).not.toHaveAttribute('aria-disabled');
        expect(screen.getAllByRole('button', { name: /^Responder:/ })).toHaveLength(2);
    });
});

describe('Filter while loading or sending (HU-37, #493)', () => {
    test('a new filter hides the old list while it loads', async () => {
        // Arrange
        renderScreen();
        await screen.findByText('Mejora');
        getAdminPqrs.mockReturnValueOnce(new Promise(() => {}));

        // Act
        fireEvent.change(screen.getByLabelText('Filtrar por estado'), { target: { value: 'Answered' } });

        // Assert
        expect(screen.queryByText('Mejora')).not.toBeInTheDocument();
        expect(screen.getByText('Cargando PQRS…')).toBeInTheDocument();
    });

    test('the filter waits while an answer is sent', async () => {
        // Arrange
        answerPqrs.mockReturnValueOnce(new Promise(() => {}));
        renderScreen();
        const input = await screen.findByRole('textbox');
        fireEvent.change(input, { target: { value: 'Gracias' } });

        // Act
        fireEvent.click(screen.getByRole('button', { name: 'Responder: Mejora' }));
        fireEvent.click(screen.getByRole('button', { name: 'Enviar respuesta' }));

        // Assert
        await waitFor(() => expect(screen.getByLabelText('Filtrar por estado')).toBeDisabled());
    });

    test('an answer with an error has the red border of the other forms', async () => {
        // Arrange
        renderScreen();
        const input = await screen.findByRole('textbox');

        // Act
        fireEvent.click(screen.getByRole('button', { name: 'Responder: Mejora' }));

        // Assert
        expect(input).toHaveClass('border-danger');
        expect(screen.getByLabelText('Filtrar por estado')).toHaveClass('border-neutral-200');
    });
});
