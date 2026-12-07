'use strict';

// #428: a bicycle has no plate. It may have the serial number of its frame,
// which is optional, and it can be used again after the bicycle is deleted,
// like the plate.
//
// - vehicles.plate can be NULL, and a check keeps it NULL for a bicycle and
//   NOT NULL for every other type. The unique plate_active column
//   (20260925022623) already allows several NULLs.
// - vehicles.frame_serial (VARCHAR(30), NULL) only for bicycles, with a check,
//   and unique among the vehicles that are not deleted through the generated
//   column frame_serial_active, as plate_active does for the plate.
const CHECKS = [
    {
        name: 'vehicles_plate_unless_bicycle',
        rule: "(vehicle_type = 'bicycle' AND plate IS NULL) OR (vehicle_type <> 'bicycle' AND plate IS NOT NULL)",
    },
    { name: 'vehicles_frame_serial_only_bicycle', rule: "frame_serial IS NULL OR vehicle_type = 'bicycle'" },
];
const SERIAL_UNIQUE = 'vehicles_frame_serial_active_unique';

// MySQL does not undo the statements of a migration that fails halfway, so
// up and down only do what is still missing, and can run again.
async function existingChecks(queryInterface) {
    const [rows] = await queryInterface.sequelize.query(`
        SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'vehicles' AND CONSTRAINT_TYPE = 'CHECK'
    `);
    return new Set(rows.map((row) => row.name));
}

async function count(queryInterface, where) {
    const [[{ total }]] = await queryInterface.sequelize.query(`SELECT COUNT(*) AS total FROM vehicles WHERE ${where}`);
    return Number(total);
}

module.exports = {
    async up(queryInterface) {
        let columns = await queryInterface.describeTable('vehicles');
        const checks = await existingChecks(queryInterface);

        // A vehicle written by hand that breaks a check would make its ALTER
        // fail with a message that does not say which vehicle. Counted
        // before any change. frame_serial is only there after a failure
        // halfway.
        const broken = [];
        for (const { name, rule } of CHECKS) {
            if (checks.has(name) || (rule.includes('frame_serial') && !columns.frame_serial)) continue;
            const total = await count(queryInterface, `NOT (${rule})`);
            if (total > 0) broken.push(`${name} (${rule}): ${total} vehicle(s)`);
        }
        if (broken.length > 0) {
            throw new Error(`Fix these vehicles before this migration, nothing was changed: ${broken.join('; ')}`);
        }

        if (!columns.plate.allowNull) {
            await queryInterface.sequelize.query('ALTER TABLE vehicles MODIFY plate VARCHAR(20) NULL');
        }
        if (!columns.frame_serial) {
            await queryInterface.sequelize.query('ALTER TABLE vehicles ADD COLUMN frame_serial VARCHAR(30) NULL AFTER plate');
        }
        columns = await queryInterface.describeTable('vehicles');
        if (!columns.frame_serial_active) {
            await queryInterface.sequelize.query(`
                ALTER TABLE vehicles
                    ADD COLUMN frame_serial_active VARCHAR(30)
                        GENERATED ALWAYS AS (IF(deleted_at IS NULL, frame_serial, NULL)) STORED AFTER plate_active,
                    ADD UNIQUE KEY ${SERIAL_UNIQUE} (frame_serial_active)
            `);
        }
        for (const { name, rule } of CHECKS) {
            if (!checks.has(name)) {
                await queryInterface.sequelize.query(`ALTER TABLE vehicles ADD CONSTRAINT ${name} CHECK (${rule})`);
            }
        }
    },

    async down(queryInterface) {
        const columns = await queryInterface.describeTable('vehicles');

        // Without them, a vehicle with no plate could not be kept, and the
        // serial of a bicycle would be lost. The deleted vehicles count too.
        // Checked before any change.
        const where = columns.frame_serial ? 'plate IS NULL OR frame_serial IS NOT NULL' : 'plate IS NULL';
        const total = await count(queryInterface, where);
        if (total > 0) {
            throw new Error(`${total} vehicle(s) have no plate or have a frame serial: remove them before undoing this migration, nothing was changed`);
        }

        const checks = await existingChecks(queryInterface);
        for (const { name } of CHECKS) {
            if (checks.has(name)) {
                await queryInterface.sequelize.query(`ALTER TABLE vehicles DROP CHECK ${name}`);
            }
        }
        if (columns.frame_serial_active) {
            await queryInterface.sequelize.query(`ALTER TABLE vehicles DROP INDEX ${SERIAL_UNIQUE}, DROP COLUMN frame_serial_active`);
        }
        if (columns.frame_serial) {
            await queryInterface.sequelize.query('ALTER TABLE vehicles DROP COLUMN frame_serial');
        }
        if (columns.plate.allowNull) {
            await queryInterface.sequelize.query('ALTER TABLE vehicles MODIFY plate VARCHAR(20) NOT NULL');
        }
    },
};
