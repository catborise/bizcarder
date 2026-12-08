const crypto = require('crypto');
const session = require('express-session');
const SequelizeStore = require('connect-session-sequelize')(session.Store);
const sequelize = require('./database');
const { logger } = require('../utils/logger');

const SESSION_COOKIE_NAME = 'bizcarder.sid';
const SESSION_DURATION = 24 * 60 * 60 * 1000;
let fallbackSecret;

function createSessionStore({ cleanup = false } = {}) {
    return new SequelizeStore({
        db: sequelize,
        checkExpirationInterval: cleanup ? 15 * 60 * 1000 : 0,
        expiration: SESSION_DURATION,
    });
}

function createSessionMiddleware(config, store) {
    let secret = config.sessionSecret;
    if (!secret || secret.length < 32) {
        logger.warn(
            'SESSION_SECRET is missing or too short (min 32 chars). Using ephemeral fallback for development only.',
        );
        fallbackSecret ||= crypto.randomBytes(32).toString('hex');
        secret ||= fallbackSecret;
    }

    return session({
        secret,
        store,
        resave: false,
        saveUninitialized: false,
        name: SESSION_COOKIE_NAME,
        cookie: {
            secure: config.sessionSecure,
            httpOnly: true,
            maxAge: SESSION_DURATION,
            path: '/',
            sameSite: config.sessionSecure ? 'none' : 'lax',
        },
    });
}

module.exports = { createSessionStore, createSessionMiddleware, SESSION_COOKIE_NAME };
