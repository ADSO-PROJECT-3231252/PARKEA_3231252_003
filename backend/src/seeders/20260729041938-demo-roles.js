'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.bulkInsert('roles', [
      { id: 'a1b2c3d4-0000-0000-0000-000000000001', name: 'admin' },
      { id: 'a1b2c3d4-0000-0000-0000-000000000002', name: 'user' },
    ]);
    // HU-32: the migration of the role already inserts it, so it is skipped
    // when it is there
    await queryInterface.bulkInsert('roles', [
      { id: 'a1b2c3d4-0000-0000-0000-000000000003', name: 'zone_admin' },
    ], { ignoreDuplicates: true });
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('roles', null, {});
  },
};
