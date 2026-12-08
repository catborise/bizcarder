const { Sequelize } = require('sequelize');
const { readDatabaseConfig } = require('./environment');

module.exports = new Sequelize(readDatabaseConfig());
