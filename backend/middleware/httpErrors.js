const { isProduction } = require('../config/environment');
const { logger } = require('../utils/logger');

class HttpError extends Error {
    constructor(status, errorCode) {
        super(errorCode);
        this.status = status;
        this.errorCode = errorCode;
    }
}

function sendError(res, status, errorCode, fields = {}) {
    return res.status(status).json({ errorCode, ...fields });
}

function redactShareTokens(value) {
    return String(value || '')
        .replace(/(\/api\/public\/agenda\/(?:calendar\/)?)[0-9a-fA-F]{16,}(\.ics)?/g, '$1[REDACTED]$2')
        .replace(/(\/agenda\/share\/)[0-9a-fA-F]{16,}/g, '$1[REDACTED]');
}

function handleHttpError(err, req, res, next) {
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) return sendError(res, err.status, err.errorCode);

    const status = err.status || 500;
    logger.error(`${status} - ${err.message} - ${redactShareTokens(req.originalUrl)} - ${req.method} - ${req.ip}`);
    const response = {
        error: 'Sunucu Hatası',
        message: isProduction() ? 'Bir şeyler ters gitti.' : err.message,
    };
    if (!isProduction()) response.stack = err.stack;
    return res.status(status).json(response);
}

module.exports = { HttpError, sendError, handleHttpError, redactShareTokens };
