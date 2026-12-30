# Bizcarder teknoloji ve bağımlılık değerlendirmesi

30 Aralık 2026 · Kaynak sürüm `42ad4e2` · Node.js 22.24.0 · npm 10.9.9

**Öneri:** Önce güvenlik kayıtlarını ele al, ardından Node.js 24 LTS ile karşılaştırmalı test yap. React 19 ve Sequelize 6'yı koru. TypeScript geçişini ve ESLint yapılandırmasını ayrı değişiklikler olarak değerlendir. Bu belge R01–R30 sonrasına yönelik öneridir. Önceki planın hangi yükseltme için başlatıldığı kayıtlarda belirtilmiyor.

## M01 uygulama kaydı · 30 Aralık 2026

Aşağıdaki envanter ve öncelik listesi değişiklik öncesindeki sürümleri gösterir. M01 sonrasında backend ve frontend için hem tam hem de üretim bağımlılığı taraması sıfır bulgu verdi.

- İki uygulamada Axios 1.23.0, backend'de semver 7.8.6 ve etkilenen minimatch 11 kopyalarında 11.0.31 kullanılıyor. Glob 14 için kapsamı daraltılan kural, glob 7'nin uyumlu minimatch 3 sürümünü koruyor.
- ExcelJS 4.4.0 için yalnızca kendi bağımlılık ağacında unzipper 0.12.5 sabitlendi. ExcelJS güncellendiğinde bu kuralın gerekliliğini yeniden değerlendir. Normal XLSX okuma JSZip kullandığı için dışa aktarma testi ayrıca ExcelJS akış okuyucusuyla unzipper uyumunu denetliyor.
- Yeni testler çalışma sayfası olmayan dosyayı, dışa aktarılan satırları ve Axios isteklerinde oturum, hesap ve CSRF bilgilerini kapsıyor.

## M01 öncesi kapsam ve sonuç

Üç kilit dosyasındaki 66 doğrudan paket kaydının (64 farklı paket) tamamı yerelde yüklü sürümle eşleşti. npm `latest` etiketine göre kökte 3/4, backend'de 6/35, frontend'de 17/27 kayıt için yeni sürüm var. 26 kaydın 18'i mevcut sürüm aralığında, 8'i aralık dışında. Bunlar paket kayıtlarıdır, bağımsız hata sayısı değildir.

| Denetim                                        | Kök   | Backend | Frontend |
| ---------------------------------------------- | ----- | ------- | -------- |
| Kilit dosyasındaki paket yolları (proje hariç) | 10    | 803     | 393      |
| Kullanımdan kaldırıldığı bildirilen yollar     | 0     | 10      | 6        |
| npm audit, yüksek / orta                       | 0 / 0 | 2 / 3   | 0 / 1    |
| npm audit --omit=dev, yüksek / orta            | —     | 2 / 3   | 0 / 1    |

Kritik veya düşük seviye kayıt yok. Kök yalnızca geliştirme araçlarını içeriyor. Tarama npm'in bilinen bildirimlerini kapsar. Bir bağımlılığın bulunması, ilgili kod yolunun uygulamadan erişilebilir olduğunu tek başına göstermez.

## Öncelikli düzeltmeler

