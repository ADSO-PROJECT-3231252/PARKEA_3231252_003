const request = require('supertest');
const { Vehiculo } = require('../../src/models');
const { app, createUser, unique } = require('./helpers');

// #428: bicycles without a plate and their frame serial, against the real
// database
const BICYCLE = { vehicleType: 'bicycle', brand: 'GW', model: 'Zeus', color: 'Negro', visualDescription: 'Canasta delantera' };

const register = (token, body) => request(app).post('/api/vehicles').set('Authorization', `Bearer ${token}`).send({ ...BICYCLE, ...body });
const edit = (token, id, body) => request(app).put(`/api/vehicles/${id}`).set('Authorization', `Bearer ${token}`).send(body);
const remove = (token, id) => request(app).delete(`/api/vehicles/${id}`).set('Authorization', `Bearer ${token}`);
// A serial that no other test uses
const newSerial = () => `WTU-${unique().toUpperCase()}`;

afterEach(() => {
    jest.restoreAllMocks();
});

describe('Bicycles on MySQL (#428)', () => {
    test('a user registers two bicycles without a plate, and both are saved with no plate', async () => {
        // Arrange
        const owner = await createUser();

        // Act
        const first = await register(owner.token, {});
        const second = await register(owner.token, { frameSerial: newSerial().toLowerCase() });

        // Assert
        expect([first.status, second.status]).toEqual([201, 201]);
        // Each one by its id: created_at keeps only seconds, so both can have the same
        const saved = [await Vehiculo.findByPk(first.body.vehicle.id), await Vehiculo.findByPk(second.body.vehicle.id)];
        expect(saved.map((bicycle) => bicycle.plate)).toEqual([null, null]);
        expect(saved.map((bicycle) => bicycle.frameSerial)).toEqual([null, second.body.vehicle.frameSerial]);
        expect(second.body.vehicle.frameSerial).toMatch(/^WTU-[0-9A-F]{8}$/);
    });

    test('a serial of another user answers 409 FRAME_SERIAL_ALREADY_REGISTERED, also when the unique index is what stops it', async () => {
        // Arrange
        const serial = newSerial();
        const owner = await createUser();
        const other = await createUser();
        expect((await register(owner.token, { frameSerial: serial })).status).toBe(201);

        // Act: the second one is first found by the check, and then, as when
        // two requests arrive together, only by the index of MySQL
        const found = await register(other.token, { frameSerial: serial });
        const findOne = Vehiculo.findOne.bind(Vehiculo);
        jest.spyOn(Vehiculo, 'findOne').mockImplementation((options) => (options?.where?.frameSerial ? Promise.resolve(null) : findOne(options)));
        const byTheIndex = await register(other.token, { frameSerial: serial });

        // Assert
        expect(found.status).toBe(409);
        expect(found.body.code).toBe('FRAME_SERIAL_ALREADY_REGISTERED');
        expect(byTheIndex.status).toBe(409);
        expect(byTheIndex.body.code).toBe('FRAME_SERIAL_ALREADY_REGISTERED');
        expect(await Vehiculo.count({ where: { frameSerial: serial } })).toBe(1);
    });

    test('the serial of a deleted bicycle can be used again', async () => {
        // Arrange
        const serial = newSerial();
        const owner = await createUser();
        const first = await register(owner.token, { frameSerial: serial });
        expect((await remove(owner.token, first.body.vehicle.id)).status).toBe(200);

        // Act
        const again = await register(owner.token, { frameSerial: serial });

        // Assert
        expect(again.status).toBe(201);
    });

    test('a bicycle is edited: its serial is changed, kept and removed, and it cannot become a car (#429)', async () => {
        // Arrange
        const serial = newSerial();
        const owner = await createUser();
        const { id } = (await register(owner.token, {})).body.vehicle;

        // Act
        const added = await edit(owner.token, id, { ...BICYCLE, frameSerial: serial });
        const kept = await edit(owner.token, id, { ...BICYCLE, color: 'Rojo' });
        const afterKept = await Vehiculo.findByPk(id);
        const removed = await edit(owner.token, id, { ...BICYCLE, frameSerial: '' });
        const toCar = await edit(owner.token, id, { ...BICYCLE, vehicleType: 'car' });

        // Assert
        expect([added.status, kept.status, removed.status]).toEqual([200, 200, 200]);
        expect(afterKept).toMatchObject({ frameSerial: serial, color: 'Rojo' });
        const saved = await Vehiculo.findByPk(id);
        expect(saved).toMatchObject({ plate: null, frameSerial: null, vehicleType: 'bicycle' });
        expect(toCar.status).toBe(400);
        expect(toCar.body).toMatchObject({ code: 'VEHICLE_FIELD_LOCKED', fields: ['vehicleType'] });
    });

    test('a car cannot become a bicycle (#429), and a motocarro is registered with its plate', async () => {
        // Arrange
        const owner = await createUser();
        const digits = String(parseInt(unique(), 16) % 1000).padStart(3, '0');
        const letters = [...unique().slice(0, 3)].map((digit) => String.fromCharCode(65 + parseInt(digit, 16))).join('');

        // Act
        const toBicycle = await edit(owner.token, owner.vehiculo.id, { ...BICYCLE, brand: 'Mazda' });
        const tricycle = await register(owner.token, { vehicleType: 'tricycle', brand: 'Bajaj', plate: `${digits} ${letters.toLowerCase()}`, visualDescription: undefined });

        // Assert
        expect(toBicycle.status).toBe(400);
        expect(toBicycle.body).toMatchObject({ code: 'VEHICLE_FIELD_LOCKED', fields: ['vehicleType'] });
        expect((await Vehiculo.findByPk(owner.vehiculo.id)).vehicleType).toBe('car');
        expect(tricycle.status).toBe(201);
        expect(tricycle.body.vehicle).toMatchObject({ plate: `${digits}${letters}`, vehicleType: 'tricycle', frameSerial: null });
    });
});
