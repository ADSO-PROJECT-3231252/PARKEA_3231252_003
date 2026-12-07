const request = require('supertest');
const { Vehiculo } = require('../../src/models');
const { app, createUser, unique } = require('./helpers');

// #427: an old motorcycle plate, typed with a space or a hyphen, against the
// real database
describe('Old motorcycle plates (#427)', () => {
    test('a plate typed with a space is saved clean, and typed again with a hyphen is already registered', async () => {
        // Arrange: three letters of its own (the 16 digits of the hex text
        // become the letters a to p) and the two digits of an old plate
        const letters = [...unique().slice(0, 3)].map((digit) => String.fromCharCode(97 + parseInt(digit, 16))).join('');
        const plate = `${letters.toUpperCase()}95`;
        const owner = await createUser();
        const other = await createUser();
        const register = (token, body) => request(app)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${token}`)
            .send({ vehicleType: 'motorcycle', brand: 'Yamaha', model: 'DT 125', color: 'Azul', ...body });

        // Act
        const first = await register(owner.token, { plate: `${letters} 95` });
        const again = await register(other.token, { plate: `${letters.toUpperCase()}-95` });
        const asCar = await register(other.token, { plate, vehicleType: 'car', brand: 'Mazda' });

        // Assert
        expect(first.status).toBe(201);
        expect(first.body.vehicle.plate).toBe(plate);
        expect(await Vehiculo.count({ where: { plate } })).toBe(1);
        expect(again.status).toBe(409);
        expect(again.body.code).toBe('PLATE_ALREADY_REGISTERED');
        expect(asCar.status).toBe(400);
        expect(asCar.body.code).toBe('INVALID_PLATE_FORMAT');
    });
});
