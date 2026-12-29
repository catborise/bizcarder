const assert = require('node:assert/strict');
const https = require('node:https');

async function main() {
    const [, , origin, mode, ...extra] = process.argv;
    const target = URL.parse(origin ?? '');
    const loopback = mode === '--loopback';
    assert(
        target?.protocol === 'https:' &&
            !target.username &&
            !target.password &&
            target.pathname === '/' &&
            !target.search &&
            !target.hash &&
            (mode === undefined || loopback) &&
            extra.length === 0,
        'Usage: node scripts/release/smoke.cjs https://crm.example.org [--loopback]',
    );

    async function get(path, status, mime, readBody = true) {
        const url = new URL(path, target);
        const response = await new Promise((resolve, reject) => {
            const options = { rejectUnauthorized: true, signal: AbortSignal.timeout(10_000) };
            if (loopback) {
                options.hostname = '127.0.0.1';
                options.servername = url.hostname;
                options.headers = { Host: url.host };
            }
            https.get(url, options, resolve).once('error', reject);
        });
        try {
            assert.equal(response.statusCode, status, `${path}: unexpected HTTP status`);
            assert.match(response.headers['content-type'] ?? '', mime, `${path}: unexpected content type`);
            if (!readBody) return { headers: response.headers };
            const chunks = [];
            for await (const chunk of response) chunks.push(chunk);
            return { headers: response.headers, body: Buffer.concat(chunks).toString('utf8') };
        } finally {
            response.destroy();
        }
    }

    const json = /^application\/json\b/i;
    const health = await get('/health', 200, json);
    assert.deepEqual(JSON.parse(health.body), { status: 'ok', db: 'connected' });

    const settings = await get('/api/settings', 200, json);
    assert.equal(typeof JSON.parse(settings.body).companyName, 'string');
    const config = await get('/auth/config', 200, json);
    assert.equal(typeof JSON.parse(config.body).samlEnabled, 'boolean');
    const csrf = config.headers['set-cookie']?.find((cookie) => cookie.startsWith('csrf-token='));
    assert.match(csrf ?? '', /;\s*secure\b/i, '/auth/config: missing Secure CSRF cookie');

    const session = await get('/auth/me', 401, json);
    assert.equal(JSON.parse(session.body).isAuthenticated, false);
    assert.match(session.headers['cache-control'] ?? '', /\bno-store\b/i);
    for (const path of ['/api/cards?limit=1', '/api/agenda/day/2026-12-21']) {
        await get(path, 401, json, false);
    }

    const html = /^text\/html\b/i;
    const login = await get('/login', 200, html);
    assert.match(login.headers['strict-transport-security'] ?? '', /\bmax-age=\d+/i);
    const entry = login.body;
    assert.match(entry, /<div id="root">/);
    assert.match((await get('/agenda', 200, html)).body, /<div id="root">/);
    const startup = entry.match(/<script\b[^>]*\bsrc="(\/assets\/[^"?#]+\.js)"/)?.[1];
    assert(startup, '/login: no same-origin Vite entry script');
    await get(startup, 200, /^(?:application|text)\/javascript\b/i, false);
    const worker = await get('/sw.js', 200, /^(?:application|text)\/javascript\b/i, false);
    assert.match(worker.headers['cache-control'] ?? '', /\bno-cache\b/i);

    console.log(
        `Release smoke passed for ${target.origin}: TLS, health, public JSON, anonymous guards, SPA and assets.`,
    );
}

main().catch((error) => {
    console.error(error.cause?.message || error.message);
    process.exitCode = 1;
});
