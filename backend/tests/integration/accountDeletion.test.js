// #498: deleting the data of an account (Ley 1581 de 2012), as the terms 2.0
// promise. The person's data is searched in every text column of the
// database afterwards, so a table added later that keeps it fails here.
const path = require('path');
const { spawnSync } = require('child_process');
const request = require('supertest');
const { QueryTypes } = require('sequelize');
const {
    sequelize, Usuario, Vehiculo, Reserva, Pago, ParkingSpot, Rol, ZoneAdmin, TermsAcceptance, AdminActionLog,
    PasswordResetToken,
} = require('../../src/models');
const { recordAcceptance } = require('../../src/utils/termsAcceptances');
const mailer = require('../../src/utils/mailer');
const { waitForInvitations } = require('../../src/controllers/zoneAdminInvitation.controller');
const { deleteAccountData, deletedEmail } = require('../../src/services/accountDeletion');
const { app, createUser, createZone, adminToken, inMinutes, unique } = require('./helpers');

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

beforeEach(() => {
    for (const name of Object.keys(mailer)) jest.spyOn(mailer, name).mockResolvedValue();
});

afterEach(async () => {
    await waitForInvitations();
    jest.restoreAllMocks();
});

// A stay of the account that already ended, paid with a card
async function finishedStay(account, zone, vehicle, vehicleType) {
    const spot = await ParkingSpot.findOne({ where: { zoneId: zone.id, vehicleType, spotNumber: 1 } });
    const reserva = await Reserva.create({
        userId: account.usuario.id, vehicleId: vehicle.id, zoneId: zone.id, parkingSpotId: spot.id, spotNumber: 1,
        startTime: inMinutes(-180), endTime: inMinutes(-120), appliedHourlyRate: 2000, status: 'Finished',
        openEnded: false, finishedAt: inMinutes(-120),
    });
    await Pago.create({
        reservationId: reserva.id, type: 'initial', amount: 2000, paymentStatus: 'Paid', paymentMethod: 'card',
        cardLastFour: '4242', paidAt: inMinutes(-185),
    });
    return reserva;
}

