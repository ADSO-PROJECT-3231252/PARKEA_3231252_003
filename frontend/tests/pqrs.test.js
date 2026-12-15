import { render, screen, waitFor } from '@testing-library/react';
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

test('shows the PQRS form and its character counters', async () => {
    renderScreen();

    expect(await screen.findByRole('heading', { name: 'PQRS' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tipo *')).toBeInTheDocument();
    expect(screen.getByLabelText('Asunto *')).toHaveAttribute('maxLength', '100');
    expect(screen.getByLabelText('Mensaje *')).toHaveAttribute('maxLength', '2000');
    expect(screen.getByText('0 / 2000')).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'Centro' })).toBeInTheDocument();
});

test('sends a PQRS with its optional zone', async () => {
    const user = userEvent.setup();

    createPqrs.mockResolvedValue({
        data: {
            pqrs: item(),
        },
    });

    renderScreen();

    await user.selectOptions(screen.getByLabelText('Tipo *'), 'Complaint');
    await user.type(screen.getByLabelText('Asunto *'), 'Acceso');
    await user.type(
        screen.getByLabelText('Mensaje *'),
        'La entrada estaba cerrada.',
    );

    await screen.findByRole('option', { name: 'Centro' });

    await user.selectOptions(
        screen.getByLabelText(/Zona relacionada/),
        'zone-1',
    );

    await user.click(
        screen.getByRole('button', { name: 'Enviar PQRS' }),
    );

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

test('shows the user PQRS with its status and answer', async () => {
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

    renderScreen();

    expect(await screen.findByText('Acceso')).toBeInTheDocument();
    expect(screen.getByText('Respondida')).toBeInTheDocument();
    expect(
        screen.getByText('La situación fue revisada.'),
    ).toBeInTheDocument();
});

test('does not send an empty PQRS', async () => {
    const user = userEvent.setup();

    renderScreen();

    await screen.findByRole('heading', { name: 'PQRS' });

    await user.click(
        screen.getByRole('button', { name: 'Enviar PQRS' }),
    );

    expect(
        await screen.findByText('Escribe un asunto.'),
    ).toBeInTheDocument();

    expect(screen.getByText('Escribe el mensaje.')).toBeInTheDocument();
    expect(createPqrs).not.toHaveBeenCalled();
});
