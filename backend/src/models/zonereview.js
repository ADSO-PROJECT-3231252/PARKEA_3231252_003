'use strict';

const { Model } = require('sequelize');

// HU-36: one review per finished reservation, with an optional
// answer from the zone administrator and moderation information.
module.exports = (sequelize, DataTypes) => {
    class ZoneReview extends Model {
        static associate(models) {
            ZoneReview.belongsTo(models.Reserva, {
                foreignKey: 'reservationId',
                as: 'reservation',
            });
            ZoneReview.belongsTo(models.Usuario, {
                foreignKey: 'userId',
                as: 'author',
            });
            ZoneReview.belongsTo(models.Zona, {
                foreignKey: 'zoneId',
                as: 'zone',
            });
            ZoneReview.belongsTo(models.Usuario, {
                foreignKey: 'hiddenBy',
                as: 'moderator',
            });
        }
    }

    ZoneReview.init({
        id: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            primaryKey: true,
        },
        reservationId: {
            type: DataTypes.UUID,
            allowNull: false,
            unique: true,
            field: 'reservation_id',
        },
        userId: {
            type: DataTypes.UUID,
            allowNull: false,
            field: 'user_id',
        },
        zoneId: {
            type: DataTypes.UUID,
            allowNull: false,
            field: 'zone_id',
        },
        rating: {
            type: DataTypes.TINYINT,
            allowNull: false,
            validate: {
                isInt: true,
                min: 1,
                max: 5,
            },
        },
        comment: {
            type: DataTypes.STRING(500),
            allowNull: true,
            validate: {
                len: [0, 500],
            },
        },
        ownerReply: {
            type: DataTypes.STRING(500),
            allowNull: true,
            field: 'owner_reply',
            validate: {
                len: [1, 500],
            },
        },
        repliedAt: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'replied_at',
        },
        isHidden: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
            field: 'is_hidden',
        },
        hiddenBy: {
            type: DataTypes.UUID,
            allowNull: true,
            field: 'hidden_by',
        },
        hiddenAt: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'hidden_at',
        },
    }, {
        sequelize,
        modelName: 'ZoneReview',
        tableName: 'zone_reviews',
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at',
    });

    return ZoneReview;
};
