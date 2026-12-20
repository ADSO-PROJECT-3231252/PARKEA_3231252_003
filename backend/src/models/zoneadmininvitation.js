'use strict';
const { Model } = require('sequelize');

// HU-38 (#494): an invitation to administer a zone, always to a registered
// account. The rules of each status are CHECKs of the table
// (20261219100000-create-zone-admin-invitations.js).
module.exports = (sequelize, DataTypes) => {
    class ZoneAdminInvitation extends Model {
        static associate(models) {
            ZoneAdminInvitation.belongsTo(models.Zona, { foreignKey: 'zoneId', as: 'zone' });
            ZoneAdminInvitation.belongsTo(models.Usuario, { foreignKey: 'invitedUserId', as: 'invitedUser' });
            ZoneAdminInvitation.belongsTo(models.Usuario, { foreignKey: 'invitedBy', as: 'inviter' });
            ZoneAdminInvitation.belongsTo(models.Usuario, { foreignKey: 'reviewedBy', as: 'reviewer' });
        }
    }
    ZoneAdminInvitation.init({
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
        invitedUserId: {
            type: DataTypes.UUID,
            allowNull: false,
            field: 'invited_user_id',
        },
        // NULL when that account was deleted
        invitedBy: {
            type: DataTypes.UUID,
            allowNull: true,
            field: 'invited_by',
        },
        // True when a zone administrator invited: the super admin approves it
        requiresApproval: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            field: 'requires_approval',
        },
        // A Pending invitation past expiresAt counts as Expired (isExpired in
        // controllers/zoneAdminInvitation.controller.js); the row says so only
        // after someone tries to answer it, or invites that account again
        status: {
            type: DataTypes.ENUM('Pending', 'Accepted', 'Rejected', 'Expired', 'Approved'),
            allowNull: false,
            defaultValue: 'Pending',
        },
        expiresAt: {
            type: DataTypes.DATE,
            allowNull: false,
            field: 'expires_at',
        },
        respondedAt: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'responded_at',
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
        createdAt: {
            type: DataTypes.DATE,
            allowNull: false,
            field: 'created_at',
        },
    }, {
        sequelize,
        modelName: 'ZoneAdminInvitation',
        tableName: 'zone_admin_invitations',
        timestamps: false,
    });
    return ZoneAdminInvitation;
};
