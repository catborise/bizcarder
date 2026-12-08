const { loadEnvironment, readDatabaseConfig } = require('./environment');

loadEnvironment({ includeWorkingDirectory: true });

module.exports = {
    development: readDatabaseConfig('development'),
    test: readDatabaseConfig('test'),
    production: readDatabaseConfig('production'),
};
