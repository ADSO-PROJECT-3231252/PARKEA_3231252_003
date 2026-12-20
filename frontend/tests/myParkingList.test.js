import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import MyParking from '../src/pages/MyParking';
import { getAllZones } from '../src/services/zoneService';

// The screen does not call the real API
jest.mock('../src/services/zoneService', () => ({
    getAllZones: jest.fn(),
}));

// #487 (HU-34 AC-01): "Mi parqueadero" lists the zones of the zone
// administrator (GET /zones/all only brings them theirs), with their status
// and their free spots now; with one zone it opens it directly.

const CENTRO = {
    id: 'zone-1',
    name: 'Parqueadero La Pradera',
    address: 'Carrera 16 # 25-40, Dosquebradas',
    isActive: true,
    open24h: true,
    schedule: [],
    totalSlots: 28,
    availableSlots: 20,
    vehicleTypes: [
        { vehicleType: 'motorcycle', totalSlots: 8, availableSlots: 6, hourlyRate: 1500, isAccepting: true },
        { vehicleType: 'truck', totalSlots: 4, availableSlots: 4, hourlyRate: 6000, isAccepting: false },
        { vehicleType: 'car', totalSlots: 20, availableSlots: 14, hourlyRate: 3000, isAccepting: true },
    ],
};
const LAGO = {
    id: 'zone-2',
    name: 'Parqueadero El Lago',
    address: 'Avenida 30 de Agosto # 40-12, Pereira',
    isActive: false,
    open24h: true,
    schedule: [],
    totalSlots: 10,
    availableSlots: 0,
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 10, availableSlots: 0, hourlyRate: 2500, isAccepting: true }],
};

function Where() {
    const { pathname } = useLocation();
    return <p>{`Página ${pathname}`}</p>;
}

function renderList() {
    render(
        <MemoryRouter initialEntries={['/my-parking']}>
            <Routes>
                <Route path="/my-parking" element={<MyParking />} />
                <Route path="/my-parking/zones/:id" element={<Where />} />
            </Routes>
        </MemoryRouter>,
    );
}

const cardOf = (name) => screen.getByRole('link', { name }).closest('article');

beforeEach(() => {
    jest.clearAllMocks();
});

describe('"Mi parqueadero": the zones of the zone administrator (#487)', () => {
    test('lists their zones, each one a link to its page', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [CENTRO, LAGO] } });

        // Act
        renderList();

        // Assert
        expect(screen.getByText('Cargando tus zonas…')).toBeInTheDocument();
        expect(await screen.findByRole('link', { name: 'Parqueadero La Pradera' })).toHaveAttribute('href', '/my-parking/zones/zone-1');
        expect(screen.getByRole('link', { name: 'Parqueadero El Lago' })).toHaveAttribute('href', '/my-parking/zones/zone-2');
        expect(screen.getByText('2 zonas a tu cargo')).toBeInTheDocument();
        expect(getAllZones).toHaveBeenCalledTimes(1);
    });

    test('each zone shows its status, its address, its hours and its free spots now (AC-01)', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [CENTRO, LAGO] } });

        // Act
        renderList();

        // Assert
        await screen.findByRole('link', { name: 'Parqueadero La Pradera' });
        const centro = cardOf('Parqueadero La Pradera');
        expect(within(centro).getByText('Activa')).toBeInTheDocument();
        expect(centro).toHaveTextContent('Carrera 16 # 25-40, Dosquebradas');
        expect(centro).toHaveTextContent('Abierta 24 horas');
        expect(centro).toHaveTextContent('Cupos libres ahora20 de 28,Disponible');

        const lago = cardOf('Parqueadero El Lago');
        expect(within(lago).getByText('Inactiva')).toBeInTheDocument();
        expect(lago).toHaveTextContent('0 de 10,Llena');
    });

    test('the types go in the order of every screen, and a type turned off says so', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [CENTRO, LAGO] } });

        // Act
        renderList();

        // Assert
        await screen.findByRole('link', { name: 'Parqueadero La Pradera' });
        const types = within(within(cardOf('Parqueadero La Pradera')).getByRole('list', { name: 'Cupos libres por tipo de vehículo' })).getAllByRole('listitem');
        expect(types.map((item) => item.textContent)).toEqual([
            'Carro:14 de 20 libres',
            'Moto:6 de 8 libres',
            'Vehículo pesado:No recibe reservas nuevas',
        ]);
    });

    test('with one zone it opens it directly', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [CENTRO] } });

        // Act
        renderList();

        // Assert
        expect(await screen.findByText('Página /my-parking/zones/zone-1')).toBeInTheDocument();
    });

    test('without zones it says so', async () => {
        // Arrange
        getAllZones.mockResolvedValue({ data: { zones: [] } });

        // Act
        renderList();

        // Assert
        expect(await screen.findByRole('heading', { name: 'No administras ninguna zona en este momento' })).toBeInTheDocument();
        // HU-38 (#494) AC-05: also after the super admin removed the last one
        expect(screen.getByText('Si te invitan a una zona o te aprueban una solicitud, la verás aquí.')).toBeInTheDocument();
    });

    test('a failed reading says why and can be repeated', async () => {
        // Arrange
        getAllZones.mockRejectedValueOnce(new Error('Network Error'));
        getAllZones.mockResolvedValue({ data: { zones: [CENTRO, LAGO] } });
        const user = userEvent.setup();
        renderList();
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('No pudimos cargar tus zonas.');

        // Act
        await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));

        // Assert
        expect(await screen.findByRole('link', { name: 'Parqueadero La Pradera' })).toBeInTheDocument();
        expect(getAllZones).toHaveBeenCalledTimes(2);
    });
});
