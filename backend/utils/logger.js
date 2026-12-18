const { isProduction } = require('../config/environment');
const winston = require('winston');
const { AuditLog } = require('../models');
const path = require('path');

// Winston Configuration (Application Logs)
const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.errors({ stack: true }),
        winston.format.splat(),
        winston.format.json(),
    ),
    defaultMeta: { service: 'crm-backend' },
    transports: [
        // Hataları 'error.log' dosyasına yaz (5MB x 5 dosya rotasyon)
        new winston.transports.File({
            filename: path.join(__dirname, '../logs/error.log'),
            level: 'error',
            maxsize: 5 * 1024 * 1024,
            maxFiles: 5,
            tailable: true,
        }),
        // Tüm logları 'combined.log' dosyasına yaz (5MB x 5 dosya rotasyon)
        new winston.transports.File({
            filename: path.join(__dirname, '../logs/combined.log'),
            maxsize: 5 * 1024 * 1024,
            maxFiles: 5,
            tailable: true,
        }),
    ],
});

// Geliştirme ortamında konsola da yaz
if (!isProduction()) {
    logger.add(
        new winston.transports.Console({
            format: winston.format.combine(winston.format.colorize(), winston.format.simple()),
        }),
    );
}

function logDatabaseError(message, error) {
    const code = error?.original?.code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
        logger.error(message, { databaseCode: code });
    } else {
        logger.error(message);
    }
}

/**
 * İş Kritik Denetim Kaydı (Audit Log) - Veritabanına yazar.
 * KVKK/GDPR uyumu ve önemli kullanıcı hareketleri için.
 */
const logAction = async ({
    action,
    userId,
    ownerId,
    actorId,
    sourceType,
    sourceId,
    details,
    req,
    transaction,
    ipAddress,
}) => {
    try {
        const resolvedIpAddress =
            ipAddress ?? (req ? req.headers['x-forwarded-for'] || req.connection.remoteAddress : null);
        const resolvedUserId = userId ?? req?.user?.id ?? null;
        const userAgent = req ? req.headers['user-agent'] : null;

        await AuditLog.create(
            {
                action,
                userId: resolvedUserId,
                ownerId,
                actorId: actorId ?? resolvedUserId,
                sourceType,
                sourceId: sourceId == null ? null : String(sourceId),
                details: typeof details === 'object' ? JSON.stringify(details) : details,
                ipAddress: resolvedIpAddress,
                userAgent,
            },
            transaction ? { transaction } : undefined,
        );

        // Aynı zamanda winston log'una da ekle
        logger.info(`Audit: ${action}`, { userId: resolvedUserId, ipAddress: resolvedIpAddress, details });
    } catch (error) {
        logDatabaseError('Audit log write failed', error);
        if (transaction) {
            throw error;
        }
    }
};

module.exports = {
    logger,
    logAction,
    logDatabaseError,
};
