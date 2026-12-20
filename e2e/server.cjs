const { execFile } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { seed } = require('./fixtures.cjs');
const { startLocalPostgres } = require('../scripts/local-postgres.cjs');

const run = promisify(execFile);
const backend = path.resolve(__dirname, '../backend');
const frontend = path.resolve(__dirname, '../frontend');
const baseURL = new URL(process.env.E2E_BASE_URL);
let dist;
let database;
let sequelize;
let server;

async function start() {
    database = await startLocalPostgres('e2e', 'crm_e2e_test');
    Object.assign(process.env, {
        NODE_ENV: 'test',
        ...database.env,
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
        database?.stop(),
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
