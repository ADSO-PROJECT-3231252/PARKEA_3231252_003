'use strict';
const { Model } = require('sequelize');
const { VEHICLE_TYPES } = require('../constants/vehicleTypes');

// HU-33: a vehicle type of a request, with its spots and its hourly rate,
// like ZoneVehicleType (HU-31)
module.exports = (sequelize, DataTypes) => {
    class ZoneRequestVehicleType extends Model {
        static associate(models) {
            ZoneRequestVehicleType.belongsTo(models.ZoneRequest, { foreignKey: 'requestId', as: 'request' });
        }
    }
    ZoneRequestVehicleType.init({
        id: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            primaryKey: true,
        },
        requestId: {
            type: DataTypes.UUID,
            allowNull: false,
            field: 'request_id',
        },
        vehicleType: {
            type: DataTypes.ENUM(...VEHICLE_TYPES),
            allowNull: false,
            field: 'vehicle_type',
        },
        totalSlots: {
            type: DataTypes.INTEGER,
            allowNull: false,
            field: 'total_slots',
        },
        hourlyRate: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: false,
            field: 'hourly_rate',
        },
    }, {
        sequelize,
        modelName: 'ZoneRequestVehicleType',
        tableName: 'zone_request_vehicle_types',
        timestamps: false,
    });
    return ZoneRequestVehicleType;
};
