'use strict';
const { Model } = require('sequelize');
const { VEHICLE_TYPES } = require('../constants/vehicleTypes');

// HU-33: a request to register a parking lot as a zone. It carries what a
// zone needs (vehicle types, spots, rates and opening hours), and approving
// it creates the zone (zoneId) and makes the account its administrator.
module.exports = (sequelize, DataTypes) => {
    class ZoneRequest extends Model {
        static associate(models) {
            ZoneRequest.belongsTo(models.Usuario, { foreignKey: 'userId', as: 'user' });
            ZoneRequest.belongsTo(models.Usuario, { foreignKey: 'reviewedBy', as: 'reviewer' });
            ZoneRequest.belongsTo(models.Zona, { foreignKey: 'zoneId', as: 'zone' });
            ZoneRequest.hasMany(models.ZoneRequestVehicleType, { foreignKey: 'requestId', as: 'vehicleTypes' });
            ZoneRequest.hasMany(models.ZoneRequestSchedule, { foreignKey: 'requestId', as: 'schedules' });
            // HU-35: the photo it carries, only while it is Pending
            ZoneRequest.hasOne(models.ZoneRequestPhoto, { foreignKey: 'requestId', as: 'photo' });
        }

        // Like a zone (Zona.toJSON): the custom hours as "schedule", sorted by
        // day, and each vehicle type with its spots and its rate, in the order
        // of VEHICLE_TYPES like the types of a zone (services/zoneVehicleTypes.js)
        toJSON() {
            const values = { ...this.get() };
            if (values.schedules !== undefined) {
                values.schedule = values.open24h ? [] : values.schedules
                    .map((s) => ({ day: s.dayOfWeek, opensAt: s.opensAt, closesAt: s.closesAt }))
                    .sort((a, b) => a.day - b.day);
                delete values.schedules;
            }
            if (values.vehicleTypes !== undefined) {
                values.vehicleTypes = values.vehicleTypes
                    .map((t) => ({ vehicleType: t.vehicleType, totalSlots: t.totalSlots, hourlyRate: Number(t.hourlyRate) }))
                    .sort((a, b) => VEHICLE_TYPES.indexOf(a.vehicleType) - VEHICLE_TYPES.indexOf(b.vehicleType));
            }
            // HU-35: whether it carries a photo. The photo itself goes only by
            // its own routes, as a file.
            if (values.photo !== undefined) {
                values.hasPhoto = values.photo !== null;
                delete values.photo;
            }
            return values;
        }
    }
    ZoneRequest.init({
        id: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            primaryKey: true,
        },
        userId: {
            type: DataTypes.UUID,
            allowNull: false,
            field: 'user_id',
        },
        name: {
            type: DataTypes.STRING(100),
            allowNull: false,
        },
        address: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        latitude: {
            type: DataTypes.DECIMAL(10, 7),
            allowNull: false,
        },
        longitude: {
            type: DataTypes.DECIMAL(10, 7),
            allowNull: false,
        },
        open24h: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            field: 'open_24h',
        },
        contactPhone: {
            type: DataTypes.STRING(20),
            allowNull: true,
            field: 'contact_phone',
        },
        // The NIT or RUT with its check digit, as "900123456-8"
        nit: {
            type: DataTypes.STRING(20),
            allowNull: true,
        },
        description: {
            type: DataTypes.STRING(500),
            allowNull: false,
        },
        status: {
            type: DataTypes.ENUM('Pending', 'Approved', 'Rejected'),
            allowNull: false,
            defaultValue: 'Pending',
        },
        rejectionReason: {
            type: DataTypes.STRING(500),
            allowNull: true,
            field: 'rejection_reason',
        },
        reviewedBy: {
            type: DataTypes.UUID,
            allowNull: true,
            field: 'reviewed_by',
        },
        reviewedAt: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'reviewed_at',
        },
        zoneId: {
            type: DataTypes.UUID,
            allowNull: true,
            field: 'zone_id',
        },
    }, {
        sequelize,
        modelName: 'ZoneRequest',
        tableName: 'zone_requests',
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at',
    });
    return ZoneRequest;
};
