// #428: a bicycle and a motocarro reserve and pay, against a real MySQL
// database. Each one gets a spot of its own type, at the rate of its type,
// and the bicycle, which has no plate, shows in the confirmation and in the
// list of the reservations with no plate.
const request = require('supertest');
const { Reserva } = require('../../src/models');
const { app, inMinutes, unique, createUser, createZone, reserve } = require('./helpers');

const asUser = (cuenta, req) => req.set('Authorization', `Bearer ${cuenta.token}`);
const registerVehicle = (cuenta, body) => asUser(cuenta, request(app).post('/api/vehicles')).send({ brand: 'GW', model: 'Zeus', color: 'Negro', ...body });
const pay = (cuenta, reservationId) => asUser(cuenta, request(app).post(`/api/payments/${reservationId}`)).send({ paymentMethod: 'pse' });

// A motocarro plate that no other test uses: three digits and three letters
function motocarroPlate() {
    const n = parseInt(unique(), 16);
    const letters = [0, 1, 2].map((i) => String.fromCharCode(65 + (Math.floor(n / 1000 / 26 ** i) % 26))).join('');
    return `${String(n % 1000).padStart(3, '0')}${letters}`;
}

const START = () => inMinutes(60).toISOString();
const END = () => inMinutes(180).toISOString();

describe('Reserving and paying with a bicycle and a motocarro (#428)', () => {
    let zona;

    beforeAll(async () => {
        // One spot of each type, so a type with its spot taken has none left
        zona = await createZone(0, {
            vehicleTypes: [
                { vehicleType: 'car', totalSlots: 1, hourlyRate: 2000 },
                { vehicleType: 'bicycle', totalSlots: 1, hourlyRate: 500 },
                { vehicleType: 'tricycle', totalSlots: 1, hourlyRate: 1500 },
            ],
        });
    });

    test('a bicycle gets the bicycle spot at its rate, pays, and is shown with no plate', async () => {
        // Arrange
        const cuenta = await createUser();
        const bicycle = (await registerVehicle(cuenta, { vehicleType: 'bicycle', visualDescription: 'Canasta delantera', frameSerial: `WTU-${unique()}` })).body.vehicle;

        // Act
        const reserved = await reserve(cuenta, zona, START(), END(), { vehicleId: bicycle.id });
        const { id } = reserved.body.reservation;
        const paid = await pay(cuenta, id);
        const detail = await asUser(cuenta, request(app).get(`/api/reservations/${id}`));
        const listed = (await asUser(cuenta, request(app).get('/api/reservations'))).body.reservations.find((item) => item.id === id);

        // Assert
        expect(reserved.status).toBe(201);
        expect(reserved.body.reservation).toMatchObject({ spotVehicleType: 'bicycle', spotNumber: 1, appliedHourlyRate: '500.00' });
        expect(paid.status).toBe(201);
        expect(Number(paid.body.payment.amount)).toBe(1000);
        expect((await Reserva.findByPk(id)).status).toBe('Active');
        const shown = { id: bicycle.id, plate: null, vehicleType: 'bicycle', frameSerial: bicycle.frameSerial, brand: 'GW', model: 'Zeus', color: 'Negro' };
        expect(detail.body.reservation.vehicle).toEqual(shown);
        expect(listed.vehicle).toEqual(shown);
    });

    test('a motocarro gets the motocarro spot at its rate and pays', async () => {
        // Arrange
        const cuenta = await createUser();
        const motocarro = (await registerVehicle(cuenta, { vehicleType: 'tricycle', brand: 'Bajaj', model: 'RE', plate: motocarroPlate() })).body.vehicle;

        // Act
        const reserved = await reserve(cuenta, zona, START(), END(), { vehicleId: motocarro.id });
        const paid = await pay(cuenta, reserved.body.reservation.id);

        // Assert
        expect(reserved.status).toBe(201);
        expect(reserved.body.reservation).toMatchObject({ spotVehicleType: 'tricycle', spotNumber: 1, appliedHourlyRate: '1500.00' });
        expect(paid.status).toBe(201);
        expect(Number(paid.body.payment.amount)).toBe(3000);
    });

    test('with the only bicycle spot taken, another bicycle finds no spot for those hours, while the car spot is still free', async () => {
        // Arrange
        const cuenta = await createUser();
        const bicycle = (await registerVehicle(cuenta, { vehicleType: 'bicycle', visualDescription: 'Roja con parrilla' })).body.vehicle;

        // Act
        const otherBicycle = await reserve(cuenta, zona, START(), END(), { vehicleId: bicycle.id });
        const car = await reserve(cuenta, zona, START(), END());

        // Assert
        expect(otherBicycle.status).toBe(409);
        expect(otherBicycle.body.code).toBe('NO_SPOTS_AVAILABLE');
        expect(car.status).toBe(201);
        expect(car.body.reservation.spotVehicleType).toBe('car');
    });

    test('a zone without motocarros answers 409 VEHICLE_TYPE_NOT_ACCEPTED to a motocarro', async () => {
        // Arrange
        const carsOnly = await createZone(2);
        const cuenta = await createUser();
        const motocarro = (await registerVehicle(cuenta, { vehicleType: 'tricycle', brand: 'Bajaj', model: 'RE', plate: motocarroPlate() })).body.vehicle;

        // Act
        const res = await reserve(cuenta, carsOnly, START(), END(), { vehicleId: motocarro.id });

        // Assert
        expect(res.status).toBe(409);
        expect(res.body).toMatchObject({ code: 'VEHICLE_TYPE_NOT_ACCEPTED', vehicleType: 'tricycle', acceptedTypes: ['car'] });
    });
});
