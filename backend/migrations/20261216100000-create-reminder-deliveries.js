module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.sequelize.transaction(async (transaction) => {
            await queryInterface.createTable(
                'ReminderDeliveries',
                {
                    kind: { type: Sequelize.STRING(10), primaryKey: true, allowNull: false },
                    recordId: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
                    reminderAt: { type: Sequelize.DATE, primaryKey: true, allowNull: false },
                    claimId: { type: Sequelize.UUID, allowNull: false },
                    retryAt: { type: Sequelize.DATE, allowNull: false },
                    sent: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
                },
                { transaction },
            );
            await queryInterface.addIndex('ReminderDeliveries', ['reminderAt'], { transaction });
        });
    },

    async down(queryInterface) {
        await queryInterface.dropTable('ReminderDeliveries');
    },
};