// An account with every kind of data the terms 2.0 list: vehicles (one with
// stays and one without), a paid stay, a review, a PQRS, a parking request,
// an invitation it received and a link to recover its password
async function personWithData() {
    const account = await createUser();
    const id = unique();
    await account.usuario.update({ phone: `300${String(parseInt(id, 16)).padStart(7, '0').slice(-7)}` });
    const zone = await createZone(2, {
        vehicleTypes: [
            { vehicleType: 'car', totalSlots: 2, hourlyRate: 2000 },
            { vehicleType: 'bicycle', totalSlots: 2, hourlyRate: 500 },
        ],
    });
    const bicycle = await Vehiculo.create({
        vehicleType: 'bicycle', frameSerial: `SER${id}`.toUpperCase(), brand: 'GW', model: 'Lynx', color: 'Negro',
        visualDescription: `Canasta azul ${id}`, isDefault: false, userId: account.usuario.id,
    });
    const unused = await Vehiculo.create({
        plate: `ZZ${String(parseInt(id, 16) % 10000).padStart(4, '0')}`.slice(0, 6), vehicleType: 'motorcycle',
        brand: 'Yamaha', model: 'NMAX', color: 'Gris', isDefault: false, userId: account.usuario.id,
    });
    const carStay = await finishedStay(account, zone, account.vehiculo, 'car');
    await finishedStay(account, zone, bicycle, 'bicycle');

    const texts = {
        review: `Muy buen servicio ${id}`,
        pqrs: `La entrada estaba cerrada ${id}`,
        request: `Parqueadero ${id}`,
    };
    expect((await request(app).post(`/api/reservations/${carStay.id}/review`).set(bearer(account.token))
        .send({ rating: 5, comment: texts.review })).status).toBe(201);
    expect((await request(app).post('/api/pqrs').set(bearer(account.token))
        .send({ type: 'Complaint', subject: 'Acceso', message: texts.pqrs })).status).toBe(201);
    expect((await request(app).post('/api/zone-requests').set(bearer(account.token)).send({
        name: texts.request, address: 'Calle 10 # 5-20', latitude: 4.8133, longitude: -75.6961, open24h: true,
        vehicleTypes: [{ vehicleType: 'car', totalSlots: 3, hourlyRate: 3000 }],
        description: 'Parqueadero cubierto con vigilancia todo el día.',
    })).status).toBe(201);
    const admin = await adminToken();
    expect((await request(app).post(`/api/admin/zones/${zone.id}/invitations`).set(bearer(admin))
        .send({ email: account.usuario.email })).status).toBe(202);
    await waitForInvitations();
    expect((await request(app).post('/api/auth/forgot-password').send({ email: account.usuario.email })).status).toBe(200);
    // The link is saved after the answer goes out
    for (let i = 0; i < 50 && !(await PasswordResetToken.count({ where: { userId: account.usuario.id } })); i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(await PasswordResetToken.count({ where: { userId: account.usuario.id } })).toBe(1);
    await recordAcceptance(account.usuario.id, { acceptedAt: account.usuario.termsAcceptedAt, guardianConsentAt: null });

    const usuario = await Usuario.findByPk(account.usuario.id);
    return {
        account, zone, bicycle, unused, admin,
        // What identifies the person, as it was saved
        identifying: [
            usuario.email, usuario.fullName, usuario.documentNumber, usuario.phone, account.vehiculo.plate,
            unused.plate, bicycle.frameSerial, bicycle.visualDescription, texts.review, texts.pqrs, texts.request,
        ],
    };
}

// Every row of every table, to tell that nothing changed
async function snapshot() {
    const tables = await sequelize.query(
        "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'",
        { type: QueryTypes.SELECT },
    );
    const rows = await sequelize.query(`CHECKSUM TABLE ${tables.map((t) => `\`${t.name}\``).join(', ')}`, { type: QueryTypes.SELECT });
    return Object.fromEntries(rows.map((row) => [row.Table, row.Checksum]));
}

// How many times each value appears in any text column of the database
async function findInDatabase(values) {
    const columns = await sequelize.query(
        `SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND DATA_TYPE IN ('char', 'varchar', 'text', 'mediumtext', 'longtext', 'json')`,
        { type: QueryTypes.SELECT },
    );
    const found = [];
    for (const value of values) {
        for (const { t, c } of columns) {
            const [{ total }] = await sequelize.query(
                `SELECT COUNT(*) AS total FROM \`${t}\` WHERE \`${c}\` LIKE :pattern`,
                { replacements: { pattern: `%${value}%` }, type: QueryTypes.SELECT },
            );
            if (total > 0) found.push(`${value} in ${t}.${c}`);
        }
    }
    return found;
}

const tableCount = async (table, column, userId) => (await sequelize.query(
    `SELECT COUNT(*) AS total FROM ${table} WHERE ${column} = :userId`, { replacements: { userId }, type: QueryTypes.SELECT },
))[0].total;

