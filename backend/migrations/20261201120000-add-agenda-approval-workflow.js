'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.sequelize.transaction(async (transaction) => {
            await queryInterface.addColumn(
                'AgendaEntries',
                'approvalStatus',
                {
                    type: Sequelize.ENUM('none', 'pending_approval', 'approved', 'rejected'),
                    allowNull: false,
                    defaultValue: 'none',
                },
                { transaction },
            );
            await queryInterface.addColumn(
                'AgendaEntries',
                'proposedDate',
                {
                    type: Sequelize.DATEONLY,
                    allowNull: true,
                },
                { transaction },
            );
            await queryInterface.addColumn(
                'AgendaEntries',
                'proposedTimeSlot',
                {
                    type: Sequelize.STRING(5),
                    allowNull: true,
                },
                { transaction },
            );
            await queryInterface.addColumn(
                'AgendaEntries',
                'proposedEndTime',
                {
                    type: Sequelize.STRING(5),
                    allowNull: true,
                },
                { transaction },
            );
            await queryInterface.addColumn(
                'AgendaEntries',
                'approvalNote',
                {
                    type: Sequelize.STRING(500),
                    allowNull: true,
                },
                { transaction },
            );
            await queryInterface.addColumn(
                'AgendaEntries',
                'approvedByUserId',
                {
                    type: Sequelize.INTEGER,
                    allowNull: true,
                    references: {
                        model: 'Users',
                        key: 'id',
                    },
                    onDelete: 'SET NULL',
                },
                { transaction },
            );
            await queryInterface.addColumn(
                'AgendaEntries',
                'approvedAt',
                {
                    type: Sequelize.DATE,
                    allowNull: true,
                },
                { transaction },
            );

            await queryInterface.addIndex('AgendaEntries', ['ownerId', 'approvalStatus'], {
                name: 'agenda_entries_owner_approval_idx',
                transaction,
            });
        });
    },

    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async (transaction) => {
            await queryInterface.removeIndex('AgendaEntries', 'agenda_entries_owner_approval_idx', { transaction });
            await queryInterface.removeColumn('AgendaEntries', 'approvedAt', { transaction });
            await queryInterface.removeColumn('AgendaEntries', 'approvedByUserId', { transaction });
            await queryInterface.removeColumn('AgendaEntries', 'approvalNote', { transaction });
            await queryInterface.removeColumn('AgendaEntries', 'proposedEndTime', { transaction });
            await queryInterface.removeColumn('AgendaEntries', 'proposedTimeSlot', { transaction });
            await queryInterface.removeColumn('AgendaEntries', 'proposedDate', { transaction });
            await queryInterface.removeColumn('AgendaEntries', 'approvalStatus', { transaction });
            await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_AgendaEntries_approvalStatus";', {
                transaction,
            });
        });
    },
};
