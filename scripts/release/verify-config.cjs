const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

try {
    const [, , database, uploads] = process.argv;
    assert(database && uploads, 'Expected database and uploads volume names');
    const config = JSON.parse(readFileSync(0, 'utf8'));
    const { DB_HOST, DB_PORT, DB_NAME } = config.services.backend.environment;
    assert.equal(DB_HOST, 'db', 'Backend must use the Compose db service');
    assert.equal(String(DB_PORT), '5432', 'Backend must use the Compose PostgreSQL port');
    assert.equal(DB_NAME, database, 'Configured database differs from the recorded target');
    const mount = config.services.backend.volumes.find((volume) => volume.target === '/app/uploads');
    assert.equal(mount?.type, 'volume', 'Backend uploads must use a named volume');
    assert.equal(mount.source, 'crm_uploads', 'Backend must mount the recorded uploads volume');
    assert.equal(
        config.volumes.crm_uploads.name,
        uploads,
        'Configured uploads volume differs from the recorded target',
    );
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
