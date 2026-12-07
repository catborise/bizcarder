const express = require('express');
const passport = require('passport');
const speakeasy = require('speakeasy');
const { User, SystemSetting } = require('../models');
const { authLimiter } = require('../middleware/rateLimiter');
const { body } = require('express-validator');
const { validate } = require('../middleware/validator');
const { sendWelcomeEmail } = require('../utils/mailer');
const { encrypt, decrypt } = require('../utils/encryption');
const { logAction } = require('../utils/logger');
const { securityStamp, establishSession } = require('../utils/authSession');
const router = express.Router();

// ============== SHIBBOLETH (SAML) AUTHENTICATION ==============

// Giriş Başlatma
// Kullanıcıyı IdP giriş sayfasına yönlendirir.
router.get('/login', authLimiter, (req, res, next) => {
    // SAML stratejisi yapılandırılmamışsa (Geliştirme ortamı vs.)
    // passport.authenticate doğrudan hata fırlatır, bu yüzden önce kontrol ediyoruz.
    const isSamlConfigured = passport._strategies && passport._strategies.saml;

    if (!isSamlConfigured) {
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
        const errorCode = 'SAML_NOT_CONFIGURED';
        console.warn('[AUTH] SAML login attempted but strategy not configured. Redirecting to login with error.');
        return res.redirect(`${frontendUrl}/login?errorCode=${encodeURIComponent(errorCode)}`);
    }

    return passport.authenticate('saml', { failureRedirect: '/auth/login/fail' })(req, res, next);
});

// IdP'den Dönüş (ACS URL)
// Başarılı girişten sonra IdP buraya POST isteği atar.
router.post('/login/callback', authLimiter, (req, res, next) => {
    passport.authenticate('saml', async (err, user, info) => {
        if (err) return next(err);
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
        if (!user || !user.isApproved) {
            return res.redirect(
                `${frontendUrl}/login?errorCode=${encodeURIComponent(info?.message || 'SAML_LOGIN_FAILED')}`,
            );
        }
        try {
            if (user.twoFactorEnabled) {
                await new Promise((resolve, reject) =>
                    req.session.regenerate((error) => (error ? reject(error) : resolve())),
                );
                req.session.pendingSaml2FA = {
                    userId: user.id,
                    stamp: securityStamp(user),
                    expiresAt: Date.now() + 5 * 60 * 1000,
                };
                await new Promise((resolve, reject) =>
                    req.session.save((error) => (error ? reject(error) : resolve())),
                );
                return res.redirect(`${frontendUrl}/login?saml2fa=1`);
            }
            await establishSession(req, user);
            await logAction({ action: 'USER_LOGIN_SAML', details: `SAML login: ${user.username}`, req });
            return res.redirect(`${frontendUrl}/`);
        } catch (error) {
            return next(error);
        }
    })(req, res, next);
});

router.post('/saml/verify-2fa', authLimiter, async (req, res, next) => {
    try {
        const pending = req.session.pendingSaml2FA;
        if (!pending || pending.expiresAt <= Date.now()) {
            delete req.session.pendingSaml2FA;
            return res.status(401).json({ errorCode: 'SAML_LOGIN_FAILED' });
        }
        const user = await User.findByPk(pending.userId);
        if (!user?.isApproved || !user.twoFactorEnabled || pending.stamp !== securityStamp(user)) {
            delete req.session.pendingSaml2FA;
            return res.status(401).json({ errorCode: 'SAML_LOGIN_FAILED' });
        }
        const secret = decrypt(user.twoFactorSecret);
        const token = req.body?.token;
        if (
            !secret ||
            typeof token !== 'string' ||
            !/^\d{6}$/.test(token) ||
            !speakeasy.totp.verify({ secret, encoding: 'base32', token, window: 1 })
        ) {
            return res.status(401).json({ errorCode: 'INVALID_2FA_TOKEN' });
        }
        await establishSession(req, user);
        await logAction({ action: 'USER_LOGIN_SAML', details: `SAML + TOTP login: ${user.username}`, req });
        return res.json({
            success: true,
            user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role },
        });
    } catch (error) {
        next(error);
    }
});

// Giriş Başarısızlığı Durumu
router.get('/login/fail', (req, res) => {
    const messages = req.flash('error');
    const message = messages.length > 0 ? messages[0] : 'SAML_LOGIN_FAILED';
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    console.warn('[SAML AUTH FAIL] Redirecting to frontend with error:', message);

    // Organizasyon kısıtlaması nedeniyle reddedildiyse, özel sayfaya yönlendir
    if (message === 'SAML_ORG_ACCESS_DENIED') {
        return res.redirect(`${frontendUrl}/access-denied?errorCode=${encodeURIComponent(message)}`);
    }

    res.redirect(`${frontendUrl}/login?errorCode=${encodeURIComponent(message)}`);
});

