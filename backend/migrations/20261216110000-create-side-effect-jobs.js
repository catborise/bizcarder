module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.sequelize.transaction(async (transaction) => {
            await queryInterface.createTable(
                'SideEffectJobs',
                {
                    id: { type: Sequelize.UUID, primaryKey: true, allowNull: false },
                    kind: { type: Sequelize.STRING(32), allowNull: false },
                    payload: { type: Sequelize.JSONB, allowNull: false },
                    availableAt: {
                        type: Sequelize.DATE,
                        allowNull: false,
                        defaultValue: Sequelize.literal('clock_timestamp()'),
                    },
                    claimId: { type: Sequelize.UUID, allowNull: true },
                },
                { transaction },
            );
            await queryInterface.addIndex('SideEffectJobs', ['availableAt'], { transaction });
        });
    },

    async down(queryInterface) {
        await queryInterface.dropTable('SideEffectJobs');
    },
};
