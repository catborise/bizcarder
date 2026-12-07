const passport = require('passport');
const { Strategy: SamlStrategy } = require('@node-saml/passport-saml');
const LocalStrategy = require('passport-local').Strategy;
const bcrypt = require('bcryptjs');
const { User } = require('../models');
const { Op } = require('sequelize');
const { securityStamp } = require('../utils/authSession');
const { isOrgAllowed } = require('../utils/samlOrg');
const { cacheProvider, claimAssertion, REQUEST_TTL } = require('../utils/samlCache');

// Serileştirme: Kullanıcı oturuma nasıl kaydedilecek
passport.serializeUser((user, done) => {
    done(null, { id: user.id, stamp: securityStamp(user) });
});

// Deserileştirme: Oturumdaki ID'den kullanıcı nasıl bulunacak
passport.deserializeUser(async (sessionUser, done) => {
    try {
        if (!sessionUser || typeof sessionUser !== 'object') return done(null, false);
        const user = await User.findByPk(sessionUser.id);
        if (!user || user.isApproved === false || sessionUser.stamp !== securityStamp(user)) {
            return done(null, false);
        }
        done(null, user);
    } catch (err) {
        done(err);
    }
});

// SAML Stratejisi
// NOT: Bu konfigürasyon Identity Provider (IdP) bilgilerinize göre doldurulmalıdır.
// Geliştirme ortamında mock (sahte) bir IdP kullanılabilir veya çevre değişkenleri ile ayarlanabilir.
const samlEntryPoint = process.env.SAML_ENTRY_POINT;
const samlCert = process.env.SAML_CERT;

const isDummyCert = samlCert && samlCert.includes('BURAYA_IDP_SERTIFIKASINI_YAPISTIRIN');