// SAML Metadata Endpoint (IdP yetkilendirmesi için)
// Bu rota reverse proxy (Caddy/Nginx) tarafından /auth/* kapsamında olduğu için otomatik yönlendirilir.
router.get('/metadata.xml', (req, res) => {
    try {
        const strategy = passport.samlStrategy || (passport._strategies && passport._strategies.saml);
        if (!strategy) {
            return res.status(404).json({ errorCode: 'SAML_NOT_CONFIGURED' });
        }

        const metadata = strategy.generateServiceProviderMetadata(
            process.env.SAML_DECRYPTION_CERT || null,
            process.env.SAML_SIGNING_CERT || null,
        );

        res.type('application/xml');
        res.status(200).send(metadata);
    } catch (err) {
        console.error('SAML Metadata Error:', err);
        res.status(500).json({ errorCode: 'SAML_METADATA_FAILED' });
    }
});

// ============== LOCAL AUTHENTICATION ==============

// Yerel Kullanıcı Girişi
// Verify role, approval, and 2FA BEFORE establishing a session to prevent async req.logout() race bypasses.
router.post('/local/login', authLimiter, (req, res, next) => {
    passport.authenticate('local', (authErr, user) => {
        if (authErr) {
            return next(authErr);
        }
        if (!user) {
            return res.status(401).json({ errorCode: 'INVALID_CREDENTIALS' });
        }

        // Onay durumunu kontrol et
        if (user.isApproved === false) {
            return res.status(403).json({
                errorCode: 'ACCOUNT_NOT_APPROVED',
            });
        }

        // 2FA kontrolü — session kurulmadan önce doğrula
        if (user.twoFactorEnabled) {
            const { token: totpToken } = req.body || {};
            if (!totpToken) {
                return res.status(206).json({
                    requires2FA: true,
                    errorCode: 'REQUIRES_2FA',
                });
            }

            const secret = decrypt(user.twoFactorSecret);
            if (!secret) {
                return res.status(500).json({ errorCode: 'TWO_FACTOR_VERIFY_FAILED' });
            }

            const isValid = speakeasy.totp.verify({
                secret,
                encoding: 'base32',
                token: String(totpToken),
                window: 1,
            });
            if (!isValid) {
                return res.status(401).json({ errorCode: 'INVALID_2FA_TOKEN' });
            }
        }

        // Session fixation koruması: login sonrası session ID'yi yenile
        req.session.regenerate((err) => {
            if (err) {
                console.error('Session regenerate error:', err);
                return res.status(500).json({ errorCode: 'SESSION_CREATE_FAILED' });
            }
            req.logIn(user, (loginErr) => {
                if (loginErr) {
                    console.error('Re-login error:', loginErr);
                    return res.status(500).json({ errorCode: 'SESSION_CREATE_FAILED' });
                }
                req.session.save((saveErr) => {
                    if (saveErr) return next(saveErr);
                    logAction({
                        action: 'USER_LOGIN_LOCAL',
                        details: `Yerel giriş yapıldı: ${user.username}`,
                        req,
                    });
                    res.json({
                        success: true,
                        messageCode: 'LOGIN_SUCCESS',
                        user: {
                            id: user.id,
                            username: user.username,
                            email: user.email,
                            displayName: user.displayName,
                            role: user.role,
                        },
                    });
                });
            });
        });
    })(req, res, next);
});

