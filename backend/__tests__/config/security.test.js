const { validateProductionEnv } = require('../../config/security');

const valid = {
    NODE_ENV: 'production',
    SESSION_SECRET: 'a'.repeat(64),
    CRM_API_ENCRYPTION_KEY: 'b'.repeat(64),
    DB_PASSWORD: 'unique-database-password',
    SESSION_SECURE: 'true',
    FRONTEND_URL: 'https://crm.example.com',
};

test('production rejects insecure cookies, example secrets and default database credentials', () => {
    expect(() => validateProductionEnv(valid)).not.toThrow();
    for (const override of [
        { SESSION_SECURE: 'false' },
        { SESSION_SECRET: 'replace_with_strong_session_secret_min_32_chars' },
        { CRM_API_ENCRYPTION_KEY: '' },
        { DB_PASSWORD: 'crm_password' },
        { FRONTEND_URL: 'http://crm.example.com' },
    ])
        expect(() => validateProductionEnv({ ...valid, ...override })).toThrow();
});
