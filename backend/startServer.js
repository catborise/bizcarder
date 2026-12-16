async function startServer() {
    const { createApp } = require('./app');
    const { readHttpConfig } = require('./config/environment');
    const { createSessionStore } = require('./config/session');
    const { sequelize, connectDatabase } = require('./models');
    const { logger } = require('./utils/logger');
    const { startAutoCleanup, stopAutoCleanup } = require('./utils/trashCleanup');
    const { startReminderNotifier, stopReminderNotifier } = require('./utils/reminderNotifier');
    const { startExpiredRecordCleanup } = require('./utils/expiredRecordCleanup');
    const { startSideEffectWorker, stopSideEffectWorker } = require('./utils/sideEffectQueue');
    const { stopRateLimitRedis } = require('./middleware/rateLimiter');

    const http = readHttpConfig();
    const { port } = http;
    await connectDatabase();
    const sessionStore = createSessionStore({ cleanup: true });
    await sessionStore.sync();
    const app = createApp(sessionStore, http);
    let stopExpiredRecordCleanup;
    const server = app.listen(port, (error) => {
        if (error) {
            logger.error('Server startup failed:', error.message);
            process.exit(1);
        }
        logger.info(`Server running on port ${port}`);
        startAutoCleanup();
        startReminderNotifier();
        startSideEffectWorker();
        stopExpiredRecordCleanup = startExpiredRecordCleanup();
    });

    let shuttingDown = false;
    const shutdown = (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        logger.info(`${signal} received. Shutting down gracefully...`);
        stopAutoCleanup();
        stopReminderNotifier();
        stopSideEffectWorker();
        stopExpiredRecordCleanup?.();
        sessionStore.stopExpiringSessions();
        server.close(async () => {
            try {
                await stopRateLimitRedis();
            } catch (error) {
                logger.error('Redis shutdown error:', error.message);
            }
            try {
                await sequelize.close();
            } catch (error) {
                logger.error('Sequelize shutdown error:', error.message);
            }
            process.exit(0);
        });
        setTimeout(() => process.exit(1), 10000).unref();
    };

    process.once('SIGTERM', () => shutdown('SIGTERM'));
    process.once('SIGINT', () => shutdown('SIGINT'));
}

module.exports = { startServer };
