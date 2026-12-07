// This file runs in each test worker before any modules are loaded.
// Setting NODE_ENV here ensures rate limiters and other env-sensitive
// middleware are initialized in test mode.
process.env.NODE_ENV = 'test';
// Use a separate database for tests so production data is never touched.
const testDatabaseName = process.env.DB_NAME_TEST || 'crm_db_test';
if (!/^(?:test_[a-z0-9_]+|[a-z0-9_]+_test)$/.test(testDatabaseName)) {
    throw new Error('DB_NAME_TEST must start with test_ or end with _test.');
}
process.env.DB_NAME = testDatabaseName;
process.env.DB_HOST = process.env.DB_HOST_TEST || process.env.DB_HOST || 'localhost';
process.env.REDIS_URL = process.env.REDIS_URL_TEST || '';
process.env.CRM_API_ENCRYPTION_KEY = process.env.CRM_API_ENCRYPTION_KEY || 'test-encryption-key-32chars!!!ab';