if (samlEntryPoint && samlCert && !isDummyCert) {
    console.log('SAML Yapılandırması Tespit Edildi:');
    console.log('- Entry Point:', samlEntryPoint);
    console.log('- Cert (İlk 10 kar.):', samlCert.substring(0, 10) + '...');

    const samlStrategy = new SamlStrategy(
        {
            // Temel Yapılandırma
            entryPoint: samlEntryPoint,
            issuer: process.env.SAML_ISSUER || 'crm-bizcard-app',
            callbackUrl: process.env.SAML_CALLBACK_URL || 'http://localhost:5000/auth/login/callback',
            idpCert: samlCert, // @node-saml/passport-saml için idpCert kullanılmalı

            // Gelişmiş Ayarlar
            identifierFormat: null, // Genellikle IdP tarafından belirlenir
            decryptionPvk: process.env.SAML_PRIVATE_KEY || null, // Opsiyonel: Şifreli assertion kullanılıyorsa
            signatureAlgorithm: 'sha256',
            digestAlgorithm: 'sha256',

            // Timeout ve Saat Farkı (Opsiyonel)
            acceptedClockSkewMs: 10000,
            validateInResponseTo: 'always',
            requestIdExpirationPeriodMs: REQUEST_TTL,
            maxAssertionAgeMs: REQUEST_TTL,
            cacheProvider,
        },
        async (profile, done) => {
            try {
                // DEBUG: Sadece başarılı girişi logla (PII sızdırmadan)
                console.log(`[SAML AUTH] Profil girişi: ${profile.nameID || 'Bilinmiyor'}`);

                // Öznitelikleri hem kökte hem de .attributes altında ara (Büyük/Küçük harf duyarsız)
                const attr = profile.attributes || {};
                const getAttr = (key) => {
                    const lowKey = key.toLowerCase();
                    // Doğrudan eşleşme kontrolü
                    if (profile[key]) return profile[key];
                    if (attr[key]) return attr[key];

                    // Küçük harf ile arama
                    for (let k in profile) {
                        if (k.toLowerCase() === lowKey) return profile[k];
                    }
                    for (let k in attr) {
                        if (k.toLowerCase() === lowKey) return attr[k];
                    }
                    return null;
                };

                // 1. Benzersiz ID Yakalama
                const shibbolethId =
                    profile.nameID ||
                    getAttr('uid') ||
                    getAttr('eduPersonPrincipalName') ||
                    getAttr('urn:oid:0.9.2342.19200300.100.1.1') ||
                    getAttr('urn:oid:1.3.6.1.4.1.5923.1.1.1.6');

                // 2. E-Posta Yakalama
                const email = getAttr('mail') || getAttr('email') || getAttr('urn:oid:0.9.2342.19200300.100.1.3');

                // 3. İsim Soyisim Yakalama
                let displayName =
                    getAttr('displayName') ||
                    getAttr('cn') ||
                    getAttr('commonName') ||
                    getAttr('urn:oid:2.16.840.1.113730.3.1.241') || // Kullanıcının IdP'sinden gelen özel OID
                    getAttr('urn:oid:2.5.4.3');

                const firstName =
                    getAttr('givenName') || getAttr('first_name') || getAttr('ad') || getAttr('urn:oid:2.5.4.42');
                const lastName =
                    getAttr('sn') ||
                    getAttr('surname') ||
                    getAttr('last_name') ||
                    getAttr('soyad') ||
                    getAttr('urn:oid:2.5.4.4');

                if (!displayName && firstName && lastName) {
                    displayName = `${firstName} ${lastName}`;
                } else if (!displayName && firstName) {
                    displayName = firstName;
                } else if (!displayName) {
                    displayName = 'SSO Kullanıcısı';
                }

                // 4. Organizasyon Filtreleme (Filtrasyon Mantığı)
                const orgUnitDN = getAttr('eduPersonPrimaryOrgUnitDN') || getAttr('urn:oid:1.3.6.1.4.1.5923.1.1.1.8');
                const allowedOrgUnits = process.env.SAML_ALLOWED_ORG_UNITS;

                if (!isOrgAllowed(orgUnitDN, allowedOrgUnits)) {
                    return done(null, false, { message: 'SAML_ORG_ACCESS_DENIED' });
                }

                if (!shibbolethId) {
                    console.error('SAML ID bulunamadı. Profil:', profile);
                    return done(new Error('SAML profilinde benzersiz kimlik (ID) bulunamadı.'));
                }

                if (!(await claimAssertion(profile))) {
                    return done(null, false, { message: 'SAML_LOGIN_FAILED' });
                }

                // 4. Kullanıcı Adı Belirleme
                let cleanUsername = shibbolethId.includes('@') ? shibbolethId.split('@')[0] : shibbolethId;
                const isHashId = shibbolethId.length > 20 && !shibbolethId.includes('@') && !shibbolethId.includes('.');

                if (isHashId && email) {
                    cleanUsername = email.split('@')[0];
                }

                // Kullanıcıyı bul veya oluştur
                let [user] = await User.findOrCreate({
                    where: { shibbolethId: shibbolethId },
                    defaults: {
                        username: cleanUsername,
                        email: email || `${cleanUsername}@sso.local`,
                        displayName: displayName,
                        role: 'user',
                        isApproved: true,
                    },
                });

                // Mevcut kullanıcıda eksik veya değişmiş bilgileri güncelle
                const updates = {};

                // Username güncelleme (hash ise veya boşsa)
                const currentUsernameIsHash =
                    user.username && user.username.length > 20 && !user.username.includes('@');
                if ((!user.username || currentUsernameIsHash) && cleanUsername && cleanUsername !== user.username) {
                    updates.username = cleanUsername;
                }

                // İsim güncelleme (Eğer yeni bulunan isim 'SSO Kullanıcısı' değilse ve eskisinden farklıysa)
                if (displayName && displayName !== 'SSO Kullanıcısı' && displayName !== user.displayName) {
                    updates.displayName = displayName;
                }

                if (!user.email && email) {
                    updates.email = email;
                }

                if (Object.keys(updates).length > 0) {
                    console.log(`[SAML UPDATE] User ${user.shibbolethId} updating fields:`, Object.keys(updates));
                    await user.update(updates);
                }

                if (!user.isApproved) return done(null, false, { message: 'ACCOUNT_NOT_APPROVED' });
                return done(null, user);
            } catch (err) {
                console.error('SAML Auth Error:', err);
                return done(err);
            }
        },
    );

    passport.use(samlStrategy);
    passport.samlStrategy = samlStrategy; // Metadata üretimi için strategy nesnesini sakla
    console.log('SAML (Shibboleth) stratejisi başarıyla yapılandırıldı.');
} else {
    console.warn('SAML Yapılandırması Eksik: SAML_ENTRY_POINT veya SAML_CERT bulunamadı.');
    console.log('Mevcut Değerler:', {
        SAML_ENTRY_POINT: samlEntryPoint ? 'Tanımlı' : 'Eksik',
        SAML_CERT: samlCert ? 'Tanımlı' : 'Eksik',
    });
}

// Local Stratejisi (Kullanıcı Adı ve Şifre)
passport.use(
    new LocalStrategy(
        {
            usernameField: 'username',
            passwordField: 'password',
        },
        async (username, password, done) => {
            try {
                const user = await User.findOne({
                    where: {
                        [Op.or]: [{ username: username }, { email: username }],
                    },
                });

                if (!user || !user.password) {
                    // Timing attack mitigation: valid 60-char cost-12 bcrypt hash
                    await bcrypt.compare(password, '$2b$12$gNHD8Pbx8T3KCUCVhLQCRevmaur15CNiVr5lj6uOyIggiGlRNjBTG');
                    return done(null, false, {
                        message: 'INVALID_CREDENTIALS',
                    });
                }

                // Şifreyi doğrula
                const isValid = await user.validatePassword(password);
                if (!isValid) {
                    return done(null, false, { message: 'INVALID_CREDENTIALS' });
                }

                return done(null, user);
            } catch (err) {
                return done(err);
            }
        },
    ),
);

module.exports = passport;
