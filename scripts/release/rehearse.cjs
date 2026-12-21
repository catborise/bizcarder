const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { mkdir, mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { startLocalPostgres } = require('../local-postgres.cjs');

const run = promisify(execFile);
const backend = path.resolve(__dirname, '../../backend');
const p0 = '20261202100000-create-saml-requests.js';
const restored = 'crm_r30_restored';
const seed = `
    INSERT INTO "Users" (username, email, "isApproved", "createdAt", "updatedAt")
    VALUES ('owner', 'r30-owner@example.test', true, now(), now()),
           ('delegate', 'r30-delegate@example.test', true, now(), now());
    INSERT INTO "BusinessCards" ("firstName", "lastName", "ownerId", "frontImageUrl", "createdAt", "updatedAt")
    VALUES ('Backup', 'Card', 1, '/uploads/fixture.jpg', now(), now());
    INSERT INTO "AgendaEntries" ("ownerId", date, content, "createdAt", "updatedAt")
    VALUES (1, '2026-12-21', 'Saved agenda entry', now(), now());
    INSERT INTO "AuditLogs" (action, details, "userId", "createdAt", "updatedAt")
    VALUES ('AGENDA_ENTRY_CREATE', 'Ajanda kaydı eklendi (2026-12-21, id=1, ownerId=1, actorId=2)', 2, now(), now()),
           ('AGENDA_ENTRY_CREATE', 'Unstructured legacy event', 2, now(), now());
`;

const snapshot = `
    SELECT json_build_object(
        'migrations', (SELECT count(*) FROM "SequelizeMeta"),
        'users', (SELECT count(*) FROM "Users"),
        'card', (SELECT "frontImageUrl" FROM "BusinessCards" WHERE "firstName" = 'Backup'),
        'entry', (SELECT content FROM "AgendaEntries" WHERE "ownerId" = 1),
        'audit', (SELECT json_agg(details ORDER BY id) FROM "AuditLogs")
    );
`;

async function verifyUploads(tmp) {
    const source = path.join(tmp, 'original');
    const target = path.join(tmp, 'restored');
    const archive = path.join(tmp, 'uploads.tgz');
    const fixture = 'synthetic card image bytes';
    await mkdir(path.join(source, 'uploads'), { recursive: true });
    await mkdir(target);
    await writeFile(path.join(source, 'uploads/fixture.jpg'), fixture);
    await run('tar', ['-czf', archive, '-C', source, 'uploads']);
    await run('tar', ['-xzf', archive, '-C', target]);
    assert.equal(await readFile(path.join(target, 'uploads/fixture.jpg'), 'utf8'), fixture);
}

async function rehearse(postgres, tmp) {
    const { DB_NAME: candidate, DB_USER: user } = postgres.env;
    const docker = (args) => run('docker', ['exec', postgres.name, ...args], { timeout: 60_000 });
    const sql = async (db, query) => {
        const { stdout } = await docker(['psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', user, '-d', db, '-c', query]);
        return stdout.trim();
    };
    const migrate = (db, ...args) =>
        run(path.join(backend, 'node_modules/.bin/sequelize-cli'), ['db:migrate', ...args], {
            cwd: backend,
            env: { ...process.env, ...postgres.env, DB_NAME: db, NODE_ENV: 'test' },
            timeout: 90_000,
        });

    await migrate(candidate, '--to', p0);
    await sql(candidate, seed);
    const before = JSON.parse(await sql(candidate, snapshot));
    assert.equal(before.migrations, 9);
    await docker(['pg_dump', '-Fc', '-U', user, '-d', candidate, '-f', '/tmp/pre-release.dump']);
    await verifyUploads(tmp);

    await migrate(candidate);
    await migrate(candidate);
    const after = JSON.parse(await sql(candidate, snapshot));
    assert.deepEqual(after, { ...before, migrations: before.migrations + 4 });
    const tables = await sql(
        candidate,
        `
        SELECT count(*) FROM pg_tables WHERE schemaname = 'public'
        AND tablename IN ('AgendaRolloverUndos', 'ReminderDeliveries', 'SideEffectJobs');
    `,
    );
    assert.equal(tables, '3');
    const audit = JSON.parse(
        await sql(
            candidate,
            `
        SELECT json_agg(json_build_array("ownerId", "actorId", "sourceType", "sourceId") ORDER BY id)
        FROM "AuditLogs";
    `,
        ),
    );
    assert.deepEqual(audit, [
        [1, 2, 'agenda_entry', '1'],
        [null, 2, null, null],
    ]);
    console.log('P0 to R30: four migrations applied, repeated migrate succeeded, records and audit backfill verified.');

    await docker(['createdb', '-T', 'template0', '-U', user, restored]);
    await docker(['pg_restore', '--single-transaction', '-U', user, '-d', restored, '/tmp/pre-release.dump']);
    assert.deepEqual(JSON.parse(await sql(restored, snapshot)), before);
    assert.equal(
        await sql(
            restored,
            `
        SELECT count(*) FROM pg_tables WHERE schemaname = 'public'
        AND tablename IN ('AgendaRolloverUndos', 'ReminderDeliveries', 'SideEffectJobs');
    `,
        ),
        '0',
    );
    assert.equal(
        await sql(
            restored,
            `
        SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
        AND table_name = 'AuditLogs' AND column_name IN ('ownerId', 'actorId', 'sourceType', 'sourceId');
    `,
        ),
        '0',
    );
    assert.deepEqual(JSON.parse(await sql(candidate, snapshot)), after);
    console.log(
        'Rollback: P0 dump restored to an empty database, uploads restored separately, migrated database preserved.',
    );

    await migrate(restored);
    assert.deepEqual(JSON.parse(await sql(restored, snapshot)), after);
    console.log('Redeploy: all four migrations reapplied to the restored snapshot.');
}

async function main() {
    const tmp = await mkdtemp(path.join(tmpdir(), 'crm-r30-'));
    let postgres;
    try {
        postgres = await startLocalPostgres('r30', 'crm_r30_candidate');
        await rehearse(postgres, tmp);
    } finally {
        try {
            await postgres?.stop();
        } finally {
            await rm(tmp, { recursive: true, force: true });
        }
    }
}

main().catch((error) => {
    console.error(error.stderr || error);
    process.exitCode = 1;
});
