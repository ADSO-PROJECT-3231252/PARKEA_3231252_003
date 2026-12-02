'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Usuario extends Model {
    static associate(models) {
      Usuario.belongsTo(models.Rol, { foreignKey: 'roleId', as: 'role' });
      Usuario.hasMany(models.Vehiculo, { foreignKey: 'userId', as: 'vehicles' });
      Usuario.hasMany(models.Reserva, { foreignKey: 'userId', as: 'reservations' });
      Usuario.hasMany(models.PasswordResetToken, { foreignKey: 'userId', as: 'passwordResetTokens' });
      Usuario.hasMany(models.EmailVerificationToken, { foreignKey: 'userId', as: 'emailVerificationTokens' });
      Usuario.hasMany(models.AdminActionLog, { foreignKey: 'adminId', as: 'actionsPerformed' });
      Usuario.hasMany(models.AdminActionLog, { foreignKey: 'targetUserId', as: 'actionsReceived' });
    }
  }
  Usuario.init({
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    fullName: {
      type: DataTypes.STRING(100),
      allowNull: false,
      field: 'full_name',
    },
    email: {
      type: DataTypes.STRING(150),
      allowNull: false,
      unique: true,
      validate: { isEmail: true },
    },
    password: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    phone: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    documentType: {
      type: DataTypes.ENUM('CC', 'TI', 'CE', 'PASSPORT'),
      allowNull: false,
      field: 'document_type',
    },
    // #372: optional, because HU-30 frees the document of an old account that
    // is in the admin log (auth.controller.js releaseDocument)
    documentNumber: {
      type: DataTypes.STRING(20),
      allowNull: true,
      unique: true,
      field: 'document_number',
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      field: 'is_active',
    },
    isPrimaryAdmin: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: 'is_primary_admin',
    },
    roleId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: 'role_id',
    },
    // #199: goes up on every password change; older session tokens stop working
    passwordVersion: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'password_version',
    },
    // HU-30: NULL until the user opens the link of the verification email
    emailVerifiedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'email_verified_at',
    },
    // #376: the version of the terms the account accepted (constants/terms.js)
    // and when. NULL until it accepts; an old version means it must accept again
    termsVersion: {
      type: DataTypes.STRING(20),
      allowNull: true,
      field: 'terms_version',
    },
    termsAcceptedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'terms_accepted_at',
    },
    // #376: when a person with TI declared that the legal representative
    // authorized the processing of the data; NULL for every other account
    guardianConsentAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'guardian_consent_at',
    },
  }, {
    sequelize,
    modelName: 'Usuario',
    tableName: 'users',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  });
  return Usuario;
};
