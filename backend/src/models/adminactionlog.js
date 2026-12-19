'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
    class AdminActionLog extends Model {
        static associate(models) {
            AdminActionLog.belongsTo(models.Usuario, { foreignKey: 'adminId', as: 'admin' });
            AdminActionLog.belongsTo(models.Usuario, { foreignKey: 'targetUserId', as: 'targetUser' });
            // HU-32: the zone of the actions that point to one
            AdminActionLog.belongsTo(models.Zona, { foreignKey: 'targetZoneId', as: 'targetZone' });
        }
    }
    AdminActionLog.init({
        id: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            primaryKey: true,
        },
        adminId: {
            type: DataTypes.UUID,
            allowNull: false,
            field: 'admin_id',
        },
        // HU-32: NULL in an action that points only to a zone. Every row has
        // at least one of the two (CHECK admin_action_logs_has_target).
        targetUserId: {
            type: DataTypes.UUID,
            allowNull: true,
            field: 'target_user_id',
        },
        targetZoneId: {
            type: DataTypes.UUID,
            allowNull: true,
            field: 'target_zone_id',
        },
        action: {
            type: DataTypes.ENUM(
                'role_changed', 'status_changed',
                'request_approved', 'request_rejected', 'zone_admin_added',
                'zone_admin_removed', 'zone_photo_removed', 'review_hidden',
                // HU-38 (#494)
                'zone_admin_invited', 'zone_admin_invitation_accepted',
                'zone_admin_invitation_rejected', 'zone_admin_invitation_approved',
            ),
            allowNull: false,
        },
        details: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
    }, {
        sequelize,
        modelName: 'AdminActionLog',
        tableName: 'admin_action_logs',
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: false,
    });
    return AdminActionLog;
};
