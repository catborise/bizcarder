module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.sequelize.transaction(async (transaction) => {
            await queryInterface.createTable(
                'AgendaRolloverUndos',
                {
                    tokenHash: { type: Sequelize.STRING(64), allowNull: false, primaryKey: true },
                    ownerId: {
                        type: Sequelize.INTEGER,
                        allowNull: false,
                        references: { model: 'Users', key: 'id' },
                        onDelete: 'CASCADE',
                    },
                    actorUserId: {
                        type: Sequelize.INTEGER,
                        allowNull: false,
                        references: { model: 'Users', key: 'id' },
                        onDelete: 'CASCADE',
                    },
                    payload: { type: Sequelize.JSONB, allowNull: false },
                    expiresAt: { type: Sequelize.DATE, allowNull: false },
                },
                { transaction },
            );
            await queryInterface.addIndex('AgendaRolloverUndos', ['expiresAt'], {
                name: 'agenda_rollover_undos_expires_at',
                transaction,
            });
        });
    },

    async down(queryInterface) {
        await queryInterface.dropTable('AgendaRolloverUndos');
    },
};
