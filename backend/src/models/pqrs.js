const { TYPES, STATUSES } = require('../constants/pqrs');

module.exports = (sequelize, D) => {
    const Pqrs = sequelize.define('Pqrs', {
        id: { type: D.UUID, primaryKey: true, defaultValue: D.UUIDV4 },
        userId: { type: D.UUID, allowNull: false },
        type: { type: D.ENUM(...TYPES), allowNull: false },
        subject: { type: D.STRING(100), allowNull: false },
        message: { type: D.STRING(2000), allowNull: false },
        zoneId: D.UUID,
        status: { type: D.ENUM(...STATUSES), defaultValue: 'New', allowNull: false },
        answer: D.TEXT('medium'),
        answeredBy: D.UUID,
        answeredAt: D.DATE,
    }, { tableName: 'pqrs', underscored: true });
    Pqrs.associate = ({ Usuario, Zona }) => {
        Pqrs.belongsTo(Usuario, { foreignKey: 'userId', as: 'user' });
        Pqrs.belongsTo(Zona, { foreignKey: 'zoneId', as: 'zone' });
    };
    return Pqrs;
};
