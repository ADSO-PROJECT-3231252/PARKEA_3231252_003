// HU-32: the zone_admin role in the roles seeder, and the demo zone
// administrator, only in the demo mode of the seeders and only on a database
// of this computer (like the demo administrator, #370)
const express = require('express');
const request = require('supertest');
const rolesSeeder = require('../src/seeders/20260729041938-demo-roles');
const seeder = require('../src/seeders/20261211100000-demo-zone-admin');
const { DEMO_PASSWORD_HASH } = require('../src/seeders/20260808234824-demo-primary-admin');
const { validateRegister } = require('../src/middlewares/auth.validator');
const { TERMS_VERSION } = require('../src/constants/terms');

const ROLE_ID = 'a1b2c3d4-0000-0000-0000-000000000003';
const ZONE_ID = '50000000-0000-4000-8000-000000000001';

// A queryInterface that answers the role and the zone it is given, and
// keeps what the seeder writes and deletes
function fakeQueryInterface({ host = 'localhost', role = ROLE_ID, zone = ZONE_ID } = {}) {
    return {
        bulkInsert: jest.fn(async () => {}),
        bulkDelete: jest.fn(async () => {}),
        sequelize: {
            config: { host },
            QueryTypes: { SELECT: 'SELECT' },
            query: jest.fn(async (sql) => {
                if (sql.includes('FROM roles')) return role ? [{ id: role }] : [];
                return zone ? [{ id: zone }] : [];
            }),
        },
    };
}

describe('The roles seeder (HU-32)', () => {
    test('inserts admin and user, and zone_admin only when the migration did not', async () => {
        // Arrange
        const queryInterface = fakeQueryInterface();

        // Act
        await rolesSeeder.up(queryInterface);

        // Assert
        expect(queryInterface.bulkInsert.mock.calls).toEqual([
            ['roles', [
                { id: 'a1b2c3d4-0000-0000-0000-000000000001', name: 'admin' },
                { id: 'a1b2c3d4-0000-0000-0000-000000000002', name: 'user' },
            ]],
            ['roles', [{ id: ROLE_ID, name: 'zone_admin' }], { ignoreDuplicates: true }],
        ]);
    });
});

describe('The demo zone administrator seeder (HU-32)', () => {
    const saved = process.env.SEED_DEMO_ADMIN;
    afterEach(() => {
        if (saved === undefined) delete process.env.SEED_DEMO_ADMIN;
        else process.env.SEED_DEMO_ADMIN = saved;
    });

    test('in demo mode it creates the account and makes it administrator of the demo zone, and down removes both', async () => {
        // Arrange
        process.env.SEED_DEMO_ADMIN = 'true';
        const queryInterface = fakeQueryInterface();

        // Act
        await seeder.up(queryInterface);
        await seeder.down(queryInterface);

        // Assert
        const [[usersTable, [cuenta]], [zonesTable, [fila]]] = queryInterface.bulkInsert.mock.calls;
        expect(usersTable).toBe('users');
        expect(cuenta).toEqual({
            id: 'a0000000-0000-0000-0000-000000000002',
            full_name: 'Admin Zona Centro',
            email: 'zona@parkea.com',
            phone: '3000000002',
            document_type: 'CC',
            document_number: '1000000002',
            password: DEMO_PASSWORD_HASH,
            is_active: true,
            is_primary_admin: false,
            role_id: ROLE_ID,
            email_verified_at: expect.any(Date),
            created_at: expect.any(Date),
        });
        expect(zonesTable).toBe('zone_admins');
        expect(fila).toEqual({
            id: 'a0000000-0000-0000-0000-000000000003',
            zone_id: ZONE_ID,
            user_id: cuenta.id,
            added_by: null,
            created_at: expect.any(Date),
        });
        expect(queryInterface.sequelize.query.mock.calls.map(([, options]) => options?.replacements)).toEqual([undefined, ['Centro']]);
        expect(queryInterface.bulkDelete.mock.calls).toEqual([
            ['zone_admins', { user_id: cuenta.id }, {}],
            ['users', { id: cuenta.id, email: 'zona@parkea.com' }, {}],
        ]);
    });

    test.each([undefined, 'false', 'TRUE', '1', ' true', ''])('with SEED_DEMO_ADMIN=%p it does nothing', async (value) => {
        // Arrange
        if (value === undefined) delete process.env.SEED_DEMO_ADMIN;
        else process.env.SEED_DEMO_ADMIN = value;
        const queryInterface = fakeQueryInterface();

        // Act
        await seeder.up(queryInterface);
        await seeder.down(queryInterface);

        // Assert
        expect(queryInterface.sequelize.query).not.toHaveBeenCalled();
        expect(queryInterface.bulkInsert).not.toHaveBeenCalled();
        expect(queryInterface.bulkDelete).not.toHaveBeenCalled();
    });

    test.each(['parkea-db.mysql.database.azure.com', '0.0.0.0', 'mysql'])('in demo mode it refuses a database at %s', async (host) => {
        // Arrange
        process.env.SEED_DEMO_ADMIN = 'true';
        const queryInterface = fakeQueryInterface({ host });

        // Act and assert
        await expect(seeder.up(queryInterface)).rejects.toThrow(`SEED_DEMO_ADMIN=true only seeds a local database, not ${host}.`);
        await expect(seeder.down(queryInterface)).rejects.toThrow(`not ${host}.`);
        expect(queryInterface.bulkInsert).not.toHaveBeenCalled();
        expect(queryInterface.bulkDelete).not.toHaveBeenCalled();
    });

    test.each([['role', { role: null }], ['zone', { zone: null }]])('without the %s it stops and writes nothing', async (_, missing) => {
        // Arrange
        process.env.SEED_DEMO_ADMIN = 'true';
        const queryInterface = fakeQueryInterface(missing);

        // Act and assert
        await expect(seeder.up(queryInterface)).rejects.toThrow('needs the zone_admin role and the demo zone "Centro"');
        expect(queryInterface.bulkInsert).not.toHaveBeenCalled();
    });

    test('its values pass the rules of the sign-up (#370)', async () => {
        // Arrange: the sign-up alone in a small app, as in primaryAdminSeeder.test.js
        const app = express();
        app.use(express.json());
        app.post('/check', validateRegister, (req, res) => res.json({ ok: true }));
        const { DEMO_ZONE_ADMIN: demo } = seeder;

        // Act
        const res = await request(app).post('/check').send({
            fullName: demo.full_name,
            email: demo.email,
            password: 'Clave123*',
            confirmPassword: 'Clave123*',
            phone: demo.phone,
            documentType: demo.document_type,
            documentNumber: demo.document_number,
            acceptTerms: true,
            termsVersion: TERMS_VERSION,
        });

        // Assert
        expect(res.status).toBe(200);
    });
});