1. **ExcelJS ve unzipper (yüksek).** İki npm kaydı aynı zincire ait. `exceljs@4.4.0` → `unzipper@0.10.14`. [Düzeltme 0.12.5](https://github.com/advisories/GHSA-2756-j7rr-9464), ExcelJS'in istediği `^0.10.11` aralığı dışında. npm'in önerdiği ExcelJS 1.7.0'a dönüşü otomatik uygulama. `backend/controllers/importController.js` içindeki `workbook.xlsx.readFile` kurulu sürümde JSZip kullanıyor. Dışa aktarma `writeBuffer` ve `write` kullanıyor. Diskte arşiv açan etkilenmiş çağrı bu akışlarda görülmedi. Ayrı dalda yalnızca ExcelJS altındaki unzipper için 0.12.5 sürümünü npm overrides ile sabitlemeyi dene. Normal ve hatalı XLSX, boyut sınırları, şablon ve içe/dışa aktarım testleri geçmeden birleştirme. Uyumsuzsa bakım gören bir alternatif değerlendir.
2. **Axios (orta, iki uygulama).** [Bildirim](https://github.com/advisories/GHSA-26pv-57r2-4g6r) 1.22.0 öncesini kapsıyor. İki kilit dosyasında da 1.21.1 → 1.23.0 mevcut aralıkta. `frontend/src/api/axios.js` ortam adresini veya sayfa kaynağını kullanıyor. Bildirimdeki özel yapılandırma varsayılan akışta görülmedi. Oturum çerezi, CSRF, hesap başlığı ve backend OCR isteğini sahte dış servisle doğrula.
3. **Backend alt bağımlılıkları (orta).** [semver](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) 7.7.3 için 7.8.6 veya üzerini, [minimatch](https://github.com/advisories/GHSA-p9q2-3w37-w9wr) 11.0.9 için 11.0.25 veya üzerini aynı ana sürümde hedefle. [İkinci minimatch bildirimi](https://github.com/advisories/GHSA-3924-r96c-gp9w) de bu sürümü etkiliyor. Üretim taramasında editorconfig, glob ve js-beautify altındaki yollar kaldı. Kilit farkını incele ve her iki taramayı tekrarla.

## Teknoloji kararları

### Node.js ve npm

[Node.js sürüm tablosunda](https://nodejs.org/en/about/previous-releases) 22, 24 ve 26 LTS hatları mevcut. [Dağıtım listesindeki](https://nodejs.org/dist/index.json) 22.24.0, 24.24.0 ve 26.15.1 sürümleri, üç kilit dosyasında bildirilen tüm `engines.node` aralıklarını karşılıyor. Sürüm kısıtı bildirmeyen paketler için bu kontrol güvence vermez. 24 ve 26 üzerinde uygulama henüz çalıştırılmadı.

- 22'yi karşılaştırma için tut. Önce 24'ü, ardından 26'yı ayrı CI işleriyle dene. Her iki adayın dağıtımında npm 11.21.3 var. npm 12'ye ayrıca geçmek bu deneme için gerekli değil. Aynı kilitlerle `npm ci` kullan.
- `.github/workflows/test.yml` içindeki iki `node-version` ile `backend/Dockerfile`, `frontend/Dockerfile` ve `Dockerfile.caddy` birlikte ele alınmalı. GitHub Action'ın kendi Node.js sürümü, testlerin sürümünü belirlemez.
- PostgreSQL ve Redis sürümlerini sabit tut. Alpine imajlarını derle, oturum ve SAML testlerini, Playwright akışlarını, zamanlanmış görevleri ve kontrollü kapanışı doğrula. Geri dönüş için önceki imajları sakla.

### React ve derleme araçları

[React](https://react.dev/versions) ve React DOM 19.3.1, npm'deki kararlı sürümle eşleşiyor. `frontend/src/main.jsx` zaten createRoot ve StrictMode kullanıyor. Ana sürüm değişikliği gerekmiyor. React Router, çeviri ve Vite güncellemelerini ayrı doğrula. Özellikle doğrudan ajanda URL'sini açma, dil değiştirme, çevrimdışı hesap geçişi ve dinamik yüklenen pencereleri dene. Vitest ile coverage-v8 sürümlerini eşleştir. Framer Motion 15'in React 19 eş bağımlılığı uyumlu olsa da modal ve çekmece geçişlerini ayrıca incele.

### Sequelize ve PostgreSQL

Sequelize 6.37.8 ve sequelize-cli 6.6.5 mevcut kararlı etiketlerle eşleşiyor. [v7 geçiş belgesi](https://sequelize.org/docs/v7/other-topics/upgrade/) ve npm'deki `@sequelize/core@7.0.0-alpha.48` ön sürüme işaret ediyor. [CLI durumunu](https://sequelize.org/docs/v7/cli/) izle. Üretimde v6'yı koru.

Backend'de testler dışında 50 dosyada doğrudan `require('sequelize')` kullanımı bulundu. `connect-session-sequelize` eş bağımlılık olarak `sequelize` adını bekliyor. v7 için ayrı denemede sürücü ve paket adlarını, `backend/config/database.js`, `config/session.js`, model ilişkilerini, CLI migrasyonlarını, transaction ve kilit davranışını doğrula. Ajanda devri ve geri alma, kart birleştirme, oturum kalıcılığı ve yedekten dönüş kritik kabul ölçütleridir.

### JavaScript, TypeScript ve ESLint

Backend CommonJS, frontend ES modülleri ve JSX kullanıyor. İki ESLint yapılandırması da `ecmaVersion: 'latest'` ayarında. JavaScript için tek bir paket sürümü yükseltmesi yok. Node.js değişikliğiyle birlikte modül sistemini değiştirmek zorunlu değil.

- TypeScript doğrudan bağımlılık değil. [Kademeli geçiş](https://www.typescriptlang.org/tsconfig/allowJs.html) istenirse önce `backend/agenda/dateTime.js` gibi küçük bir modülde JSDoc, `allowJs` ve `noEmit` ile tip kontrolünü dene. TypeScript 7.1.2 npm etiketi bir gözlemdir, geçiş kararı değildir.
- ESLint 8 → 10 için [yapılandırma geçişi](https://eslint.org/docs/latest/use/configure/migration-guide) gerekiyor. `eslint-plugin-react@7.37.5` eş bağımlılığı ESLint 10'u kapsamıyor. İki `.eslintrc.cjs` dosyasını, kökteki lint-staged komutlarını ve alt projelerin lint betiklerini birlikte taşı. Eklenti desteği doğrulanana kadar ESLint 10'u zorlamadan mevcut kurallarla sonuçları karşılaştır.

## Önerilen geçiş sırası

| Adım | Değişiklik                                                                    | Birleştirmeden önce                                                         |
| ---- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| M01  | ExcelJS zinciri, Axios ve diğer güvenlik düzeltmeleri için ayrı değişiklikler | İçe/dışa aktarım, OCR ve oturum testleri, tam ve üretim audit sonuçları     |
| M02  | Node.js 22 / 24 / 26 karşılaştırması                                          | Aynı kilitlerle temiz kurulum, her iki test paketi, Docker ve E2E           |
| M03  | Başarılı Node.js adayını CI ve imajlara taşıma                                | [Yayın provası](RELEASE.md), sağlık ve geri dönüş kontrolü                  |
| M04  | Uyumlu paket güncellemelerini işlev gruplarına ayırma                         | Lint, çeviri, test, derleme ve [performans karşılaştırması](PERFORMANCE.md) |
| M05  | Helmet 9, Nodemailer 11 ve Framer Motion 15'i ayrı değerlendirme              | Caddy başlıkları ve CSP, test SMTP teslimi, görsel etkileşimler             |
| M06  | ESLint ve eklenti geçişi                                                      | CI ve commit kancalarında aynı kurallar, eş bağımlılık hatası yok           |
| M07  | İsteğe bağlı tip kontrolü denemesi                                            | Küçük kapsam, değişmeyen çalışma zamanı ve test sonuçları                   |

Bir adım başarısız olursa ilgili değişikliği ve kilit dosyasını birlikte geri al. Şema veya veri değişikliğinde [geri dönüş kılavuzunu](RELEASE.md) izle. Sequelize v7 ve yeni React ana sürümü bu planın önkoşulu değil.

## Envanterin yeniden doğrulanması

Her üç dizinde ayrı ayrı `npm outdated --json` ve `npm audit --json`, backend ve frontend'de ayrıca `npm audit --omit=dev --json` çalıştırıldı. Doğrudan sürümler [npm kayıt defterindeki](https://registry.npmjs.org/) latest etiketiyle karşılaştırıldı. Sonuçlar zamanla değişebilir. Aşağıdaki tablolarda **aralık içi** mevcut manifestin izin verdiği en yüksek sürüm, **latest** npm'in yayımladığı etikettir. Aralık içinde kalmak çalışma zamanı uyumluluğunu garanti etmez.

### Kök

| Paket            | Tür        | Manifest | Kilit  | Aralık içi | latest |
| ---------------- | ---------- | -------- | ------ | ---------- | ------ |
| @playwright/test | Geliştirme | 1.64.1   | 1.64.1 | 1.64.1     | 1.66.1 |
| husky            | Geliştirme | ^9.1.7   | 9.1.7  | 9.1.7      | 9.1.7  |
| lint-staged      | Geliştirme | ^17.6.2  | 17.6.2 | 17.7.1     | 17.7.1 |
| prettier         | Geliştirme | ^3.10.1  | 3.10.1 | 3.10.3     | 3.10.3 |

### backend

| Paket                     | Tür        | Manifest | Kilit   | Aralık içi | latest  |
| ------------------------- | ---------- | -------- | ------- | ---------- | ------- |
| @node-saml/passport-saml  | Uygulama   | ^5.1.1   | 5.1.1   | 5.1.1      | 5.1.1   |
| axios                     | Uygulama   | ^1.21.1  | 1.21.1  | 1.23.0     | 1.23.0  |
| bcryptjs                  | Uygulama   | ^3.0.3   | 3.0.3   | 3.0.3      | 3.0.3   |
| connect-flash             | Uygulama   | ^0.1.1   | 0.1.1   | 0.1.1      | 0.1.1   |
| connect-session-sequelize | Uygulama   | ^8.0.6   | 8.0.6   | 8.0.6      | 8.0.6   |
| cookie-parser             | Uygulama   | ^1.4.7   | 1.4.7   | 1.4.7      | 1.4.7   |
| cors                      | Uygulama   | ^2.8.6   | 2.8.6   | 2.8.6      | 2.8.6   |
| dotenv                    | Uygulama   | ^18.0.10 | 18.0.10 | 18.0.10    | 18.0.10 |
| exceljs                   | Uygulama   | ^4.4.0   | 4.4.0   | 4.4.0      | 4.4.0   |
| express                   | Uygulama   | ^5.3.0   | 5.3.0   | 5.3.0      | 5.3.0   |
| express-rate-limit        | Uygulama   | ^8.7.5   | 8.7.5   | 8.7.6      | 8.7.6   |
| express-session           | Uygulama   | ^1.19.0  | 1.19.0  | 1.19.0     | 1.19.0  |
| express-validator         | Uygulama   | ^7.3.2   | 7.3.2   | 7.3.2      | 7.3.2   |
| helmet                    | Uygulama   | ^8.3.0   | 8.3.0   | 8.3.1      | 9.0.0   |
| morgan                    | Uygulama   | ^1.12.1  | 1.12.1  | 1.12.1     | 1.12.1  |
| multer                    | Uygulama   | ^2.5.0   | 2.5.0   | 2.5.0      | 2.5.0   |
| nodemailer                | Uygulama   | ^10.6.1  | 10.6.1  | 10.6.11    | 11.4.1  |
| passport                  | Uygulama   | ^0.7.0   | 0.7.0   | 0.7.0      | 0.7.0   |
| passport-local            | Uygulama   | ^1.0.0   | 1.0.0   | 1.0.0      | 1.0.0   |
| pdfkit-table              | Uygulama   | ^0.2.11  | 0.2.11  | 0.2.11     | 0.2.11  |
| pg                        | Uygulama   | ^8.23.1  | 8.23.1  | 8.23.1     | 8.23.1  |
| pg-hstore                 | Uygulama   | ^2.3.4   | 2.3.4   | 2.3.4      | 2.3.4   |
| qrcode                    | Uygulama   | ^1.5.4   | 1.5.4   | 1.5.4      | 1.5.4   |
| rate-limit-redis          | Uygulama   | ^6.0.2   | 6.0.2   | 6.0.2      | 6.0.2   |
| redis                     | Uygulama   | ^6.4.0   | 6.4.0   | 6.4.0      | 6.4.0   |
| sequelize                 | Uygulama   | ^6.37.8  | 6.37.8  | 6.37.8     | 6.37.8  |
| sequelize-cli             | Uygulama   | ^6.6.5   | 6.6.5   | 6.6.5      | 6.6.5   |
| speakeasy                 | Uygulama   | ^2.0.0   | 2.0.0   | 2.0.0      | 2.0.0   |
| vcf                       | Uygulama   | ^2.1.2   | 2.1.2   | 2.1.2      | 2.1.2   |
| winston                   | Uygulama   | ^3.19.0  | 3.19.0  | 3.19.0     | 3.19.0  |
| yauzl                     | Uygulama   | ^3.4.0   | 3.4.0   | 3.4.0      | 3.4.0   |
| eslint                    | Geliştirme | ^8.57.1  | 8.57.1  | 8.57.1     | 10.17.0 |
| jest                      | Geliştirme | ^30.5.2  | 30.5.2  | 30.5.2     | 30.5.2  |
| nodemon                   | Geliştirme | ^3.1.14  | 3.1.14  | 3.1.15     | 3.1.15  |
| supertest                 | Geliştirme | ^7.3.2   | 7.3.2   | 7.3.2      | 7.3.2   |

### frontend

| Paket                       | Tür        | Manifest | Kilit   | Aralık içi | latest  |
| --------------------------- | ---------- | -------- | ------- | ---------- | ------- |
| axios                       | Uygulama   | ^1.21.1  | 1.21.1  | 1.23.0     | 1.23.0  |
| dexie                       | Uygulama   | ^4.4.7   | 4.4.7   | 4.4.7      | 4.4.7   |
| framer-motion               | Uygulama   | ^14.14.0 | 14.14.0 | 14.14.0    | 15.0.4  |
| i18next                     | Uygulama   | ^27.2.6  | 27.2.6  | 27.2.17    | 27.2.17 |
| i18next-http-backend        | Uygulama   | ^4.1.1   | 4.1.1   | 4.1.3      | 4.1.3   |
| qrcode.react                | Uygulama   | ^4.2.0   | 4.2.0   | 4.2.0      | 4.2.0   |
| react                       | Uygulama   | ^19.3.1  | 19.3.1  | 19.3.1     | 19.3.1  |
| react-dom                   | Uygulama   | ^19.3.1  | 19.3.1  | 19.3.1     | 19.3.1  |
| react-i18next               | Uygulama   | ^18.0.3  | 18.0.3  | 18.0.5     | 18.0.5  |
| react-icons                 | Uygulama   | ^5.7.0   | 5.7.0   | 5.7.0      | 5.7.0   |
| react-router                | Uygulama   | ^8.5.2   | 8.5.2   | 8.5.5      | 8.5.5   |
| tesseract.js                | Uygulama   | ^7.0.0   | 7.0.0   | 7.0.0      | 7.0.0   |
| @testing-library/jest-dom   | Geliştirme | ^8.0.0   | 8.0.0   | 8.0.0      | 8.0.0   |
| @testing-library/react      | Geliştirme | ^16.3.3  | 16.3.3  | 16.3.3     | 16.3.3  |
| @testing-library/user-event | Geliştirme | ^14.6.13 | 14.6.13 | 14.6.15    | 14.6.15 |
| @types/react                | Geliştirme | ^19.3.0  | 19.3.0  | 19.3.4     | 19.3.4  |
| @types/react-dom            | Geliştirme | ^19.3.0  | 19.3.0  | 19.3.0     | 19.3.0  |
| @vitejs/plugin-react        | Geliştirme | ^6.3.0   | 6.3.0   | 6.4.0      | 6.4.0   |
| @vitest/coverage-v8         | Geliştirme | ^5.1.1   | 5.1.1   | 5.1.2      | 5.1.2   |
| eslint                      | Geliştirme | ^8.57.1  | 8.57.1  | 8.57.1     | 10.17.0 |
| eslint-plugin-react         | Geliştirme | ^7.37.5  | 7.37.5  | 7.37.5     | 7.37.5  |
| eslint-plugin-react-hooks   | Geliştirme | ^4.6.2   | 4.6.2   | 4.6.2      | 7.1.1   |
| eslint-plugin-react-refresh | Geliştirme | ^0.4.26  | 0.4.26  | 0.4.26     | 0.5.8   |
| fake-indexeddb              | Geliştirme | ^6.2.8   | 6.2.8   | 6.2.9      | 6.2.9   |
| jsdom                       | Geliştirme | ^31.0.1  | 31.0.1  | 31.3.0     | 31.3.0  |
| vite                        | Geliştirme | ^8.3.8   | 8.3.8   | 8.4.6      | 8.4.6   |
| vitest                      | Geliştirme | ^5.1.1   | 5.1.1   | 5.1.2      | 5.1.2   |
