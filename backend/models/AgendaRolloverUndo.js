const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define(
    'AgendaRolloverUndo',
    {
        tokenHash: { type: DataTypes.STRING(64), allowNull: false, primaryKey: true },
        ownerId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: 'Users', key: 'id' },
            onDelete: 'CASCADE',
        },
        actorUserId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: 'Users', key: 'id' },
            onDelete: 'CASCADE',
        },
        payload: { type: DataTypes.JSONB, allowNull: false },
        expiresAt: { type: DataTypes.DATE, allowNull: false },
    },
    {
        tableName: 'AgendaRolloverUndos',
        timestamps: false,
        indexes: [{ name: 'agenda_rollover_undos_expires_at', fields: ['expiresAt'] }],
    },
);
