const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { mkdir, mkdtemp, readFile, rm, symlink } = require('node:fs/promises');
const { cpus, tmpdir } = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { gzipSync } = require('node:zlib');
const { startLocalPostgres } = require('../local-postgres.cjs');
const { password } = require('./workload.cjs');

const run = promisify(execFile);
const root = path.resolve(__dirname, '../..');
const baseline = 'e1ae4b3';
const refs = [baseline, process.argv[2] ?? 'HEAD'];
const controller = new AbortController();

function command(file, args, options) {
    return run(file, args, { cwd: root, signal: controller.signal, timeout: 180_000, ...options });
}

async function snapshot(tmp, ref, label) {
    const { stdout } = await command('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]);
    const commit = stdout.trim();
    const folder = path.join(tmp, label);
    const archive = `${folder}.tar`;
    await mkdir(folder);
    await command('git', ['archive', '--format=tar', `--output=${archive}`, commit, 'backend', 'frontend']);
    await command('tar', ['-xf', archive, '-C', folder]);
    for (const project of ['backend', 'frontend']) {
        const installed = await readFile(path.join(root, project, 'package-lock.json'));
        const expected = await readFile(path.join(folder, project, 'package-lock.json'));
        assert(installed.equals(expected), `${project} lockfile differs for ${ref}; use matching dependencies`);
        await symlink(path.join(root, project, 'node_modules'), path.join(folder, project, 'node_modules'), 'dir');
    }
    return { commit, folder, runs: [] };
}

async function migrate(revision, env) {
    const cwd = path.join(revision.folder, 'backend');
    await command(path.join(cwd, 'node_modules/.bin/sequelize-cli'), ['db:migrate'], { cwd, env });
}

async function initialBundle(revision) {
    const frontend = path.join(revision.folder, 'frontend');
    // The production build entry synchronizes locale files before building.
    await command('npm', ['run', 'build'], {
        cwd: frontend,
        env: { ...process.env, NODE_ENV: 'production', VITE_API_URL: '' },
    });

    const dist = path.join(frontend, 'dist');
    const html = await readFile(path.join(dist, 'index.html'), 'utf8');
    const files = new Set();
    for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
        const moduleOrStyle = /\b(?:type="module"|rel="(?:modulepreload|stylesheet)")/.test(tag);
        const file = /\b(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/.exec(tag)?.[1];
        if (moduleOrStyle && file) files.add(file);
    }
    assert(
        [...files].some((file) => file.endsWith('.js')),
        'No local startup JavaScript in Vite index.html',
    );

    const result = { js: { files: 0, raw: 0, gzip: 0 }, css: { files: 0, raw: 0, gzip: 0 } };
    for (const file of files) {
        const contents = await readFile(path.join(dist, file));
        const type = file.endsWith('.js') ? result.js : result.css;
        type.files++;
        type.raw += contents.length;
        type.gzip += gzipSync(contents).length;
    }
    return result;
}

function percentile(values, fraction) {
    const ordered = values.toSorted((a, b) => a - b);
    return ordered[Math.ceil(ordered.length * fraction) - 1];
}

function timings(samples, field) {
    const values = samples.map((sample) => sample[field]);
    return { p50: percentile(values, 0.5), p95: percentile(values, 0.95) };
}

function summarize(revision) {
    const { commit, runs, bundle } = revision;
    const cases = {};
    for (const [name, first] of Object.entries(runs[0].cases)) {
        const samples = runs.flatMap((run) => {
            assert.deepEqual(run.cases[name].ids, first.ids, `Fixture results changed across runs for ${name}`);
            return run.cases[name].samples;
        });
        cases[name] = {
            rows: first.ids.length,
            sqlCount: [...new Set(samples.map((sample) => sample.sqlCount))].sort((a, b) => a - b),
            sqlMs: timings(samples, 'sqlMs'),
            httpMs: timings(samples, 'httpMs'),
        };
    }
    return { commit, cases, memory: runs.map((run) => run.memory), bundle };
}

async function compare(tmp, postgres) {
    const environments = [postgres.env, { ...postgres.env, DB_NAME: 'crm_perf_candidate' }].map((db) => ({
        ...process.env,
        ...db,
        NODE_ENV: 'test',
        SESSION_SECRET: randomBytes(32).toString('hex'),
        SESSION_SECURE: 'false',
        CRM_API_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
        SMTP_HOST: '',
        SAML_ENTRY_POINT: '',
        SAML_CERT: '',
        REDIS_URL: '',
        TRUST_PROXY: '',
        FRONTEND_URL: 'http://127.0.0.1',
        AGENDA_TIMEZONE: 'UTC',
        TZ: 'UTC',
        DB_POOL_MIN: '2',
        DB_POOL_MAX: '10',
    }));
    const revisions = [await snapshot(tmp, refs[0], 'baseline'), await snapshot(tmp, refs[1], 'candidate')];
    const docker = (args) => command('docker', ['exec', postgres.name, ...args]);
    const psql = (db, args) =>
        docker(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', db.DB_USER, '-d', db.DB_NAME, ...args]);

    console.error('Migrating baseline, seeding representative data and migrating its copy');
    await migrate(revisions[0], environments[0]);
    const bcrypt = require('../../backend/node_modules/bcryptjs');
    const hash = bcrypt.hashSync(password, 12);
    await command('docker', ['cp', path.join(__dirname, 'fixtures.sql'), `${postgres.name}:/tmp/fixtures.sql`]);
    await psql(environments[0], ['-v', `password_hash=${hash}`, '-f', '/tmp/fixtures.sql']);
    await docker(['createdb', '-U', environments[0].DB_USER, '-T', environments[0].DB_NAME, environments[1].DB_NAME]);
    await migrate(revisions[1], environments[1]);
    for (const env of environments) {
        await psql(env, ['-c', 'VACUUM (ANALYZE)']);
    }
    const { stdout: version } = await psql(environments[0], ['-Atc', 'SHOW server_version']);

    for (const revision of revisions) {
        console.error(`Building production frontend ${revision.commit.slice(0, 7)}`);
        revision.bundle = await initialBundle(revision);
    }

    const output = path.join(tmp, 'workload.json');
    for (let round = 0; round < 3; round++) {
        const order = round % 2 === 0 ? [0, 1] : [1, 0];
        for (const i of order) {
            const revision = revisions[i];
            console.error(`Workload round ${round + 1}/3 — ${revision.commit.slice(0, 7)}`);
            await command(
                process.execPath,
                ['--expose-gc', path.join(__dirname, 'workload.cjs'), revision.folder, output],
                {
                    env: environments[i],
                },
            );
            revision.runs.push(JSON.parse(await readFile(output, 'utf8')));
        }
    }
    for (const [name, scenario] of Object.entries(revisions[0].runs[0].cases)) {
        assert.deepEqual(revisions[1].runs[0].cases[name].ids, scenario.ids, `Different rows returned for ${name}`);
    }

    return {
        node: process.version,
        postgres: version.trim(),
        cpu: cpus()[0]?.model,
        baseline: summarize(revisions[0]),
        candidate: summarize(revisions[1]),
    };
}

async function main() {
    const tmp = await mkdtemp(path.join(tmpdir(), 'crm-r28-'));
    let postgres;
    try {
        postgres = await startLocalPostgres('r28', 'crm_perf_baseline');
        console.log(JSON.stringify(await compare(tmp, postgres), null, 2));
    } finally {
        try {
            await postgres?.stop();
        } finally {
            await rm(tmp, { recursive: true, force: true });
        }
    }
}

process.once('SIGINT', () => controller.abort());
process.once('SIGTERM', () => controller.abort());
main().catch((error) => {
    console.error(error.stderr || error.message);
    process.exitCode = 1;
});
