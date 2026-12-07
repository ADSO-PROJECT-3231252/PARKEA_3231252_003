'use strict';
const { Model } = require('sequelize');
const { VEHICLE_TYPES } = require('../constants/vehicleTypes');

module.exports = (sequelize, DataTypes) => {
  class Vehiculo extends Model {
    static associate(models) {
      Vehiculo.belongsTo(models.Usuario, { foreignKey: 'userId', as: 'user' });
      Vehiculo.hasMany(models.Reserva, { foreignKey: 'vehicleId', as: 'reservations' });
    }
  }
  Vehiculo.init({
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    plate: {
      type: DataTypes.STRING(20),
      // #428: NULL only for a bicycle, which has no plate
      // (check vehicles_plate_unless_bicycle)
      allowNull: true,
      // Not `unique: true` here: the real uniqueness constraint lives on the
      // generated `plate_active` column (NULL for soft-deleted vehicles), added
      // by the 20260925022623 migration, so a deleted vehicle's plate can be
      // reused. `plate` itself has no DB-level unique index anymore.
    },
    // #428: the optional serial number of the frame of a bicycle (NULL for
    // every other type, check vehicles_frame_serial_only_bicycle). Unique
    // among the vehicles that are not deleted, through the generated column
    // frame_serial_active, like the plate.
    frameSerial: {
      type: DataTypes.STRING(30),
      allowNull: true,
      field: 'frame_serial',
    },
    vehicleType: {
      type: DataTypes.ENUM(...VEHICLE_TYPES),
      allowNull: false,
      defaultValue: 'car',
      field: 'vehicle_type',
      // Sequelize does not check the values of an ENUM by itself
      validate: { isIn: [VEHICLE_TYPES] },
    },
    brand: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    model: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    color: {
      type: DataTypes.STRING(30),
      allowNull: false,
    },
    visualDescription: {
      type: DataTypes.STRING(255),
      allowNull: true,
      field: 'visual_description',
    },
    isDefault: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: 'is_default',
    },
    userId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: 'user_id',
    },
  }, {
    sequelize,
    modelName: 'Vehiculo',
    tableName: 'vehicles',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    deletedAt: 'deleted_at',
    paranoid: true,
  });
  return Vehiculo;
};
