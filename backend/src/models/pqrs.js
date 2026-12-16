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
        answer: D.STRING(2000),
        answeredBy: D.UUID,
        answeredAt: D.DATE,
        createdAt: { type: D.DATE(3), allowNull: false },
    }, {
        tableName: 'pqrs',
        underscored: true,
        indexes: [
            { name: 'pqrs_user_created', fields: ['user_id', 'created_at'] },
            { name: 'pqrs_status_created', fields: ['status', 'created_at'] },
        ],
    });
    Pqrs.associate = ({ Usuario, Zona }) => {
        Pqrs.belongsTo(Usuario, { foreignKey: 'userId', as: 'user', onDelete: 'RESTRICT' });
        Pqrs.belongsTo(Usuario, { foreignKey: 'answeredBy', as: 'responder', onDelete: 'SET NULL' });
        Pqrs.belongsTo(Zona, { foreignKey: 'zoneId', as: 'zone' });
    };
    return Pqrs;
};
