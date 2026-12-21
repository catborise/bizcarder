# Mimari refaktör yol haritası

2 Aralık’ta hazırlanan R01–R30 planının takip listesi. Hedef, Express, React ve Sequelize üzerinde mevcut işlevleri koruyarak uygulamayı iş alanlarına göre ayrılmış modüler bir monolite dönüştürmek. İlk odak ajanda.

## P0 · Hazırlık ve mevcut davranışlar

- [x] **R01** Mevcut güvenlik düzeltmelerini ve kullanıcı değişikliklerini içeren başlangıç sürümünü belirle ve refaktör öncesi durumu kaydet.
- [x] **R02** API uçlarını, veri modellerini ve modül bağımlılıklarını haritala. [API ve model envanteri](API_AND_MODELS.md) · [Mimari harita](ARCHITECTURE.md)
- [x] **R03** Sahip, vekil, yönetici ve anonim kullanıcı için erişim matrisini oluştur. [Erişim matrisi](ACCESS_MATRIX.md)
- [x] **R04** Giriş ve 2FA, kart yönetimi, vekâlet, paylaşım, onay ve devir–geri alma akışlarını mevcut testler ve ek regresyon testleriyle doğrula. [P0 sözleşme testleri](../../backend/__tests__/routes/refactorBaseline.test.js)

P0 doğrulamasında 373 arka uç ve 97 ön yüz testi geçti. Hazırlık belgeleri ve ek sözleşme testleri `e1ae4b3` commit’inde yer alıyor.

## P1 · Backend’in ortak temeli

- [x] **R05** `server.js` içindeki uygulama kurulumu, sunucu başlangıcı ve arka plan görevlerini ayır. Testler, görevleri başlatmadan uygulamayı yükleyebilsin.
- [x] **R06** Ortam değişkenlerinin doğrulamasını ve varsayılan değerlerini tek yapılandırma modülünde topla.
- [x] **R07** Kimlik doğrulama, oturum ve erişim sınırlarını belirle. Servisler için kullanıcı ve sahiplik bağlamını tanımla.
- [x] **R08** Doğrulama, hata kodları, HTTP karşılıkları ve yanıt alanları için ortak sözleşme oluştur.

Bu aşamada uygulama ve sunucu yaşam döngüsü ayrıldı, ortam yapılandırması ile oturum kurulumu merkezileşti, erişim bağlamı ve HTTP hata sözleşmesi belgelendi. PostgreSQL 18 üzerinde 374 backend testi geçti. Redis destekli istek sınırlama ve SIGTERM ile kapanış doğrulandı. [Backend mimarisi](ARCHITECTURE.md)

## P1 · Ajanda backend’i

