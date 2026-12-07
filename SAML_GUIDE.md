# Üretim Ortamı ve SAML Yapılandırma Kılavuzu

Bu belge, uygulamanın üretim ortamında (Production) docker-compose ile nasıl kurulacağını ve SAML 2.0 (Shibboleth) entegrasyonunun detaylarını içerir.

## 1. Merkezi Yapılandırma (.env Dosyası)

Uygulama tüm ayarlarını proje kök dizininde bulunan `.env` dosyasından okur. Üretim ortamında bu dosyayı güvenli bir şekilde oluşturmanız gerekmektedir.

### Örnek .env İçeriği

```bash
# --- DATABASE ---
POSTGRES_USER=crm_user
POSTGRES_PASSWORD=guclu_bir_sifre
POSTGRES_DB=crm_db
DB_HOST=db

# --- BACKEND ---
PORT=5000
SESSION_SECRET=rastgele_uzun_bir_dizi
SESSION_SECURE=true
FRONTEND_URL=https://crm.example.com

# --- CORS ---
# Frontend URL ve SAML IdP otomatik eklenir, ek adresler için virgülle ayırın
ALLOWED_ORIGINS=https://crm.example.com

# --- SAML (SHIBBOLETH) ---
SAML_ENTRY_POINT=https://sso.example.com/idp/profile/SAML2/Redirect/SSO
SAML_ISSUER=https://crm.example.com
SAML_CALLBACK_URL=https://crm.example.com/auth/login/callback
SAML_CERT="MIID....CERT_ICERIGI...."
SAML_LOGOUT_URL=https://sso.example.com/idp/profile/Logout # Opsiyonel: Global Logout için IdP çıkış adresi

# --- FILTRELEME (OPSIYONEL) ---
# Sadece belirli organizasyon birimlerine izin vermek için (Virgül ile ayırın)
# eduPersonPrimaryOrgUnitDN (urn:oid:1.3.6.1.4.1.5923.1.1.1.8) kullanılır
SAML_ALLOWED_ORG_UNITS='["ou=unit1,dc=example,dc=com","ou=unit2,dc=example,dc=com"]'

# --- FRONTEND ---
VITE_API_URL=https://crm.example.com
```

---

## 2. SAML Metadata Erişimi

Uygulamanın Service Provider (SP) metadata dosyasına şu adresten erişilebilir:
**`https://crm.example.com/auth/metadata.xml`**

IdP yöneticiniz bu dosyayı kullanarak uygulamayı sisteme tanımlayabilir. Eğer dosyaya tarayıcıdan erişemiyorsanız, Ters Vekil Sunucu (Caddy/Nginx) yapılandırmanızın `/auth/*` isteklerini backend servisine yönlendirdiğinden emin olun.

---

## 3. IdP (Identity Provider) Yapılandırması

Kurumsal IdP yöneticinize aşağıdaki bilgileri iletmeniz gerekmektedir:

- **Entity ID (Issuer):** `SAML_ISSUER` değişkeninde belirlediğiniz değer.
- **Assertion Consumer Service (ACS) URL:** `SAML_CALLBACK_URL` değeri.
- **Desteklenen Öznitelikler (Attributes):**
    - **Kimlik (ID):** `uid`, `eduPersonPrincipalName` veya `nameID`
    - **E-Posta:** `mail` veya `email`
    - **Görünen İsim:** `displayName` (OID: `2.16.840.1.113730.3.1.241` dahil) veya `cn`

---

## 4. Üretim Dağıtımı (Docker Compose + Caddy)

Üretim ortamında frontend statik dosyaları `Dockerfile.caddy` ile derlenip Caddy tarafından sunulur; geliştirme bind-mount'u (`docker-compose.override.yml`) `make prod` tarafından devre dışı bırakılır.

### Kurulum Komutları

```bash
# 1. Kodu sunucuya çekin
git pull origin main

# 2. .env dosyasını oluşturup düzenleyin (DOMAIN, SESSION_SECRET, CRM_API_ENCRYPTION_KEY, SAML_*)
cp .env.example .env
nano .env

# 3. Üretim yığınını (Caddy + Backend + PostgreSQL 16 + Redis 7) ayağa kaldırın
make prod
# veya manuel:
docker compose -f docker-compose.yml --profile prod up --build -d
docker compose exec -T backend npx sequelize-cli db:migrate
docker compose exec -T backend node scripts/seed.js
```

---

## 5. Önemli Notlar ve İpuçları

1.  **Güvenli Oturumlar**: Üretim ortamında `SESSION_SECURE=true` olmalıdır. Bu ayar, çerezlerin sadece HTTPS üzerinden gönderilmesini sağlar. Uygulama otomatik olarak `trust proxy` ayarını kullandığı için Caddy/Nginx arkasında sorunsuz çalışır.
2.  **Kullanıcı Onayı**: SSO/SAML ile ilk kez giriş yapan kullanıcılar sistemde otomatik olarak oluşturulur ve `isApproved: true` (Onaylı) olarak işaretlenir.
3.  **Hata Ayıklama**: SAML ile ilgili bir sorun yaşarsanız, backend konteyner loglarını inceleyebilirsiniz:
    `docker logs -f crm_backend`
4.  **Backend Erişimi**: Backend API'niz ve metadata dosyanız proxy üzerinde `/auth` ve `/api` prefiksleri ile dış dünyaya açık olmalıdır.

## Güvenlik ve yükseltme

- Organizasyon kuralları JSON dizisi veya noktalı virgülle ayrılmış tam DN değerleridir. Tam DN, tüm bileşenleriyle eşleşir. Tek bir `ou=unit1` kuralı yalnızca ilgili OU bileşenine izin verir; `dc=` bileşenleri tek başına izin kuralı olamaz.
- Giriş uygulamanın `/auth/login` adresinden başlatılmalıdır. İstenmeden gönderilen IdP giriş yanıtları kabul edilmez. `InResponseTo` kontrolü ve beş dakikalık istek süresi zorunludur.
- İstek kimlikleri ve kullanılmış assertion kimlikleri PostgreSQL'deki `SamlRequests` tablosunda saklanır. Yeni migrasyonu SSO trafiğini açmadan önce uygulayın. Aynı depo tüm backend instance'ları tarafından kullanılmalıdır.
- Uygulamada 2FA etkinse SAML doğrulaması tek başına oturum açmaz. Kullanıcı giriş ekranında TOTP kodunu tamamlar; bu ara oturum API veya görselleri yetkili kullanıcı olarak açamaz.
- Yeni oturum biçimi eski oturumları geçersiz kılar. Parola veya etkin 2FA kimlik bilgileri değiştiğinde diğer cihazlar yeniden giriş yapar.
