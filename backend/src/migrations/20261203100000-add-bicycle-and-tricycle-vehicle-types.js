'use strict';

// #428: bicycles and motocarros (tricycle) are vehicle types, in the order of
// the screens: car, motorcycle, bicycle, tricycle, truck. The three columns
// with the type get the two new values: vehicles.vehicle_type,
// zone_vehicle_types.vehicle_type and parking_spots.vehicle_type. truck keeps
// its value (only its label changes in the frontend), so no row changes.
//
// MySQL does not change a column that is in a foreign key (errors 1832 and
// 1833), and parking_spots (zone_id, vehicle_type) points to
// zone_vehicle_types (parking_spots_zone_vehicle_type_fk). So the foreign key
// goes first, the three columns change, and it comes back as it was
// (20261124100150: ON DELETE CASCADE, ON UPDATE RESTRICT). The rows keep
// their types, because MySQL moves an ENUM value by its text.
const TYPE_FK = 'parking_spots_zone_vehicle_type_fk';
const TYPES_BEFORE = ['car', 'motorcycle', 'truck'];
const TYPES_AFTER = ['car', 'motorcycle', 'bicycle', 'tricycle', 'truck'];
const NEW_TYPES = ['bicycle', 'tricycle'];

// The three columns, with the rest of their definition as it is today:
// a vehicle is a car by default, a type of a zone and a spot have no default
const COLUMNS = [
    { table: 'vehicles', rest: "NOT NULL DEFAULT 'car'" },
    { table: 'zone_vehicle_types', rest: 'NOT NULL' },
    { table: 'parking_spots', rest: 'NOT NULL' },
];

// The values of the ENUM, as MySQL writes them in information_schema.COLUMNS
// (in lowercase, without spaces)
const valuesOf = (types) => types.map((type) => `'${type}'`).join(',');
const enumOf = (types) => `enum(${valuesOf(types)})`;

// MySQL does not undo the statements of a migration that fails halfway, so
// up and down only do what is still missing, and can run again.
async function columnTypes(queryInterface) {
    const [rows] = await queryInterface.sequelize.query(`
        SELECT TABLE_NAME AS name, COLUMN_TYPE AS type FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'vehicle_type'
        AND TABLE_NAME IN (${COLUMNS.map(({ table }) => `'${table}'`).join(', ')})
    `);
    return new Map(rows.map((row) => [row.name, row.type]));
}

async function hasTypeForeignKey(queryInterface) {
    const [[{ total }]] = await queryInterface.sequelize.query(`
        SELECT COUNT(*) AS total FROM information_schema.TABLE_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'parking_spots'
        AND CONSTRAINT_TYPE = 'FOREIGN KEY' AND CONSTRAINT_NAME = '${TYPE_FK}'
    `);
    return Number(total) > 0;
}

// Gives the three columns the values of `types`, and puts the foreign key back
async function setTypes(queryInterface, types) {
    const current = await columnTypes(queryInterface);
    const pending = COLUMNS.filter(({ table }) => current.get(table) !== enumOf(types));

    if (pending.length > 0 && (await hasTypeForeignKey(queryInterface))) {
        await queryInterface.sequelize.query(`ALTER TABLE parking_spots DROP FOREIGN KEY ${TYPE_FK}`);
    }
    for (const { table, rest } of pending) {
        await queryInterface.sequelize.query(`ALTER TABLE ${table} MODIFY vehicle_type ENUM(${valuesOf(types)}) ${rest}`);
    }

    if (await hasTypeForeignKey(queryInterface)) return;

    // The foreign key needs the type of the zone of every spot. While it is
    // missing (a failure halfway), a spot written by hand could break that,
    // and the ALTER would fail with a message that does not say which zone.
    const [[{ total }]] = await queryInterface.sequelize.query(`
        SELECT COUNT(*) AS total FROM parking_spots AS s
        WHERE NOT EXISTS (
            SELECT 1 FROM zone_vehicle_types AS t WHERE t.zone_id = s.zone_id AND t.vehicle_type = s.vehicle_type
        )
    `);
    if (Number(total) > 0) {
        throw new Error(`${total} spot(s) have a vehicle type that their zone does not have in zone_vehicle_types: fix them and run this migration again`);
    }
    await queryInterface.sequelize.query(`
        ALTER TABLE parking_spots ADD CONSTRAINT ${TYPE_FK}
        FOREIGN KEY (zone_id, vehicle_type) REFERENCES zone_vehicle_types (zone_id, vehicle_type)
        ON DELETE CASCADE ON UPDATE RESTRICT
    `);
}

module.exports = {
    async up(queryInterface) {
        await setTypes(queryInterface, TYPES_AFTER);
    },

    async down(queryInterface) {
        // Without the new values, the rows that use them would be lost, and
        // MySQL would stop the ALTER halfway. Every table is counted, the
        // deleted vehicles too, before any change.
        const inUse = [];
        for (const { table } of COLUMNS) {
            const [[{ total }]] = await queryInterface.sequelize.query(
                `SELECT COUNT(*) AS total FROM ${table} WHERE vehicle_type IN (${valuesOf(NEW_TYPES)})`
            );
            if (Number(total) > 0) inUse.push(`${total} row(s) of ${table}`);
        }
        if (inUse.length > 0) {
            throw new Error(`bicycle or tricycle is in use: ${inUse.join('; ')}. Remove them before undoing this migration, nothing was changed`);
        }

        await setTypes(queryInterface, TYPES_BEFORE);
    },
};
