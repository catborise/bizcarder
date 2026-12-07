const rateLimit = require('express-rate-limit');

// Use Redis store for multi-instance deployments
// Each limiter needs its own RedisStore instance with a unique prefix
let redisClient = null;
let RedisStore = null;

if (process.env.REDIS_URL) {
    try {
        RedisStore = require('rate-limit-redis').RedisStore;
        const { createClient } = require('redis');
        redisClient = createClient({ url: process.env.REDIS_URL });
        // Prevent uncaught 'error' events from crashing Node.js when Redis restarts/disconnects
        redisClient.on('error', (err) => {
            console.error('[RATE-LIMIT] Redis client error:', err.message);
        });
        redisClient
            .connect()
            .catch((err) =>
                console.error(
                    '[RATE-LIMIT] Redis connection failed, falling back to pass-through on store errors:',
                    err.message,
                ),
            );
        console.log('[RATE-LIMIT] Using Redis store for distributed rate limiting.');
    } catch (err) {
        console.warn(
            '[RATE-LIMIT] Redis packages not installed. Using in-memory store (not suitable for multi-instance).',
        );
    }
}

function createStore(prefix) {
    if (!redisClient || !RedisStore) return undefined;
    return new RedisStore({ sendCommand: (...args) => redisClient.sendCommand(args), prefix: `rl:${prefix}:` });
}

// In test environment, use a passthrough middleware to avoid rate limiting interference
const isTest = process.env.NODE_ENV === 'test';
const passThrough = (_req, _res, next) => next();

/**
 * Shared violation handler — logs the event to AuditLog then returns 429.
 */
const violationHandler = (req, res, next, options) => {
    const { logAction } = require('../utils/logger');
    const safeUrl = String(req.originalUrl || '').replace(
        /(\/api\/public\/agenda\/(?:calendar\/)?)[0-9a-fA-F]{16,}(\.ics)?/g,
        '$1[REDACTED]$2',
    );
    logAction({
        action: 'RATE_LIMIT_EXCEEDED',
        details: `Rate limit exceeded: ${options.message?.error || 'Unknown limiter'}. IP: ${req.ip}, Path: ${safeUrl}`,
        req,
    }).catch(() => {});
    res.status(options.statusCode).json(options.message);
};

/**
 * General API limiter — 100 requests per minute
 */
const apiLimiter = isTest
    ? passThrough
    : rateLimit({
          windowMs: 1 * 60 * 1000,
          limit: 100,
          standardHeaders: 'draft-7',
          legacyHeaders: false,
          store: createStore('api'),
          passOnStoreError: true,
          message: { errorCode: 'RATE_LIMIT_EXCEEDED', error: 'Too many requests. Please try again in a minute.' },
          handler: violationHandler,
      });

/**
 * Auth limiter (brute-force protection) — 5 attempts per 15 minutes
 */
const authLimiter = isTest
    ? passThrough
    : rateLimit({
          windowMs: 15 * 60 * 1000,
          limit: 5,
          standardHeaders: 'draft-7',
          legacyHeaders: false,
          store: createStore('auth'),
          passOnStoreError: false,
          message: {
              errorCode: 'AUTH_RATE_LIMIT_EXCEEDED',
              error: 'Login attempts limited for security. Please try again in 15 minutes.',
          },
          handler: violationHandler,
      });

/**
 * AI OCR limiter (cost/abuse control) — 20 per hour
 */
const ocrLimiter = isTest
    ? passThrough
    : rateLimit({
          windowMs: 60 * 60 * 1000,
          limit: 20,
          standardHeaders: 'draft-7',
          legacyHeaders: false,
          store: createStore('ocr'),
          passOnStoreError: true,
          message: {
              errorCode: 'OCR_RATE_LIMIT_EXCEEDED',
              error: 'Hourly AI analysis limit reached. Please try again later.',
          },
          handler: violationHandler,
      });

const importLimiter = isTest
    ? passThrough
    : rateLimit({
          windowMs: 60 * 60 * 1000,
          limit: 10,
          keyGenerator: (req) => String(req.user.id),
          standardHeaders: 'draft-7',
          legacyHeaders: false,
          store: createStore('import'),
          passOnStoreError: false,
          message: { errorCode: 'IMPORT_RATE_LIMIT_EXCEEDED' },
          handler: violationHandler,
      });

module.exports = {
    apiLimiter,
    importLimiter,
    authLimiter,
    ocrLimiter,
    redisClient,
};
