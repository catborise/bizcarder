const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const password = 'PerformanceFixture!42';
const cases = [
    { name: 'cards', url: '/api/cards?page=1&limit=50&sort=newest', field: 'cards' },
    { name: 'cardSearch', url: '/api/cards?search=Company%2017&limit=50&sort=newest', field: 'cards' },
    { name: 'day', url: '/api/agenda/day/2026-06-15', field: 'entries' },
    { name: 'delegatedDay', url: '/api/agenda/day/2026-06-15?ownerId=1', field: 'entries', delegate: true },
    {
        name: 'agendaSearch',
        url: '/api/agenda/search?q=Quarterly&fromDate=2026-05-01&toDate=2026-07-29',
        field: 'entries',
    },
    { name: 'agendaAudit', url: '/api/agenda/audit-logs?limit=50', field: 'logs' },
];

async function request(origin, url, options) {
    const response = await fetch(origin + url, { ...options, signal: AbortSignal.timeout(10_000) });
    const body = await response.json();
    assert.equal(response.status, 200, `${url}: ${response.status} ${JSON.stringify(body).slice(0, 300)}`);
    return { response, body };
}

async function login(origin, username) {
    const { response } = await request(origin, '/auth/local/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
    });
    const cookies = response.headers.getSetCookie().map((value) => value.split(';', 1)[0]);
    assert(
        cookies.some((cookie) => cookie.startsWith('bizcarder.sid=')),
        `Missing session for ${username}`,
    );
    return { cookie: cookies.join('; ') };
}

async function main() {
    const [snapshot, output] = process.argv.slice(2);
    const backend = path.join(snapshot, 'backend');
    const { sequelize } = require(path.join(backend, 'models'));
    const { logger } = require(path.join(backend, 'utils/logger'));
    logger.silent = true;
    const session = require(path.join(backend, 'node_modules/express-session'));
    const SequelizeStore = require(path.join(backend, 'node_modules/connect-session-sequelize'))(session.Store);
    const sessionStore = new SequelizeStore({ db: sequelize, checkExpirationInterval: 0 });
    await sessionStore.sync();
    const app = require(path.join(backend, 'server.js'));
    const server = await new Promise((resolve, reject) => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
        listener.once('error', reject);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    let sample;
    const queries = new WeakMap();
    sequelize.addHook('beforeQuery', (_options, query) => {
        if (sample) queries.set(query, { sample, started: performance.now() });
    });
    sequelize.addHook('afterQuery', (_options, query) => {
        const timing = queries.get(query);
        if (!timing) return;
        timing.sample.sqlCount++;
        timing.sample.sqlMs += performance.now() - timing.started;
        queries.delete(query);
    });

    try {
        const owner = await login(origin, 'perf_1');
        const delegate = await login(origin, 'perf_2');
        const results = {};
        for (const scenario of cases) {
            results[scenario.name] = { samples: [] };
        }

        async function runCase(scenario, measure) {
            const result = results[scenario.name];
            sample = measure ? { sqlCount: 0, sqlMs: 0 } : undefined;
            const start = performance.now();
            const { body } = await request(origin, scenario.url, { headers: scenario.delegate ? delegate : owner });
            const httpMs = performance.now() - start;

            const rows = body[scenario.field];
            assert(rows?.length > 0, `No fixture results for ${scenario.name}`);
            if (scenario.delegate) {
                assert.equal(body.access.isDelegate, true);
                assert(
                    rows.every((row) => !row.isPrivate),
                    'Unexpected private rows in delegated day',
                );
            }
            const ids = rows.map((row) => row.id).sort((a, b) => a - b);
            if (result.ids) assert.deepEqual(ids, result.ids, `Fixture results changed for ${scenario.name}`);
            else result.ids = ids;

            if (sample) {
                assert(sample.sqlCount > 0, `No SQL measured for ${scenario.name}`);
                result.samples.push({ ...sample, httpMs });
            }
            sample = undefined;
        }

        for (let i = 0; i < 6; i++) {
            for (const scenario of cases) await runCase(scenario, false);
        }
        global.gc();
        const warm = process.memoryUsage();
        for (let i = 0; i < 25; i++) {
            for (const scenario of cases) await runCase(scenario, true);
        }
        global.gc();
        const after = process.memoryUsage();
        await writeFile(
            output,
            JSON.stringify({
                cases: results,
                memory: {
                    warmHeapBytes: warm.heapUsed,
                    afterHeapBytes: after.heapUsed,
                    peakRssBytes: process.resourceUsage().maxRSS * 1024,
                },
            }),
        );
    } finally {
        await new Promise((resolve) => {
            server.close(resolve);
            server.closeAllConnections();
        });
        await sequelize.close();
    }
}

// The pre-refactor app's session cleanup interval is active even when loaded without its server.
if (require.main === module) {
    main().then(
        () => process.exit(0),
        (error) => {
            console.error(error);
            process.exit(1);
        },
    );
}

module.exports = { password };
