'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.sequelize.transaction(async (transaction) => {
            await queryInterface.addColumn(
                'Users',
                'calendarFeedTokenHash',
                {
                    type: Sequelize.STRING(64),
                    allowNull: true,
                    unique: true,
                },
                { transaction },
            );
        });
    },

    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async (transaction) => {
            await queryInterface.removeColumn('Users', 'calendarFeedTokenHash', { transaction });
        });
    },
};
