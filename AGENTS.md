# Bizcarder CRM geliştirme rehberi

Bu rehber depo kökü ve alt dizinleri için geçerlidir. Komutları depo kökünden çalıştır.

## Geliştirme ortamı

- Node.js 22, npm ve Docker Compose kullan. Kök, backend ve frontend bağımlılıklarını kendi kilit dosyalarıyla kur.

```sh
npm ci
npm --prefix backend ci
npm --prefix frontend ci
```

- İlk kurulumda `.env` yoksa `make install` bu dosyayı örnekten oluşturur ve durur. Yerel sırları ayarladıktan sonra komutu tekrar çalıştır. Bu adım migrasyonları uygular ve başlangıç verilerini yükler.
- Kurulu ortamda `make up` ile API, PostgreSQL 18 ve Redis'i başlat. Ayrı terminalde `make dev-frontend` ile Vite'ı çalıştır. Varsayılan API portu 5000, arayüz portu 5173'tür.
- Geliştirme API'si varsayılan olarak `127.0.0.1` adresine bağlanır. Yerel ağ erişimi gerektiğinde `LOCAL_API_BIND_IP` ve `VITE_API_URL` için aynı sunucu IP'sini kullan. Makineye özgü ayarları ve sırları `.env` içinde tut.

## Değişiklik nerede yapılır?

- **Backend** — Express ayarları `backend/app.js`, HTTP uçları `backend/routes/` altındadır. Ajanda ve kart iş kurallarını ilgili `backend/agenda/services/` veya `backend/cards/services/` dizininde tut. [Mimari haritasını](docs/refactor/ARCHITECTURE.md) ve mevcut modül sınırlarını izle.
- **Yetkilendirme** — [Erişim matrisine](docs/refactor/ACCESS_MATRIX.md) göre sahiplik, vekâlet ve anonim paylaşımı sunucuda denetle. İzin değişikliklerinde erişimin hem kabul edildiği hem reddedildiği durumları test et. Özel ajanda kayıtlarının paylaşım yanıtlarına sızmadığını doğrula.
- **Veri** — Sequelize modelleri `backend/models/` altındadır. Şema değişiklikleri için `backend/migrations/` altına yeni migrasyon ekle. Uygulanmış migrasyonları koru. Geliştirme veritabanına bekleyen değişiklikleri `make migrate` ile uygula.
- **Arayüz** — Rotalar, sağlayıcılar ve sayfa düzeni `frontend/src/app/` altındadır. API istemcileri için `frontend/src/api/`, ortak stiller için `frontend/src/index.css` dosyasındaki tasarım değişkenlerini kullan.
- **Çeviri** — API yanıtlarında `errorCode` veya `messageCode` ile `UPPER_SNAKE_CASE` kodları kullan. Metinleri `frontend/src/i18n/locales/` altında hem `tr` hem `en` için ekle. `npm --prefix frontend run sync:locales` ile genel kopyaları güncelle ve değişiklikleri birlikte kaydet.

## Doğrulama

Değişen alanlara uygun kontrolleri çalıştır. Hata düzeltmelerinde hatayı yeniden üreten bir test ekle veya mevcut testi genişlet.

| Kapsam                        | Komut                                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------- |
| Kod ve modül sınırları        | `npm run lint` ve `npm run check:dependencies`                                           |
| API, model ve modül envanteri | `node scripts/refactor-inventory.cjs --check`                                            |
| Backend (Jest)                | `npm --prefix backend test`                                                              |
| Frontend (Vitest)             | `npm --prefix frontend test`                                                             |
| Çeviriler ve üretim derlemesi | `npm --prefix frontend run sync:locales -- --check` ve `npm --prefix frontend run build` |
| Tarayıcı akışları             | İlk kullanımda `npx playwright install chromium`, ardından `npm run test:e2e`            |

- Jest için erişilebilir, izole bir PostgreSQL sunucusu kullan. Testler varsayılan olarak `crm_db_test` veritabanını kullanır. `DB_NAME_TEST` değeri `test_` ile başlamalı veya `_test` ile bitmelidir. Gerçek verilerin bulunduğu bir veritabanını hedefleme.
- Envanter bilinçli olarak değiştiyse `node scripts/refactor-inventory.cjs` ile yeniden üret, farkı incele ve kontrolü tekrarla.
- [Playwright testleri](e2e/README.md) geçici PostgreSQL konteyneri kullanır. Migrasyon ve geri dönüş provası için `node scripts/release/rehearse.cjs` çalıştır.

## Yayın

[Yayın ve geri dönüş kılavuzunu](docs/refactor/RELEASE.md) izle. `.release/project` varsa üretim işlemlerinde `bash scripts/release/compose.sh` kullan. Bu komut kayıtlı veritabanı, yükleme birimi, imaj ve bakım ayarlarını uygular. `.release/`, yedekler ve kullanıcı yüklemelerini Git'e ekleme.
