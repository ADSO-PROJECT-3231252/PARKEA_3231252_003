'use strict';
const { Model } = require('sequelize');

// HU-35: the photo a request carries (HU-33), with its small version. It is
// kept only while the request is Pending: approving moves it to the zone
// (ZonePhoto), and rejecting removes it.
module.exports = (sequelize, DataTypes) => {
    class ZoneRequestPhoto extends Model {
        static associate(models) {
            ZoneRequestPhoto.belongsTo(models.ZoneRequest, { foreignKey: 'requestId', as: 'request' });
        }

        // The photo is sent only by its own routes, as a file, never in JSON
        toJSON() {
            const values = { ...this.get() };
            delete values.photo;
            delete values.thumbnail;
            return values;
        }
    }
    ZoneRequestPhoto.init({
        requestId: {
            type: DataTypes.UUID,
            primaryKey: true,
            field: 'request_id',
        },
        photo: {
            type: DataTypes.BLOB('medium'),
            allowNull: false,
        },
        thumbnail: {
            type: DataTypes.BLOB,
            allowNull: false,
        },
        contentType: {
            type: DataTypes.ENUM('image/jpeg', 'image/webp'),
            allowNull: false,
            field: 'content_type',
        },
    }, {
        sequelize,
        modelName: 'ZoneRequestPhoto',
        tableName: 'zone_request_photos',
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: false,
    });
    return ZoneRequestPhoto;
};
