'use strict';
const { Model } = require('sequelize');

// HU-32: one administrator of one zone. A zone without rows belongs to the
// platform, and only the super admin manages it.
module.exports = (sequelize, DataTypes) => {
    class ZoneAdmin extends Model {
        static associate(models) {
            ZoneAdmin.belongsTo(models.Zona, { foreignKey: 'zoneId', as: 'zone' });
            ZoneAdmin.belongsTo(models.Usuario, { foreignKey: 'userId', as: 'user' });
            ZoneAdmin.belongsTo(models.Usuario, { foreignKey: 'addedBy', as: 'addedByAdmin' });
        }
    }
    ZoneAdmin.init({
        id: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            primaryKey: true,
        },
        zoneId: {
            type: DataTypes.UUID,
            allowNull: false,
            field: 'zone_id',
        },
        userId: {
            type: DataTypes.UUID,
            allowNull: false,
            field: 'user_id',
        },
        // NULL for the rows of the seeders
        addedBy: {
            type: DataTypes.UUID,
            allowNull: true,
            field: 'added_by',
        },
    }, {
        sequelize,
        modelName: 'ZoneAdmin',
        tableName: 'zone_admins',
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: false,
    });
    return ZoneAdmin;
};
