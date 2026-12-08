if (require.main === module) {
    require('./startServer')
        .startServer()
        .catch((error) => {
            console.error('Server startup failed:', error.message);
            process.exit(1);
        });
} else {
    module.exports = require('./app').createApp();
}