describe('Deleting the data of an account (#498)', () => {
    test('nothing that identifies the person stays, and what the terms keep stays', async () => {
        // Arrange
        const { account, bicycle, unused, identifying } = await personWithData();
        const userId = account.usuario.id;
        const reservations = await Reserva.findAll({ where: { userId }, order: [['id', 'ASC']] });
        const acceptances = await TermsAcceptance.count({ where: { userId } });
        expect(await findInDatabase(identifying)).not.toEqual([]);

        // Act
        const result = await deleteAccountData({ email: account.usuario.email }, { apply: true });

        // Assert
        expect(result).toEqual({
            id: userId, applied: true,
            counts: {
                emailVerificationTokens: 0, passwordResetTokens: 1, pqrs: 1, zoneReviews: 1, zoneRequests: 1,
                zoneAdminInvitations: 1, zoneAdminInvitationsSent: 0, rejectedRequestLines: 0, vehiclesDeleted: 1, vehiclesAnonymized: 2, paymentsAnonymized: 2, account: 1,
            },
        });
        expect(await findInDatabase(identifying)).toEqual([]);
        const usuario = await Usuario.findByPk(userId);
        // A new password that nobody knows, hashed like the others
        expect(usuario.password).not.toBe(account.usuario.password);
        expect(usuario.password).toMatch(/^\$2b\$10\$.{53}$/);
        expect(usuario).toMatchObject({
            fullName: 'Cuenta eliminada', email: deletedEmail(userId), phone: null, documentNumber: null,
            isActive: false, documentType: 'CC', passwordVersion: account.usuario.passwordVersion + 1,
        });
        expect(usuario.termsVersion).toBe(account.usuario.termsVersion);
        expect(await TermsAcceptance.count({ where: { userId } })).toBe(acceptances);
        expect(acceptances).toBe(1);
        for (const [table, column] of [
            ['pqrs', 'user_id'], ['zone_reviews', 'user_id'], ['zone_requests', 'user_id'],
            ['zone_admin_invitations', 'invited_user_id'], ['password_reset_tokens', 'user_id'],
            ['email_verification_tokens', 'user_id'],
        ]) {
            expect(await tableCount(table, column, userId)).toBe(0);
        }
        expect(await Vehiculo.findByPk(unused.id, { paranoid: false })).toBeNull();
        // An ENUM sorts by its list: car before bicycle
        const kept = await Vehiculo.findAll({ where: { userId }, paranoid: false, order: [['vehicleType', 'ASC']] });
        expect(kept.map((v) => [v.vehicleType, v.plate, v.frameSerial, v.visualDescription, v.deletedAt !== null]))
            .toEqual([['car', 'ELIMINADA', null, null, true], ['bicycle', null, null, null, true]]);
        expect(kept.map((v) => v.id).sort()).toEqual([account.vehiculo.id, bicycle.id].sort());
        const after = await Reserva.findAll({ where: { userId }, order: [['id', 'ASC']] });
        expect(after.map((r) => r.toJSON())).toEqual(reservations.map((r) => r.toJSON()));
        const payments = await Pago.findAll({ where: { reservationId: reservations.map((r) => r.id) } });
        expect(payments.map((p) => [p.amount, p.paymentStatus, p.paymentMethod, p.cardLastFour]))
            .toEqual([['2000.00', 'Paid', 'card', null], ['2000.00', 'Paid', 'card', null]]);
    });

    test('an invitation it sent stays for the invited person, without who sent it', async () => {
        // Arrange: the account sent it while it administered the zone
        const { account, zone, admin } = await personWithData();
        const other = await createUser();
        expect((await request(app).post(`/api/admin/zones/${zone.id}/invitations`).set(bearer(admin))
            .send({ email: other.usuario.email })).status).toBe(202);
        await waitForInvitations();
        const [invitation] = await sequelize.query(
            'SELECT id FROM zone_admin_invitations WHERE invited_user_id = :id', { replacements: { id: other.usuario.id }, type: QueryTypes.SELECT },
        );
        await sequelize.query('UPDATE zone_admin_invitations SET invited_by = :by WHERE id = :id', {
            replacements: { by: account.usuario.id, id: invitation.id },
        });

        // Act
        const result = await deleteAccountData({ id: account.usuario.id }, { apply: true });

        // Assert
        expect(result.counts).toMatchObject({ zoneAdminInvitations: 1, zoneAdminInvitationsSent: 1 });
        const rows = await sequelize.query(
            'SELECT invited_user_id AS invited, invited_by AS sender FROM zone_admin_invitations WHERE id = :id',
            { replacements: { id: invitation.id }, type: QueryTypes.SELECT },
        );
        expect(rows).toEqual([{ invited: other.usuario.id, sender: null }]);
    });

    test('the line of a rejected parking request keeps what happened, without the name the person gave it', async () => {
        // Arrange: the request is rejected, so the change log has its name
        const account = await createUser();
        const name = `Parqueadero de Carlos ${unique()}`;
        const sent = await request(app).post('/api/zone-requests').set(bearer(account.token)).send({
            name, address: 'Calle 10 # 5-20', latitude: 4.8133, longitude: -75.6961, open24h: true,
            vehicleTypes: [{ vehicleType: 'car', totalSlots: 3, hourlyRate: 3000 }],
            description: 'Parqueadero cubierto con vigilancia todo el día.',
        });
        expect(sent.status).toBe(201);
        const [{ id: requestId }] = await sequelize.query(
            'SELECT id FROM zone_requests WHERE user_id = :userId', { replacements: { userId: account.usuario.id }, type: QueryTypes.SELECT },
        );
        expect((await request(app).post(`/api/admin/zone-requests/${requestId}/reject`).set(bearer(await adminToken()))
            .send({ reason: 'La dirección no corresponde al parqueadero.' })).status).toBe(200);
        expect(await findInDatabase([name])).toEqual([`${name} in admin_action_logs.details`, `${name} in zone_requests.name`]);

        // Act
        const result = await deleteAccountData({ id: account.usuario.id }, { apply: true });

        // Assert
        expect(result.counts).toMatchObject({ zoneRequests: 1, rejectedRequestLines: 1 });
        expect(await findInDatabase([name])).toEqual([]);
        const lines = await AdminActionLog.findAll({ where: { targetUserId: account.usuario.id, action: 'request_rejected' } });
        expect(lines.map((line) => line.details)).toEqual(['Request rejected']);
    });

    test('the dashboard keeps its numbers', async () => {
        // Arrange
        const { account, admin } = await personWithData();
        const read = async () => Promise.all(['dashboard?range=month', 'dashboard/reservations-by-zone?range=month',
            'dashboard/payments-status?range=month'].map(async (page) => {
            const res = await request(app).get(`/api/admin/${page}`).set(bearer(admin));
            expect(res.status).toBe(200);
            return res.body;
        }));
        const before = await read();

        // Act
        await deleteAccountData({ id: account.usuario.id }, { apply: true });

        // Assert
        expect(await read()).toEqual(before);
    });

    test('the account cannot sign in or use its session anymore', async () => {
        // Arrange
        const { account } = await personWithData();
        const { email } = account.usuario;

        // Act
        await deleteAccountData({ email }, { apply: true });

        // Assert
        const me = await request(app).get('/api/users/me').set(bearer(account.token));
        expect([me.status, me.body.code]).toEqual([403, 'ACCOUNT_DEACTIVATED']);
        expect((await request(app).post('/api/auth/login').send({ email, password: 'not-used' })).status).toBe(401);
    });

    test('running it twice changes nothing the second time', async () => {
        // Arrange
        const { account } = await personWithData();
        const { id, email } = account.usuario;
        await deleteAccountData({ email }, { apply: true });
        const before = await snapshot();

        // Act
        const again = await deleteAccountData({ id }, { apply: true });
        const byEmail = deleteAccountData({ email }, { apply: true });

        // Assert
        expect(again).toEqual({ id, alreadyDeleted: true });
        await expect(byEmail).rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
        expect(await snapshot()).toEqual(before);
    });

    test('without apply it says what would change and saves nothing', async () => {
        // Arrange
        const { account } = await personWithData();
        const before = await snapshot();

        // Act
        const result = await deleteAccountData({ email: account.usuario.email });

        // Assert
        expect(result).toMatchObject({ id: account.usuario.id, applied: false, counts: { account: 1, pqrs: 1, vehiclesDeleted: 1 } });
        expect(await snapshot()).toEqual(before);
    });
});

