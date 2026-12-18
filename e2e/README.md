# Tarayıcı uçtan uca testleri

Node.js 22, npm ve Docker gerekir. Proje kökünden çalıştırın.

```sh
npm ci
npm --prefix backend ci
npm --prefix frontend ci
npx playwright install chromium
npm run test:e2e
```

Playwright, Chromium ile gerçek arayüzü kullanır. Test sunucusu Vite çıktısını geçici bir dizine alır, `127.0.0.1:4178` üzerinde uygulamayı başlatır ve ayrı bir `postgres:18-alpine` konteynerine migration’ları uygular. Boş veritabanına sentetik kullanıcılar ve ajanda kayıtları eklenir. PostgreSQL rastgele bir yerel porta bağlanır. Test sunucusu kapanırken konteyneri ve geçici derlemeyi temizler. Geliştirme Compose kurulumu bu komuttan bağımsız çalışır.

- Parola ve 2FA ile korumalı sayfaya giriş ve yenileme sonrasında oturumun sürmesi.
- Kart oluşturma, çöpe taşıma ve geri yükleme.
- Vekâletle ajandaya kayıt ekleme ve özel kayıtların gizlenmesi.
- Anonim paylaşımda görünür kayıt ve notların gösterilmesi, özel içeriklerin gizlenmesi.
- Bekleyen randevu önerisinin onaylanması ve kararın yenileme sonrasında görünmesi.
- Açık görevin hedef tarihe devredilmesi ve geri alma sonrasında kaynak gündeki açık görevin geri gelmesi.

Başarısız senaryoların Playwright izleri `test-results/` altında saklanır. Bir izi `npx playwright show-trace <trace.zip>` ile açabilirsiniz.
