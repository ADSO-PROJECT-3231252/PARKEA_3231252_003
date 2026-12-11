'use strict';
const { Model } = require('sequelize');

// MySQL gives TIME values as "06:00:00"; the API uses "06:00"
const hoursAndMinutes = (value) => (typeof value === 'string' ? value.slice(0, 5) : value);

// HU-33: the hours of one day of a request that is not open 24 hours, like
// ZoneSchedule (HU-29: 1 = Monday ... 7 = Sunday)
module.exports = (sequelize, DataTypes) => {
    class ZoneRequestSchedule extends Model {
        static associate(models) {
            ZoneRequestSchedule.belongsTo(models.ZoneRequest, { foreignKey: 'requestId', as: 'request' });
        }
    }
    ZoneRequestSchedule.init({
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
        dayOfWeek: {
            type: DataTypes.TINYINT,
            allowNull: false,
            field: 'day_of_week',
        },
        opensAt: {
            type: DataTypes.TIME,
            allowNull: false,
            field: 'opens_at',
            get() {
                return hoursAndMinutes(this.getDataValue('opensAt'));
            },
        },
        closesAt: {
            type: DataTypes.TIME,
            allowNull: false,
            field: 'closes_at',
            get() {
                return hoursAndMinutes(this.getDataValue('closesAt'));
            },
        },
    }, {
        sequelize,
        modelName: 'ZoneRequestSchedule',
        tableName: 'zone_request_schedules',
        timestamps: false,
    });
    return ZoneRequestSchedule;
};
