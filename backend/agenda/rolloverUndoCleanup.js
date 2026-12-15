const { deleteExpiredUndoBatches } = require('./rolloverUndoStore');

function startRolloverUndoCleanup() {
    let running = false;
    const timer = setInterval(async () => {
        if (running) return;
        running = true;
        try {
            await deleteExpiredUndoBatches();
        } catch (error) {
            console.error('[AGENDA UNDO CLEANUP ERROR]', error.message);
        } finally {
            running = false;
        }
    }, 60 * 1000);
    timer.unref();
    return () => clearInterval(timer);
}

module.exports = { startRolloverUndoCleanup };