describe('Accounts that are refused, and nothing changes (#498)', () => {
    const roleId = async (name) => (await Rol.findOne({ where: { name } })).id;

    test.each([
        ['an administrator', 'ACCOUNT_NOT_USER', async (account) => account.usuario.update({ roleId: await roleId('admin') })],
        ['a zone administrator', 'ACCOUNT_NOT_USER', async (account, zone) => {
            await account.usuario.update({ roleId: await roleId('zone_admin') });
            await ZoneAdmin.create({ zoneId: zone.id, userId: account.usuario.id });
        }],
        ['a user who still has a row of a zone', 'ACCOUNT_NOT_USER', async (account, zone) => {
            await ZoneAdmin.create({ zoneId: zone.id, userId: account.usuario.id });
        }],
        ['an account with an Active reservation', 'USER_HAS_OPEN_RESERVATIONS', async (account, zone) => {
            const spot = await ParkingSpot.findOne({ where: { zoneId: zone.id, vehicleType: 'car', spotNumber: 2 } });
            await Reserva.create({
                userId: account.usuario.id, vehicleId: account.vehiculo.id, zoneId: zone.id, parkingSpotId: spot.id,
                spotNumber: 2, startTime: inMinutes(-30), endTime: inMinutes(30), appliedHourlyRate: 2000,
                status: 'Active', openEnded: false,
            });
        }],
        ['an account with a balance to pay', 'USER_HAS_OPEN_RESERVATIONS', async (account) => {
            const reserva = await Reserva.findOne({ where: { userId: account.usuario.id } });
            await Pago.create({ reservationId: reserva.id, type: 'balance', amount: 500, paymentStatus: 'Pending' });
        }],
    ])('%s', async (_name, code, prepare) => {
        // Arrange
        const { account, zone } = await personWithData();
        await prepare(account, zone);
        const before = await snapshot();

        // Act
        const result = deleteAccountData({ id: account.usuario.id }, { apply: true });

        // Assert
        await expect(result).rejects.toMatchObject({ code });
        expect(await snapshot()).toEqual(before);
    });

    test('the primary administrator', async () => {
        // Arrange
        const primary = await Usuario.findOne({ where: { isPrimaryAdmin: true } });
        const before = await snapshot();

        // Act
        const result = deleteAccountData({ id: primary.id }, { apply: true });

        // Assert
        await expect(result).rejects.toMatchObject({ code: 'ACCOUNT_NOT_USER' });
        expect(await snapshot()).toEqual(before);
    });

    test('an email without an account', async () => {
        await expect(deleteAccountData({ email: `nadie.${unique()}@correo.test` }, { apply: true }))
            .rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
    });
});

