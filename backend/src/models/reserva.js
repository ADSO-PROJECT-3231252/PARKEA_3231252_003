'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Reserva extends Model {
    static associate(models) {
      Reserva.belongsTo(models.Usuario, { foreignKey: 'userId', as: 'user' });
      Reserva.belongsTo(models.Zona, { foreignKey: 'zoneId', as: 'zone' });
      Reserva.belongsTo(models.Vehiculo, { foreignKey: 'vehicleId', as: 'vehicle' });
      // HU-27: besides the initial payment, a balance (HU-27) or extensions (HU-28)
      Reserva.hasMany(models.Pago, { foreignKey: 'reservationId', as: 'payments' });
      // HU-36: a reservation can have only one review, even if hidden.
      Reserva.hasOne(models.ZoneReview, { foreignKey: 'reservationId', as: 'review' });
      Reserva.belongsTo(models.ParkingSpot, { foreignKey: 'parkingSpotId', as: 'parkingSpot' });
    }
  }
  Reserva.init({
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
    zoneId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: 'zone_id',
    },
    vehicleId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: 'vehicle_id',
    },
    startTime: {
      type: DataTypes.DATE,
      allowNull: false,
      field: 'start_time',
    },
    endTime: {
      type: DataTypes.DATE,
      allowNull: false,
      field: 'end_time',
    },
    spotNumber: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'spot_number',
    },
    status: {
      type: DataTypes.ENUM('Pending', 'Active', 'Finished', 'Cancelled', 'Expired'),
      allowNull: false,
      defaultValue: 'Pending',
    },
    holdExpiresAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'hold_expires_at',
    },
    appliedHourlyRate: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      field: 'applied_hourly_rate',
    },
    parkingSpotId: {
      type: DataTypes.UUID,
      allowNull: true,
      field: 'parking_spot_id',
    },
    // HU-27: no exit time chosen; endTime holds entry + 24 h until the stay ends
    openEnded: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: 'open_ended',
    },
    // #391: when it was cancelled or became Finished (by the user or by the
    // job); NULL until then, and for the cancellations before #391
    cancelledAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'cancelled_at',
    },
    finishedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'finished_at',
    },
  }, {
    sequelize,
    modelName: 'Reserva',
    tableName: 'reservations',
    // #391: created_at is written when the reservation is created (read as
    // reserva.created_at, like in the other models); a reservation has no
    // updated_at
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  });
  return Reserva;
};
