module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable('SamlRequests', {
            key: { type: Sequelize.STRING, primaryKey: true, allowNull: false },
            value: { type: Sequelize.TEXT, allowNull: false },
            expiresAt: { type: Sequelize.DATE, allowNull: false },
        });
        await queryInterface.addIndex('SamlRequests', ['expiresAt']);
    },
    async down(queryInterface) {
        await queryInterface.dropTable('SamlRequests');
    },
};
