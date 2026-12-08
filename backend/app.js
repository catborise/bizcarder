const path = require('path');
const { loadEnvironment, readHttpConfig } = require('./config/environment');
loadEnvironment();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const flash = require('connect-flash');
const { logger } = require('./utils/logger');
const passport = require('./config/passport');
const { sequelize } = require('./models');
const authRoutes = require('./routes/auth');
const { requireAuth, requireAdmin } = require('./middleware/auth');
const { setRequestActor } = require('./middleware/requestActor');
const { apiLimiter, configureRateLimiters } = require('./middleware/rateLimiter');
const csrfProtection = require('./middleware/csrf');
const { createSessionMiddleware, createSessionStore } = require('./config/session');
const { handleHttpError, redactShareTokens } = require('./middleware/httpErrors');

function createApp(sessionStore = createSessionStore(), http = readHttpConfig()) {
    configureRateLimiters();
    const app = express();
    app.set('trust proxy', http.trustProxy);

    // HTTP Request Logging (Morgan) - Tüm istekleri yakalaması için en üstte (paylaşım token'larını maskele)
    app.use(
        morgan('combined', {
            stream: {
                write: (message) => logger.info(redactShareTokens(message).trim()),
            },
        }),
    );

    // Security Middleware (Helmet)
    app.use(
        helmet({
            contentSecurityPolicy: {
                directives: {
                    defaultSrc: ["'self'"],
                    scriptSrc: ["'self'"],
                    styleSrc: ["'self'", "'unsafe-inline'"],
                    imgSrc: ["'self'", 'data:', 'blob:', '*'],
                    connectSrc: http.connectSources,
                },
            },
            crossOriginResourcePolicy: { policy: 'cross-origin' },
            crossOriginEmbedderPolicy: false,
        }),
    );

    app.use(
        cors({
            origin: function (origin, callback) {
                // Allow requests with no origin (same-origin requests, server-to-server)
                if (!origin) return callback(null, true);

                // Sadece tam eşleşmeye izin ver
                const isAllowed = http.allowedOrigins.includes(origin);

                if (isAllowed) {
                    return callback(null, true);
                }

                console.warn(`[CORS REJECTED] Origin: ${origin} is not in allowedOrigins:`, http.allowedOrigins);
                const msg = `The CORS policy for this site does not allow access from the specified Origin: ${origin}`;
                return callback(new Error(msg), false);
            },
            credentials: true, // Cookie transferine izin ver
            exposedHeaders: ['Content-Disposition'], // Dosya isimlerini okuyabilmek için
        }),
    );
    app.use(express.json());
    app.use(express.urlencoded({ extended: false }));
    app.use(cookieParser());

    app.use('/api/', apiLimiter);
    app.use(createSessionMiddleware(http, sessionStore));

    // Flash Messages
    app.use(flash());

    // Passport Başlatma
    app.use(passport.initialize());
    app.use(passport.session());
    app.use(setRequestActor);

    // CSRF Protection (double-submit cookie pattern)
    app.use(csrfProtection);

    // Hardened static headers for uploaded assets (prevents active HTML/SVG execution)
    const staticUploadOptions = {
        setHeaders: (res) => {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        },
    };

    // Statik Dosyalar — branding public, kart görselleri auth'lu
    app.use('/uploads/branding', express.static(path.join(__dirname, 'uploads/branding'), staticUploadOptions));
    app.use('/uploads', require('./routes/uploads'));
    app.use(['/auth', '/api'], (_req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        next();
    });

    // Rotalar
    app.use('/auth', authRoutes);

    // Public routes (no auth required)
    app.use(require('./routes/public'));

    // Public Dashboard Tiles
    app.use('/api/db-tiles', require('./routes/dashboardTiles'));

    // Korumalı rotalar - Oturum açmış kullanıcılar gereklidir
    app.use('/api/cards', requireAuth, require('./routes/cards'));
    app.use('/api/agenda', requireAuth, require('./routes/agenda'));
    app.use('/api/interactions', requireAuth, require('./routes/interactions'));
    app.use('/api/logs', requireAuth, require('./routes/logs'));
    app.use('/api/tags', requireAuth, require('./routes/tags'));
    app.use('/api/users', requireAuth, requireAdmin, require('./routes/users'));
    app.use('/api/settings', require('./routes/settings'));
    app.use('/api/2fa', require('./routes/twoFactor'));

    app.get('/', (req, res) => {
        res.json({ message: 'CRM Backend API Çalışıyor!' });
    });

    app.get('/health', async (req, res) => {
        try {
            await sequelize.authenticate();
            res.status(200).json({ status: 'ok', db: 'connected' });
        } catch (error) {
            logger.error('Health check failed:', error.message);
            res.status(503).json({ status: 'error', db: 'disconnected' });
        }
    });

    app.use(handleHttpError);

    return app;
}

module.exports = { createApp };
