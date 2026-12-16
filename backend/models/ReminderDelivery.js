const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define(
    'ReminderDelivery',
    {
        kind: { type: DataTypes.STRING(10), primaryKey: true },
        recordId: { type: DataTypes.INTEGER, primaryKey: true },
        reminderAt: { type: DataTypes.DATE, primaryKey: true },
        claimId: { type: DataTypes.UUID, allowNull: false },
        retryAt: { type: DataTypes.DATE, allowNull: false },
        sent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    { timestamps: false, indexes: [{ fields: ['reminderAt'] }] },
);
