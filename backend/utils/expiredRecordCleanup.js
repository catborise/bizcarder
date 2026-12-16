const { deleteExpiredUndoBatches } = require('../agenda/rolloverUndoStore');
const { deleteOldReminderDeliveries } = require('./reminderDelivery');
const { withJobLock, createBackgroundJob } = require('./backgroundJob');

function startExpiredRecordCleanup() {
    const job = createBackgroundJob({
        name: 'EXPIRED RECORD CLEANUP',
        work: () =>
            withJobLock(294716, async (transaction) => {
                await deleteExpiredUndoBatches(transaction);
                await deleteOldReminderDeliveries(transaction);
            }),
        interval: 60_000,
    });
    job.start();
    return job.stop;
}

module.exports = { startExpiredRecordCleanup };
