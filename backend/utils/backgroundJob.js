const { QueryTypes } = require('sequelize');
const sequelize = require('../config/database');

async function withJobLock(lockId, work) {
    return sequelize.transaction(async (transaction) => {
        const [lock] = await sequelize.query('SELECT pg_try_advisory_xact_lock($lockId) AS acquired', {
            bind: { lockId },
            type: QueryTypes.SELECT,
            transaction,
        });
        return lock.acquired ? work(transaction) : undefined;
    });
}

function createBackgroundJob({ name, work, interval, shouldRun = () => true, initialDelay }) {
    let timer;
    let initial;
    let retry;
    let running = false;

    async function run() {
        if (running) return;
        clearTimeout(retry);
        retry = undefined;
        running = true;
        try {
            await work();
        } catch (error) {
            console.error(`[${name}]`, error.message);
            if (timer) retry = setTimeout(run, 60_000).unref();
        } finally {
            running = false;
        }
    }

    function start() {
        if (timer) return;
        timer = setInterval(() => {
            if (shouldRun(new Date())) void run();
        }, interval).unref();
        if (initialDelay !== undefined) initial = setTimeout(run, initialDelay).unref();
    }

    function stop() {
        clearInterval(timer);
        clearTimeout(initial);
        clearTimeout(retry);
        timer = initial = retry = undefined;
    }

    return { run, start, stop };
}

module.exports = { withJobLock, createBackgroundJob };
