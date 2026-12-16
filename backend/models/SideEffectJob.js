const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define(
    'SideEffectJob',
    {
        id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
        kind: { type: DataTypes.STRING(32), allowNull: false },
        payload: { type: DataTypes.JSONB, allowNull: false },
        availableAt: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.literal('clock_timestamp()') },
        claimId: { type: DataTypes.UUID, allowNull: true },
    },
    { timestamps: false, indexes: [{ fields: ['availableAt'] }] },
);