// Yerel Kullanıcı Kaydı
router.post(
    '/local/register',
    authLimiter,
    [
        body('username').trim().isLength({ min: 3 }).withMessage('USERNAME_TOO_SHORT'),
        body('email').isEmail().withMessage('INVALID_EMAIL'),
        body('password')
            .isLength({ min: 8 })
            .withMessage('PASSWORD_TOO_SHORT')
            .matches(/[A-Z]/)
            .withMessage('PASSWORD_NEEDS_UPPERCASE')
            .matches(/[a-z]/)
            .withMessage('PASSWORD_NEEDS_LOWERCASE')
            .matches(/[0-9]/)
            .withMessage('PASSWORD_NEEDS_DIGIT'),
        body('displayName').optional().trim().isLength({ max: 50 }).withMessage('DISPLAY_NAME_TOO_LONG'),
    ],
    validate,
    async (req, res) => {
        try {
            // Kayıt yeteneği kontrolü
            const regSetting = await SystemSetting.findByPk('allowPublicRegistration');
            const isRegistrationAllowed = regSetting ? regSetting.value === 'true' : true; // Varsayılan true

            if (!isRegistrationAllowed) {
                return res.status(403).json({
                    errorCode: 'REGISTRATION_DISABLED',
                });
            }

            const { username, email, password, displayName } = req.body;

            // Gerekli alanları kontrol et
            if (!username || !email || !password) {
                return res.status(400).json({
                    errorCode: 'MISSING_REQUIRED_FIELDS',
                });
            }

            // Kullanıcı zaten var mı kontrol et
            const existingUser = await User.findOne({
                where: {
                    [require('sequelize').Op.or]: [{ username: username }, { email: email }],
                },
            });

            if (existingUser) {
                return res.status(400).json({
                    errorCode: 'USER_ALREADY_EXISTS',
                });
            }

            // Yeni kullanıcı oluştur (isApproved varsayılan olarak false)
            const user = await User.create({
                username,
                email,
                password,
                displayName: displayName || username,
                role: 'user',
                isApproved: false,
            });

            // Send welcome email (non-blocking)
            sendWelcomeEmail(user).catch(() => {});

            await logAction({
                action: 'USER_REGISTER',
                details: `Yeni kullanıcı kayıt talebi: ${user.username} (${user.email})`,
                req,
            });

            // Kullanıcıya onay beklediğini bildir (otomatik giriş yapma)
            res.status(201).json({
                success: true,
                messageCode: 'REGISTRATION_PENDING',
                pendingApproval: true,
            });
        } catch (error) {
            console.error('Kayıt hatası:', error);
            res.status(500).json({ errorCode: 'REGISTRATION_FAILED' });
        }
    },
);

// ============== COMMON ROUTES ==============

// Çıkış Yap
router.post('/logout', (req, res) => {
    const isSamlUser = !!req.user?.shibbolethId;
    if (req.user) {
        logAction({
            action: 'USER_LOGOUT',
            details: `Çıkış yapıldı: ${req.user.username || req.user.email || req.user.id}`,
            req,
        });
    }
    req.logout((err) => {
        if (err) {
            return res.status(500).json({ errorCode: 'LOGOUT_FAILED' });
        }

        const finishLogout = () => {
            res.clearCookie('bizcarder.sid', { path: '/' });
            if (isSamlUser && process.env.SAML_LOGOUT_URL) {
                return res.json({
                    success: true,
                    messageCode: 'LOGOUT_SUCCESS',
                    logoutUrl: process.env.SAML_LOGOUT_URL,
                });
            }
            return res.json({ success: true, messageCode: 'LOGOUT_SUCCESS' });
        };

        if (req.session) {
            req.session.destroy(() => finishLogout());
        } else {
            finishLogout();
        }
    });
});

// Şifre Değiştirme (Kullanıcı Kendi Şifresini Değiştirir)
router.put('/change-password', authLimiter, async (req, res) => {
    if (!req.isAuthenticated()) {
        return res.status(401).json({ errorCode: 'AUTH_REQUIRED' });
    }

    try {
        const { currentPassword, newPassword } = req.body || {};
        const user = await User.findByPk(req.user.id);

        if (!user) {
            return res.status(404).json({ errorCode: 'USER_NOT_FOUND' });
        }

        // Mevcut şifreyi doğrula
        // Not: Shibboleth kullanıcılarının şifresi olmayabilir, onlara bu işlemi yaptırmamalıyız.
        if (!user.password) {
            return res.status(400).json({ errorCode: 'EXTERNAL_AUTH_NO_PASSWORD' });
        }

        if (typeof currentPassword !== 'string' || !currentPassword) {
            return res.status(400).json({ errorCode: 'CURRENT_PASSWORD_WRONG' });
        }

        const isValid = await user.validatePassword(currentPassword);
        if (!isValid) {
            return res.status(400).json({ errorCode: 'CURRENT_PASSWORD_WRONG' });
        }

        // Şifre politikası kontrolü
        if (typeof newPassword !== 'string' || newPassword.length < 8) {
            return res.status(400).json({ errorCode: 'PASSWORD_TOO_SHORT' });
        }
        if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
            return res.status(400).json({ errorCode: 'PASSWORD_COMPLEXITY_FAILED' });
        }

        // Yeni şifreyi kaydet (Model hook'u hashleyecek)
        user.password = newPassword;
        await user.save();
        await establishSession(req, user);

        await logAction({
            action: 'PASSWORD_CHANGE',
            details: `Kullanıcı şifresini değiştirdi: ${user.username}`,
            req,
        });

        res.json({ success: true, messageCode: 'PASSWORD_CHANGED' });
    } catch (error) {
        console.error('Password change error:', error);
        res.status(500).json({ errorCode: 'PASSWORD_CHANGE_FAILED' });
    }
});

