'use strict';

// #429: the brand was free text, so the same brand is saved as "Suzuki",
// "SUZUKI" or "suzuki". Each brand that is a name of the list of its type
// (constants/vehicleBrands.js) written with other capitals, accents, spaces,
// hyphens or periods is saved as the list writes it: "MERCEDES BENZ" of a car
// becomes "Mercedes-Benz". The others stay as they are: an alias ("VW") or a
// misspelling ("Suzuqui") is not the name, and no one confirmed which brand
// it is. Deleted vehicles are written too, so their history shows the same
// name.
//
// Running it again changes nothing, because the brands already have the
// spelling of the list. Undoing it changes nothing either: the old spellings
// were the same brands, and they are not kept.
const { brandsOf } = require('../constants/vehicleBrands');
const { brandByName } = require('../utils/brandRules');

module.exports = {
    async up(queryInterface) {
        const { sequelize } = queryInterface;
        await sequelize.transaction(async (transaction) => {
            const [vehicles] = await sequelize.query('SELECT id, vehicle_type AS vehicleType, brand FROM vehicles', { transaction });
            for (const { id, vehicleType, brand } of vehicles) {
                const listed = brandByName(brandsOf(vehicleType), brand);
                if (listed && listed.name !== brand) {
                    await sequelize.query('UPDATE vehicles SET brand = :name WHERE id = :id', { replacements: { name: listed.name, id }, transaction });
                }
            }
        });
    },

    async down() {
        // Nothing to undo: see above
    },
};
