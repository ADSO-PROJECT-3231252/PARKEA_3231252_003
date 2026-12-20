'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Rol extends Model {
    static associate(models) {
      Rol.hasMany(models.Usuario, { foreignKey: 'roleId', as: 'users' });
    }
  }
  Rol.init({
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    name: {
      // HU-32: zone_admin is a user who also manages their own zones
      type: DataTypes.ENUM('admin', 'user', 'zone_admin'),
      allowNull: false,
      unique: true,
    },
  }, {
    sequelize,
    modelName: 'Rol',
    tableName: 'roles',
    timestamps: false,
  });
  return Rol;
};
