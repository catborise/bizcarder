const { execFile } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');

const run = promisify(execFile);

async function startLocalPostgres(prefix, databaseName) {
    const name = `crm-${prefix}-${randomBytes(8).toString('hex')}`;
    const user = 'crm_test';
    const password = randomBytes(24).toString('hex');
    const stop = () => run('docker', ['stop', '--time', '2', name]);

    await run(
        'docker',
        [
            'run',
            '--detach',
            '--rm',
            '--name',
            name,
            '--publish',
            '127.0.0.1::5432',
            '--env',
            'POSTGRES_USER',
            '--env',
            'POSTGRES_DB',
            '--env',
            'POSTGRES_PASSWORD',
            'postgres:18-alpine',
        ],
        {
            env: {
                ...process.env,
                POSTGRES_USER: user,
                POSTGRES_DB: databaseName,
                POSTGRES_PASSWORD: password,
            },
        },
    );

    try {
        const deadline = Date.now() + 30_000;
        while (Date.now() < deadline) {
            try {
                await run('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', user]);
                const { stdout } = await run('docker', ['port', name, '5432/tcp']);
                const port = stdout.trim().match(/^127\.0\.0\.1:(\d+)$/)?.[1];
                if (!port) throw new Error('Docker did not publish PostgreSQL on loopback');
                return {
                    name,
                    stop,
                    env: {
                        DB_HOST: '127.0.0.1',
                        DB_PORT: port,
                        DB_USER: user,
                        DB_NAME: databaseName,
                        DB_PASSWORD: password,
                    },
                };
            } catch (error) {
                if (error.code !== 1 && error.code !== 2) throw error;
                await delay(250);
            }
        }
        throw new Error('Test PostgreSQL did not become ready within 30 seconds');
    } catch (error) {
        try {
            await stop();
        } catch (cleanupError) {
            throw new AggregateError([error, cleanupError], `Could not initialize or stop ${name}`);
        }
        throw error;
    }
}

module.exports = { startLocalPostgres };