// Kullanıcı Bilgisi (Frontend'in oturum kontrolü için)
router.get('/me', (req, res) => {
    if (req.isAuthenticated()) {
        res.json({
            isAuthenticated: true,
            user: {
                id: req.user.id,
                username: req.user.username,
                email: req.user.email,
                displayName: req.user.displayName,
                role: req.user.role,
                shibbolethId: req.user.shibbolethId,
                aiOcrEnabled: req.user.aiOcrEnabled,
                aiOcrProvider: req.user.aiOcrProvider,
                hasAiApiKey: !!req.user.aiOcrApiKey,
                isApproved: req.user.isApproved,
                trashRetentionDays: req.user.trashRetentionDays,
                twoFactorEnabled: req.user.twoFactorEnabled || false,
            },
        });
    } else {
        res.status(401).json({ isAuthenticated: false });
    }
});

// Kullanıcı Bilgilerini Güncelle (AI Ayarları Dahil)
router.put('/profile', async (req, res) => {
    if (!req.isAuthenticated()) {
        return res.status(401).json({ errorCode: 'AUTH_REQUIRED' });
    }

    try {
        const { displayName, email, trashRetentionDays, aiOcrEnabled, aiOcrProvider, aiOcrApiKey } = req.body;
        const user = await User.findByPk(req.user.id);

        if (!user) {
            return res.status(404).json({ errorCode: 'USER_NOT_FOUND' });
        }

        const updateData = {};
        if (displayName !== undefined) updateData.displayName = displayName;

        // E-posta güncelleme ve benzersizlik kontrolü
        if (email !== undefined && email !== user.email) {
            // Basit e-posta doğrulama
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email)) {
                return res.status(400).json({ errorCode: 'INVALID_EMAIL' });
            }

            const existingUser = await User.findOne({ where: { email } });
            if (existingUser) {
                return res.status(400).json({ errorCode: 'EMAIL_ALREADY_EXISTS' });
            }
            updateData.email = email;
        }

        if (trashRetentionDays !== undefined) {
            const days = parseInt(trashRetentionDays);
            if (isNaN(days) || days < 1 || days > 365) {
                return res.status(400).json({ errorCode: 'INVALID_RETENTION_DAYS' });
            }
            updateData.trashRetentionDays = days;
        }

        if (aiOcrEnabled !== undefined) updateData.aiOcrEnabled = aiOcrEnabled;
        if (aiOcrProvider !== undefined) updateData.aiOcrProvider = aiOcrProvider;

        // API Key geldiyse şifrele ve kaydet (boş geldiyse silme, sadece değişim varsa)
        if (aiOcrApiKey && aiOcrApiKey.trim() !== '') {
            updateData.aiOcrApiKey = encrypt(aiOcrApiKey);
        }

        await user.update(updateData);

        res.json({
            success: true,
            messageCode: 'PROFILE_UPDATED',
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                displayName: user.displayName,
                trashRetentionDays: user.trashRetentionDays,
                aiOcrEnabled: user.aiOcrEnabled,
                aiOcrProvider: user.aiOcrProvider,
                hasAiApiKey: !!user.aiOcrApiKey,
            },
        });
    } catch (error) {
        console.error('Profile update error:', error);
        res.status(500).json({ errorCode: 'PROFILE_UPDATE_FAILED' });
    }
});

// Kayıt konfigürasyonunu getir (Public)
router.get('/config', async (req, res) => {
    try {
        const regSetting = await SystemSetting.findByPk('allowPublicRegistration');
        const isRegistrationAllowed = regSetting ? regSetting.value === 'true' : true;

        // SAML stratejisinin yüklü olup olmadığını kontrol et
        const samlEnabled = !!(passport._strategies && passport._strategies.saml);

        res.json({
            allowPublicRegistration: isRegistrationAllowed,
            samlEnabled: samlEnabled,
        });
    } catch (error) {
        res.json({
            allowPublicRegistration: true,
            samlEnabled: false,
        }); // Hata durumunda varsayılan değerler
    }
});

module.exports = router;
