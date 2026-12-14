'use strict';
const { Model } = require('sequelize');

// HU-35: the photo of a zone, with its small version for the lists. A removed
// photo keeps its row without the photo, so `version` keeps counting: the
// address of each photo carries it (?v=), and an old one never comes back.
module.exports = (sequelize, DataTypes) => {
    class ZonePhoto extends Model {
        static associate(models) {
            ZonePhoto.belongsTo(models.Zona, { foreignKey: 'zoneId', as: 'zone' });
            ZonePhoto.belongsTo(models.Usuario, { foreignKey: 'updatedBy', as: 'updater' });
        }

        // The photo is sent only by its own routes, as a file, never in JSON
        toJSON() {
            const values = { ...this.get() };
            delete values.photo;
            delete values.thumbnail;
            return values;
        }
    }
    ZonePhoto.init({
        zoneId: {
            type: DataTypes.UUID,
            primaryKey: true,
            field: 'zone_id',
        },
        // The photo, the small version and their type: the three, or none
        // after a removal
        photo: {
            type: DataTypes.BLOB('medium'),
            allowNull: true,
        },
        thumbnail: {
            type: DataTypes.BLOB,
            allowNull: true,
        },
        contentType: {
            type: DataTypes.ENUM('image/jpeg', 'image/webp'),
            allowNull: true,
            field: 'content_type',
        },
        version: {
            type: DataTypes.INTEGER,
            allowNull: false,
        },
        // The account that uploaded or removed it last. NULL when that
        // account is deleted.
        updatedBy: {
            type: DataTypes.UUID,
            allowNull: true,
            field: 'updated_by',
        },
    }, {
        sequelize,
        modelName: 'ZonePhoto',
        tableName: 'zone_photos',
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at',
    });
    return ZonePhoto;
};