describe('The script (#498)', () => {
    const script = path.join(__dirname, '../../scripts/delete-account-data.js');
    const runScript = (...args) => spawnSync(process.execPath, [script, ...args], {
        env: { ...process.env, DOTENV_CONFIG_QUIET: 'true' }, encoding: 'utf8', timeout: 60000,
    });

    test('without one email or id it shows how to use it', () => {
        const result = runScript('--confirm');
        expect(result.status).toBe(2);
        expect(result.stderr).toContain('Usage: node scripts/delete-account-data.js <email or id> [--confirm]');
    });

    test('without --confirm it saves nothing, and with it the data is deleted', async () => {
        // Arrange
        const { account } = await personWithData();
        const before = await snapshot();

        // Act
        const dry = runScript(account.usuario.email);
        const afterDry = await snapshot();
        const real = runScript(account.usuario.email, '--confirm');

        // Assert
        expect(dry.status).toBe(0);
        expect(dry.stdout).toContain('Nothing was saved. Run it again with --confirm to delete it');
        expect(afterDry).toEqual(before);
        expect(real.status).toBe(0);
        expect(real.stdout).toContain(`Done: the data of the account ${account.usuario.id} was deleted`);
        expect((await Usuario.findByPk(account.usuario.id)).email).toBe(deletedEmail(account.usuario.id));
    });

    test('a refused account ends with code 1 and its reason', async () => {
        // Arrange
        const { account } = await personWithData();
        await account.usuario.update({ roleId: (await Rol.findOne({ where: { name: 'admin' } })).id });

        // Act
        const result = runScript(account.usuario.id, '--confirm');

        // Assert
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Refused (ACCOUNT_NOT_USER): The account has the role "admin": change it to "user" first. Nothing changed');
    });
});

// The change log keeps its lines: they point to the account, which no
// longer says who it was
test('the change log keeps the lines of the account (#498)', async () => {
    // Arrange
    const { account } = await personWithData();
    const lines = await AdminActionLog.count({ where: { targetUserId: account.usuario.id } });

    // Act
    await deleteAccountData({ id: account.usuario.id }, { apply: true });

    // Assert
    expect(lines).toBe(1);
    expect(await AdminActionLog.count({ where: { targetUserId: account.usuario.id } })).toBe(lines);
});