- [x] **R09** Tarih ve saat işlemlerini, hızlı giriş ayrıştırıcısını ve durum geçişlerini bağımsız, test edilebilir iş kurallarına çıkar. [Ajanda kuralları](ARCHITECTURE.md#ajanda-iş-kuralları)
- [x] **R10** Günlük sayfa, not ve kayıt işlemlerini ayrı servislere taşı.
- [x] **R11** Onay, yeniden planlama, arama sonucu ve devir–geri alma süreçlerini kendi servislerine ayır.
- [x] **R12** PDF, ICS, takvim aboneliği ve brifing üretimini ayrı modüllere taşı.
- [x] **R13** Tekrarlanan yetkili sorguları ve yanıt filtrelerini merkezileştir. Veritabanı işlemi, satır kilidi ve işlem geçmişi sorumluluklarını servislerde tanımla.

Controller HTTP isteğini ve yanıtını yönetir. Erişim politikası izinleri değerlendirir. Servis iş kurallarını ve veritabanı işlemini yönetir. Sorgu ve yanıt katmanları sırasıyla veri erişimini ve paylaşılabilecek alanları belirler. Gizlilik, eşzamanlı güncelleme ve geri alma testleri PostgreSQL 18 üzerinde doğrulandı. [Ajanda servisleri](ARCHITECTURE.md#ajanda-servisleri)

## P1 · Ajanda frontend’i

- [x] **R14** Ajanda API çağrılarını tek istemci modülünde topla.
- [x] **R15** Günlük veri, arama, vekâlet ve karar kutusu durumlarını ayrı hook’lara çıkar. Eski isteklerin yeni ekran durumunu ezmesini engelle.
- [x] **R16** Modal ve çekmece yönetimini düzenle. Birlikte değişen ekran durumlarını bir reducer altında grupla.
- [x] **R17** `DailyPageSpread` içinden kayıt satırını, düzenleyiciyi, not alanını, arama sonucunu ve devir seçiciyi ayır. `QuickEntryBar` içinden kişi ve etiket seçicilerini çıkar.
- [x] **R18** Yazdırma önizlemesini, tarih yardımcılarını ve tekrarlanan stilleri ortaklaştır. Seyrek kullanılan modalları gerektiğinde yükle.

Ajanda istekleri ortak istemciden geçer. Gün ve sahip değiştiğinde eski yanıtlar ekrana uygulanmaz. Günlük sayfa, arama sonuçları, hızlı giriş seçicileri ve yazdırma önizlemesi ayrı bileşenlerde yer alır. Yazdırma, denetim geçmişi, takvim ve brifing pencerelerinin kodu ilk açılışta yüklenir.

## P1 · CRM ve uygulama kabuğu

- [x] **R19** Kart oluşturma, güncelleme, birleştirme, toplu işlem ve geçmiş yönetimini servis katmanına taşı.
- [x] **R20** `Contacts` ve `AddCard` içindeki filtreleme, form, medya, OCR ve toplu işlem durumlarını ayır.
- [x] **R21** Rota tanımlarını, provider bileşimini, uygulama yerleşimini ve çevrimdışı eşitlemeyi `App.jsx` içinden çıkar.
- [x] **R22** Önbellek, taslak ve eşitleme boyunca hesap kimliğinin taşınmasını tek sözleşmeyle yönet.

Kart ve ajanda modülleri bağımsız çalışabilmeli ve hesap değişimi testleri geçmeli.

## P2 · Paylaşılan durum ve arka plan işlemleri

- [x] **R23** Bellekteki devir–geri alma kayıtlarını süreli ortak depoya taşı. Farklı backend süreçlerini ve yeniden başlatmayı test et.
- [x] **R24** Hatırlatıcı ve temizlik görevlerinde kilit, yeniden deneme ve tekrarlı yürütme korumasını standartlaştır.
- [x] **R25** Veritabanı işlemi ile dosya ve e-posta işlemleri arasındaki hata sınırlarını düzenle. Gerektiğinde kalıcı iş kaydı kullan.
- [x] **R26** İşlem geçmişine yapılandırılmış sahip, aktör ve kaynak alanları ekle. Sorguları metin ayrıştırma bağımlılığından çıkar.

Bu davranış değişiklikleri ayrı paketlerde ele alınır. Yeniden başlatma ve tekrar deneme senaryolarında işlem kaybı ve tekrarlı yan etkiler test edilir.

## P1 · Geçiş doğrulaması

- [x] **R27** Kritik akışlar için tarayıcı üzerinden uçtan uca testler ekle. [Playwright testleri](../../e2e/README.md)
- [x] **R28** Temsilî veriyle sorgu süresini, sorgu sayısını, bellek kullanımını ve başlangıç paketi boyutunu karşılaştır. [Performans raporu](PERFORMANCE.md)
- [x] **R29** Geçişi tamamlanan eski kodu kaldır ve modül bağımlılıklarını otomatik denetle. [Bağımlılık denetimi](ARCHITECTURE.md#otomatik-bağımlılık-denetimi)
- [x] **R30** Migrasyon, geri dönüş ve üretim doğrulama adımlarını tamamla. [Yayın kılavuzu ve yerel prova](RELEASE.md)

Planlanan sıra ortak temel, ajanda backend’i, ajanda frontend’i, CRM ve uygulama kabuğu, paylaşılan işlemler ve geçiş doğrulaması. İlk bağımsız düşük riskli kod paketi olarak R09’daki tarih ve hızlı giriş kurallarının ayrılması önerilmişti.
