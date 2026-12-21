const assert = require('node:assert/strict');

async function main() {
    const target = URL.parse(process.argv[2] ?? '');
    assert(
        target?.protocol === 'https:' &&
            !target.username &&
            !target.password &&
            target.pathname === '/' &&
            !target.search &&
            !target.hash,
        'Usage: node scripts/release/smoke.cjs https://crm.example.org',
    );

    async function get(path, status, mime) {
        const response = await fetch(new URL(path, target), {
            redirect: 'manual',
            signal: AbortSignal.timeout(10_000),
        });
        assert.equal(response.status, status, `${path}: unexpected HTTP status`);
        assert.match(response.headers.get('content-type') ?? '', mime, `${path}: unexpected content type`);
        return response;
    }

    const json = /^application\/json\b/i;
    const health = await get('/health', 200, json);
    assert.deepEqual(await health.json(), { status: 'ok', db: 'connected' });

    const settings = await get('/api/settings', 200, json);
    assert.equal(typeof (await settings.json()).companyName, 'string');
    const config = await get('/auth/config', 200, json);
    assert.equal(typeof (await config.json()).samlEnabled, 'boolean');
    const csrf = config.headers.getSetCookie().find((cookie) => cookie.startsWith('csrf-token='));
    assert.match(csrf ?? '', /;\s*secure\b/i, '/auth/config: missing Secure CSRF cookie');

    const session = await get('/auth/me', 401, json);
    assert.equal((await session.json()).isAuthenticated, false);
    assert.match(session.headers.get('cache-control') ?? '', /\bno-store\b/i);
    for (const path of ['/api/cards?limit=1', '/api/agenda/day/2026-12-21']) {
        const response = await get(path, 401, json);
        await response.body.cancel();
    }

    const html = /^text\/html\b/i;
    const login = await get('/login', 200, html);
    assert.match(login.headers.get('strict-transport-security') ?? '', /\bmax-age=\d+/i);
    const entry = await login.text();
    assert.match(entry, /<div id="root">/);
    assert.match(await (await get('/agenda', 200, html)).text(), /<div id="root">/);
    const startup = entry.match(/<script\b[^>]*\bsrc="(\/assets\/[^"?#]+\.js)"/)?.[1];
    assert(startup, '/login: no same-origin Vite entry script');
    const bundle = await get(startup, 200, /^(?:application|text)\/javascript\b/i);
    await bundle.body.cancel();
    const worker = await get('/sw.js', 200, /^(?:application|text)\/javascript\b/i);
    assert.match(worker.headers.get('cache-control') ?? '', /\bno-cache\b/i);
    await worker.body.cancel();

    console.log(
        `Release smoke passed for ${target.origin}: TLS, health, public JSON, anonymous guards, SPA and assets.`,
    );
}

main().catch((error) => {
    console.error(error.cause?.message || error.message);
    process.exitCode = 1;
});
