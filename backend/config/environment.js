const path = require('path');
const dotenv = require('dotenv');
const { validateProductionEnv } = require('./security');

function loadEnvironment({ includeWorkingDirectory = false } = {}) {
    dotenv.config({ path: path.resolve(__dirname, '../../.env') });
    if (includeWorkingDirectory) dotenv.config();
}

const isProduction = () => process.env.NODE_ENV === 'production';
const isTest = () => process.env.NODE_ENV === 'test';
const frontendUrl = () => process.env.FRONTEND_URL || 'http://localhost:5173';
const sessionSecure = () => process.env.SESSION_SECURE === 'true';
const splitList = (value) => (value ? value.split(',').map((item) => item.trim()) : []);

function readHttpConfig() {
    validateProductionEnv();
    const frontend = process.env.FRONTEND_URL;
    const idp = URL.parse(process.env.SAML_ENTRY_POINT || '');
    const trustProxy = process.env.TRUST_PROXY;
    return {
        port: process.env.PORT || 5000,
        trustProxy: trustProxy ? splitList(trustProxy) : false,
        sessionSecret: process.env.SESSION_SECRET,
        sessionSecure: sessionSecure(),
        allowedOrigins: [
            'http://localhost',
            'http://127.0.0.1',
            ...(frontend ? [frontend] : []),
            ...(idp ? [`${idp.protocol}//${idp.host}`] : []),
            ...splitList(process.env.ALLOWED_ORIGINS),
        ],
        connectSources: ["'self'", ...(idp ? [idp.origin] : []), ...(frontend ? [frontend] : [])],
    };
}

function readDatabaseConfig(mode = 'runtime') {
    const env = process.env;
    const cli = mode !== 'runtime';
    const useDefaults = mode !== 'production';
    const options = {
        username: env.DB_USER,
        password: env.DB_PASSWORD,
        database: env.DB_NAME,
        host: env.DB_HOST,
        port: cli ? env.DB_PORT || 5432 : parseInt(env.DB_PORT, 10) || 5432,
        dialect: 'postgres',
        logging: false,
    };
    if (useDefaults) {
        options.username ||= (cli && env.POSTGRES_USER) || 'crm_user';
        options.password ||= (cli && env.POSTGRES_PASSWORD) || 'crm_password';
        options.database ||= (cli && env.POSTGRES_DB) || (mode === 'test' ? 'crm_db_test' : 'crm_db');
        options.host ||= 'localhost';
    }
    if (!cli) {
        options.pool = {
            min: parseInt(env.DB_POOL_MIN) || 2,
            max: parseInt(env.DB_POOL_MAX) || 10,
            idle: 10000,
            acquire: 30000,
        };
    }
    return options;
}

function readSamlConfig() {
    return {
        entryPoint: process.env.SAML_ENTRY_POINT,
        cert: process.env.SAML_CERT,
        issuer: process.env.SAML_ISSUER || 'crm-bizcard-app',
        callbackUrl: process.env.SAML_CALLBACK_URL || 'http://localhost:5000/auth/login/callback',
        privateKey: process.env.SAML_PRIVATE_KEY || null,
        decryptionCert: process.env.SAML_DECRYPTION_CERT || null,
        signingCert: process.env.SAML_SIGNING_CERT || null,
        logoutUrl: process.env.SAML_LOGOUT_URL,
        allowedOrgUnits: process.env.SAML_ALLOWED_ORG_UNITS,
    };
}

function readMailConfig() {
    return {
        host: process.env.SMTP_HOST,
        port: process.env.SMTP_PORT || 587,
        user: process.env.SMTP_USER,
        password: process.env.SMTP_PASS,
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
    };
}

module.exports = {
    loadEnvironment,
    readHttpConfig,
    readDatabaseConfig,
    readSamlConfig,
    readMailConfig,
    isProduction,
    isTest,
    frontendUrl,
    sessionSecure,
    redisUrl: () => process.env.REDIS_URL,
    encryptionKey: () => process.env.CRM_API_ENCRYPTION_KEY,
    agendaTimeZone: () => process.env.AGENDA_TIMEZONE || process.env.TZ || 'Europe/Istanbul',
};
