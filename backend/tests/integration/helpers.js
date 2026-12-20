// #373: what the integration tests need to prepare their data in the test
// database. Every test creates its own accounts and zones, with names of its
// own, so the tests never depend on each other.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../../src/app');
const { Usuario, Rol, Vehiculo, Zona } = require('../../src/models');
const { TERMS_VERSION } = require('../../src/constants/terms');

const MINUTE_MS = 60 * 1000;

// A date `minutes` from now
const inMinutes = (minutes) => new Date(Date.now() + minutes * MINUTE_MS);

// A short text that no other test uses, for names, emails and plates
const unique = () => crypto.randomBytes(4).toString('hex');

// A token like the one of a sign-in (auth.controller.js)
function tokenFor(usuario, rol) {
    return jwt.sign({ id: usuario.id, email: usuario.email, rol, pv: usuario.passwordVersion }, process.env.JWT_SECRET);
}

// A verified account with the user role and one car. The password is never
// used: the tests sign their tokens.
async function createUser() {
    const rol = await Rol.findOne({ where: { name: 'user' } });
    const id = unique();
    const usuario = await Usuario.create({
        fullName: `Usuario ${id}`,
        email: `usuario.${id}@correo.test`,
        password: 'not-used',
        documentType: 'CC',
        documentNumber: String(parseInt(id, 16)).padStart(10, '1').slice(0, 10),
        roleId: rol.id,
        emailVerifiedAt: new Date(),
        // #376: an account that accepted the current terms
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(),
    });
    // A plate from the number of the id: its last 3 digits, and the next
    // digits in base 26 for the 3 letters, so two ids give the same plate
    // only once in 17 million (with only the letters a to f of the id, it
    // happened in about 2 runs of every 100)
    const n = parseInt(id, 16);
    const letters = [0, 1, 2].map((i) => String.fromCharCode(65 + (Math.floor(n / 1000 / 26 ** i) % 26))).join('');
    const vehiculo = await Vehiculo.create({
        plate: `${letters}${String(n % 1000).padStart(3, '0')}`,
        vehicleType: 'car',
        brand: 'Mazda',
        model: '3',
        color: 'Rojo',
        isDefault: true,
        userId: usuario.id,
    });
    return { usuario, vehiculo, token: tokenFor(usuario, 'user') };
}

// The administrator of the seeders. #348: the primary one, which can never
// be deactivated or lose its role, since some tests create other
// administrators and change them
async function adminToken() {
    const admin = await Usuario.findOne({ where: { isPrimaryAdmin: true }, include: [{ model: Rol, as: 'role', where: { name: 'admin' } }] });
    // #376: the seeder creates it without the terms, as on the published
    // site; it accepts them like at its first sign-in
    if (admin.termsVersion !== TERMS_VERSION) {
        await admin.update({ termsVersion: TERMS_VERSION, termsAcceptedAt: new Date() });
    }
    return tokenFor(admin, 'admin');
}

// A zone open 24 hours, created through the API like the administrator does,
// so it gets its numbered spots. HU-31: `totalSlots` car spots at $2000 an
// hour, or the `vehicleTypes` given.
async function createZone(totalSlots, { vehicleTypes = [{ vehicleType: 'car', totalSlots, hourlyRate: 2000 }] } = {}) {
    const res = await request(app)
        .post('/api/zones')
        .set('Authorization', `Bearer ${await adminToken()}`)
        .send({
            name: `Zona ${unique()}`,
            address: 'Calle 1 # 2-3',
            latitude: 4.8133,
            longitude: -75.6961,
            vehicleTypes,
            open24h: true,
        });
    if (res.status !== 201) throw new Error(`The zone was not created: ${res.status} ${JSON.stringify(res.body)}`);
    return Zona.findByPk(res.body.zone.id);
}

// #502, #546: holds every call to Model.create until `count` of them are
// waiting (or 5 seconds passed), so every request has done the rest of its
// transaction before any of them saves its row: the order that ended in a
// deadlock when the old links of an account were expired by user_id.
// waiting() says how many were held when they were let go.
function holdCreatesUntil(Model, count) {
    const create = Model.create.bind(Model);
    let held = 0;
    let heldWhenReleased = 0;
    let release;
    const released = new Promise((resolve) => { release = resolve; });
    const letGo = () => {
        heldWhenReleased = held;
        release();
    };
    const timer = setTimeout(letGo, 5000);
    jest.spyOn(Model, 'create').mockImplementation(async (...args) => {
        held += 1;
        if (held === count) {
            clearTimeout(timer);
            letGo();
        }
        await released;
        return create(...args);
    });
    return { waiting: () => heldWhenReleased };
}

// #502, #546: `count` accounts whose ids come one after the other in a
// user_id index, each with the id of its old link. The old link of every
// other account sorts before any new link of that account and the rest sort
// after, so every new link goes into the gap between two neighbors. With an
// update by user_id, two neighbors each locked the gap where the other one
// then inserted its link, and one of them ended in a deadlock in every run.
function neighborIds(count) {
    const prefix = unique();
    const number = (i, length) => String(i).padStart(length, '0');
    return Array.from({ length: count }, (_, i) => ({
        userId: `${prefix}-0000-4000-8000-${number(i, 12)}`,
        linkId: i % 2 === 0
            ? `00000000-0000-4000-8000-${prefix}${number(i, 4)}`
            : `ffffffff-ffff-4fff-bfff-${prefix}${number(i, 4)}`,
    }));
}

// POST /api/reservations for the car of `cuenta`
function reserve(cuenta, zona, startTime, endTime, extra = {}) {
    return request(app)
        .post('/api/reservations')
        .set('Authorization', `Bearer ${cuenta.token}`)
        .send({ zoneId: zona.id, vehicleId: cuenta.vehiculo.id, startTime, endTime, ...extra });
}

module.exports = { app, inMinutes, unique, createUser, adminToken, createZone, reserve, holdCreatesUntil, neighborIds, MINUTE_MS };
