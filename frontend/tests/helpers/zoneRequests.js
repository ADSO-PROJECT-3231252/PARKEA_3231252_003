// #485 (HU-33): the requests to register a parking lot as
// GET /admin/zone-requests sends them, for the tests of "Solicitudes"
export const request = (fields = {}) => ({
    id: 1,
    name: 'Parqueadero La Pradera',
    address: 'Calle 26 # 12-40, Dosquebradas',
    latitude: '4.8391000',
    longitude: '-75.6721000',
    open24h: false,
    contactPhone: '3104567890',
    nit: '900123456-8',
    description: 'Parqueadero cubierto con vigilancia.',
    status: 'Pending',
    rejectionReason: null,
    reviewedAt: null,
    created_at: '2026-12-12T14:41:00.000Z',
    schedule: [1, 2, 3, 4, 5].map((day) => ({ day, opensAt: '06:00', closesAt: '20:00' })),
    vehicleTypes: [{ vehicleType: 'car', totalSlots: 20, hourlyRate: 3000 }],
    user: { id: 'user-9', fullName: 'Carlos Mejía', email: 'carlos@correo.test', phone: '3152223344' },
    ...fields,
});

export const answer = ({ requests = [request()], total = requests.length, pendingCount = 1 } = {}) => ({
    data: { requests, total, page: 1, limit: 20, pendingCount },
});

