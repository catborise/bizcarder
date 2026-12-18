const { execFile } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const { seed } = require('./fixtures.cjs');

const run = promisify(execFile);
const backend = path.resolve(__dirname, '../backend');
const frontend = path.resolve(__dirname, '../frontend');
const baseURL = new URL(process.env.E2E_BASE_URL);
const container = `crm-e2e-${randomBytes(8).toString('hex')}`;
const database = { user: 'crm_e2e', name: 'crm_e2e_test', password: randomBytes(24).toString('hex') };
let dist;
let databaseStarted = false;
let sequelize;
let server;

async function startDatabase() {
    await run(
        'docker',
        [
            'run',
            '--detach',
            '--rm',
            '--name',
            container,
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
                POSTGRES_USER: database.user,
                POSTGRES_DB: database.name,
                POSTGRES_PASSWORD: database.password,
            },
        },
    );
    databaseStarted = true;

    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
        try {
            await run('docker', ['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', database.user]);
            const { stdout } = await run('docker', ['port', container, '5432/tcp']);
            const port = stdout.trim().match(/^127\.0\.0\.1:(\d+)$/)?.[1];
            if (!port) throw new Error('Docker did not publish PostgreSQL on loopback');
            return port;
        } catch (error) {
            if (error.code !== 1 && error.code !== 2) throw error;
            await delay(250);
        }
    }
    throw new Error('Test PostgreSQL did not become ready within 30 seconds');
}

async function start() {
    const port = await startDatabase();
    Object.assign(process.env, {
        NODE_ENV: 'test',
        DB_HOST: '127.0.0.1',
        DB_PORT: port,
        DB_USER: database.user,
        DB_NAME: database.name,
        DB_PASSWORD: database.password,
        FRONTEND_URL: baseURL.origin,
        SESSION_SECRET: randomBytes(32).toString('hex'),
        SESSION_SECURE: 'false',
        CRM_API_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
        REDIS_URL: '',
        SMTP_HOST: '',
        SAML_ENTRY_POINT: '',
        SAML_CERT: '',
        TRUST_PROXY: '',
        AGENDA_TIMEZONE: 'UTC',
        TZ: 'UTC',
    });

    await run(path.join(backend, 'node_modules/.bin/sequelize-cli'), ['db:migrate'], { cwd: backend });
    const { createApp } = require('../backend/app');
    const { createSessionStore } = require('../backend/config/session');
    const { encrypt } = require('../backend/utils/encryption');
    const { logger } = require('../backend/utils/logger');
    const { File } = require('../backend/node_modules/winston').transports;
    for (const transport of logger.transports.filter((transport) => transport instanceof File)) {
        logger.remove(transport);
        transport.close();
    }
    const models = require('../backend/models');
    sequelize = models.sequelize;
    await seed(models, encrypt);
    const sessionStore = createSessionStore();
    await sessionStore.sync();

    dist = await mkdtemp(path.join(tmpdir(), 'crm-e2e-'));
    await run(path.join(frontend, 'node_modules/.bin/vite'), ['build', '--outDir', dist], {
        cwd: frontend,
        env: { ...process.env, NODE_ENV: 'production', VITE_API_URL: '' },
    });

    const express = require('../backend/node_modules/express');
    const site = express();
    site.use(express.static(dist));
    site.get(['/login', '/contacts', '/agenda', '/agenda/share/:token', '/trash'], (_req, res) =>
        res.sendFile(path.join(dist, 'index.html')),
    );
    site.use(createApp(sessionStore));
    await new Promise((resolve, reject) => {
        server = site.listen(Number(baseURL.port), baseURL.hostname, resolve);
        server.once('error', reject);
    });
}

async function cleanup() {
    if (server?.listening) {
        await new Promise((resolve) => {
            server.close(resolve);
            server.closeAllConnections();
        });
    }
    const results = await Promise.allSettled([
        sequelize?.close(),
        databaseStarted && run('docker', ['stop', '--time', '2', container]),
        dist && rm(dist, { recursive: true, force: true }),
    ]);
    for (const result of results) {
        if (result.status === 'rejected') {
            console.error(result.reason.message);
            process.exitCode = 1;
        }
    }
}

const startup = start();
let stopping = false;
async function stop() {
    if (stopping) return;
    stopping = true;
    await startup.catch(() => {});
    await cleanup();
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
startup.catch((error) => {
    console.error(error.stderr || error.message);
    process.exitCode = 1;
    return stop();
});
