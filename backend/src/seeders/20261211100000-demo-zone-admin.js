'use strict';

const { DEMO_PASSWORD_HASH, LOCAL_HOSTS } = require('./20260808234824-demo-primary-admin');

// HU-32: a demo zone administrator of the zone "Centro" (demo zones seeder),
// only in the demo mode of the seeders (SEED_DEMO_ADMIN=true), with the same
// local demo password as the demo administrator. Any other run, like the one
// of the published site with PRIMARY_ADMIN_EMAIL, leaves it out.
const DEMO_ZONE_ADMIN_ID = 'a0000000-0000-0000-0000-000000000002';
const DEMO_ZONE = 'Centro';

// Values that pass the sign-up rules (auth.validator.js), checked by
// demoZoneAdminSeeder.test.js
const DEMO_ZONE_ADMIN = {
  full_name: 'Admin Zona Centro',
  email: 'zona@parkea.com',
  phone: '3000000002',
  document_type: 'CC',
  document_number: '1000000002',
};

// Whether this run seeds the demo accounts. The demo password is public, so
// like the demo administrator, only a database of this computer gets it.
function isDemo(queryInterface) {
  if (process.env.SEED_DEMO_ADMIN !== 'true') {
    return false;
  }
  const { host } = queryInterface.sequelize.config;
  if (!LOCAL_HOSTS.includes(host)) {
    throw new Error(`SEED_DEMO_ADMIN=true only seeds a local database, not ${host}.`);
  }
  return true;
}

module.exports = {
  DEMO_ZONE_ADMIN,

  async up(queryInterface) {
    if (!isDemo(queryInterface)) {
      return;
    }

    const select = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements, type: queryInterface.sequelize.QueryTypes.SELECT });
    const [rol] = await select("SELECT id FROM roles WHERE name = 'zone_admin' LIMIT 1");
    const [zona] = await select('SELECT id FROM zones WHERE name = ? LIMIT 1', [DEMO_ZONE]);
    if (!rol || !zona) {
      throw new Error(`The demo zone administrator needs the zone_admin role and the demo zone "${DEMO_ZONE}": run the migrations and the other seeders first.`);
    }

    const now = new Date();
    await queryInterface.bulkInsert('users', [{
      id: DEMO_ZONE_ADMIN_ID,
      ...DEMO_ZONE_ADMIN,
      password: DEMO_PASSWORD_HASH,
      is_active: true,
      is_primary_admin: false,
      role_id: rol.id,
      email_verified_at: now,
      created_at: now,
    }]);
    await queryInterface.bulkInsert('zone_admins', [{
      id: 'a0000000-0000-0000-0000-000000000003',
      zone_id: zona.id,
      user_id: DEMO_ZONE_ADMIN_ID,
      added_by: null,
      created_at: now,
    }]);
  },

  async down(queryInterface) {
    if (!isDemo(queryInterface)) {
      return;
    }
    await queryInterface.bulkDelete('zone_admins', { user_id: DEMO_ZONE_ADMIN_ID }, {});
    await queryInterface.bulkDelete('users', { id: DEMO_ZONE_ADMIN_ID, email: DEMO_ZONE_ADMIN.email }, {});
  },
};
