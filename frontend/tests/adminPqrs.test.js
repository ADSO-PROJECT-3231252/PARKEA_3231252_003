import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminPqrs from '../src/pages/AdminPqrs';
import {
    answerPqrs,
    getAdminPqrs,
    markPqrsInReview,
} from '../src/services/pqrsService';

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

test('loads the administrator inbox and filters by status', async () => {
    const user = userEvent.setup();
    renderScreen();

    expect(await screen.findByText('Mejora')).toBeInTheDocument();

    await user.selectOptions(
        screen.getByLabelText('Filtrar por estado'),
        'InReview',
    );

    await waitFor(() =>
        expect(getAdminPqrs).toHaveBeenLastCalledWith('InReview'),
    );
});

test('marks a new PQRS as in review', async () => {
    const user = userEvent.setup();
    markPqrsInReview.mockResolvedValue({ data: { pqrs: item({ status: 'InReview' }) } });
    renderScreen();

    await screen.findByText('Mejora');
    await user.click(screen.getByRole('button', { name: 'Marcar en revisión' }));

    await waitFor(() =>
        expect(markPqrsInReview).toHaveBeenCalledWith('pqrs-1'),
    );
});

test('requires an answer before sending it', async () => {
    const user = userEvent.setup();
    renderScreen();

    await screen.findByText('Mejora');
    await user.click(screen.getByRole('button', { name: 'Responder' }));

    expect(await screen.findByText('Escribe una respuesta antes de enviarla.')).toBeInTheDocument();
    expect(answerPqrs).not.toHaveBeenCalled();
});

test('sends an answer', async () => {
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
    await user.type(screen.getByLabelText('Respuesta'), 'Gracias por tu sugerencia.');
    await user.click(screen.getByRole('button', { name: 'Responder' }));

    await waitFor(() =>
        expect(answerPqrs).toHaveBeenCalledWith(
            'pqrs-1',
            'Gracias por tu sugerencia.',
        ),
    );
});
