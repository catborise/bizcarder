const { migrateUnfinishedEntries, undoMigrateEntries } = require('../../agenda/services/rollover');
const { AgendaError } = require('../../agenda/services/errors');
const { AuditLog, sequelize } = require('../../models');

async function run() {
    const [operation, args] = process.argv.slice(2);
    const { ownerId, body } = JSON.parse(args);
    const access = { ownerId, actorUserId: ownerId, isOwner: true };
    const audit = ({ action, details, transaction }) =>
        AuditLog.create({ action, details, userId: ownerId }, { transaction });
    try {
        const handler = operation === 'migrate' ? migrateUnfinishedEntries : undoMigrateEntries;
        const data = await handler({ access, body, audit });
        process.stdout.write(JSON.stringify({ pid: process.pid, data }));
    } catch (error) {
        if (!(error instanceof AgendaError)) throw error;
        process.stdout.write(JSON.stringify({ pid: process.pid, errorCode: error.code }));
    } finally {
        await sequelize.close();
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
