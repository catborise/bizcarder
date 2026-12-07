function validateProductionEnv(env = process.env) {
    if (env.NODE_ENV !== 'production') return;
    for (const key of ['SESSION_SECRET', 'CRM_API_ENCRYPTION_KEY']) {
        if (!env[key] || env[key].length < 32 || /replace_with|change.?me|example|test-/i.test(env[key])) {
            throw new Error(`${key} must be a unique production secret of at least 32 characters.`);
        }
    }
    if (env.SESSION_SECURE !== 'true') throw new Error('Production requires SESSION_SECURE=true.');
    if (!env.FRONTEND_URL?.startsWith('https://')) throw new Error('Production requires an HTTPS FRONTEND_URL.');
    if (!env.DB_PASSWORD || /^(crm_password|password|changeme)$/i.test(env.DB_PASSWORD)) {
        throw new Error('Production requires a non-default DB_PASSWORD.');
    }
    if (env.ADMIN_DEFAULT_PASSWORD === 'Admin123!')
        throw new Error('Replace ADMIN_DEFAULT_PASSWORD before production.');
}

module.exports = { validateProductionEnv };
