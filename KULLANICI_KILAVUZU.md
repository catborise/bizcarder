# BizCarder — Kullanıcı Kılavuzu

Bu kılavuz, BizCarder platformunu ek bir eğitime ihtiyaç duymadan ilk dakikadan itibaren etkili biçimde kullanabilmeniz için hazırlanmıştır. Uygulama içindeki **Yardım (`/help`)** sayfasından ve Ajanda araç çubuğundaki **`?` (Kısayol Rehberi)** butonundan da aynı bilgilere her an ulaşabilirsiniz.

---

## 1. Platform Modülleri

- **Kontaklar & OCR Kartvizit Yönetimi:** Fiziksel kartvizitleri kamera veya görsel yükleme ile saniyeler içinde dijitalleştirir, benzer kayıtları otomatik algılayıp birleştirir.
- **Yönetici / Sekreter Ajandası:** Sol sayfada saatli program, telefon notları ve görevleri; sağ sayfada serbest not defteri ve yalnızca yöneticiye özel gizli karalama alanını birleştirir.
- **Dijital Kartvizitim (`Kartım`):** Kişisel iletişim bilgilerinizi QR kod, paylaşım linki ve `.vcf` (vCard) formatında paylaşmanızı sağlar.
- **Takvim & WebCal Entegrasyonu:** Saat bazlı Müsait/Meşgul görünümü ve Outlook, Google Takvim veya Apple Takvim'e bağlanan canlı `.ics` aboneliği sunar.

---

## 2. Rolünüze Göre Etkili Kullanım

### Yönetici

- **Sabah Rutini:** Güne **Ajanda > Brifing** (`☀️`) ekranıyla başlayın; geciken işleri, teyitsiz kayıtları ve günün kritik randevularını tek raporda görün.
- **Karar Kutusu (`📥`):** Asistanınızın onayınıza sunduğu randevu veya görevleri tek tıkla **Onayla**, **Saat Öner** veya **Reddet** olarak yanıtlayın.
- **Gizlilik:** Sağ sayfadaki **Özel Karalama (Gizli)** sekmesi ve `Özel Not` işaretli satırlar vekil asistanlar ve paylaşım linkleri tarafından görülmez.
- **Dış Takvim:** **Takvim (`📆`)** penceresinden kişisel WebCal (`.ics`) bağlantınızı kopyalayıp Outlook/Apple Takvim'e ekleyin. İstediğiniz an bağlantıyı yenileyebilir veya iptal edebilirsiniz.

### Yönetici Asistanı / Sekreter

- **Tek Satırda Hızlı Giriş:** Üst giriş kutusuna doğal dille yazıp `Enter` tuşuna basın:
    - `14:30 @Ahmet Yılmaz sözleşme görüşmesi !yarın 10:00 #finans`
- **Onay Süreci:** Yönetici teyidi gereken kayıtlarda **`Onay İste`** seçeneğini işaretleyin; kayıt yöneticinin Karar Kutusu'na düşer.
- **Vekâlet Modu:** Yönetici izinliyken üst banttaki Ajanda seçicisinden yöneticinin ajandasına geçerek yetkiniz ölçüsünde not ve randevu yönetebilirsiniz.
- **Gün Sonu Devri:** Sol sayfa başlığındaki **`Seçerek Devret`** butonuyla bitmeyen görevleri (saatli randevuları bozmadan) ertesi güne taşıyın.

### Saha / Satış Ekibi

- **Hızlı Tarama & Mükerrer Kontrolü:** `Yeni Kart Ekle` ekranında kartviziti kamerayla tarayın. Sistem aynı telefon, e-posta veya benzer isimde bir kayıt bulursa **Mükerrer Birleştirme** ekranını açar; böylece veri tekrarı oluşmaz.
- **OCR Sonrası Takip:** Kartı kaydettikten hemen sonra açılan **Ajandaya Takip Ekle** adımından geri arama veya toplantı tarihi oluşturun.
- **Görüşme Geçmişi:** Kart detayındaki **Aktivite ve Notlar** alanından görüşme özetlerini kaydedin. Ajanda'da `@Kişi` ile yazdığınız kayıtlar da ilgili kartın geçmişinde görünür.

---

## 3. Günlük Çalışma Rutini

| Zaman             | Yapılacak İşlem                                                                  | Kullanılacak Araç                   |
| :---------------- | :------------------------------------------------------------------------------- | :---------------------------------- |
| **09:00 • Sabah** | Geciken işleri, teyitsizleri ve günün programını gör; bekleyen onayları yanıtla  | `Ajanda > Brifing` & `Karar Kutusu` |
| **Gün İçi**       | Telefonları ve görevleri `@Kişi` ile tek satırda kaydet; yeni kartvizitleri tara | `Hızlı Giriş` & `Kamera / OCR`      |
| **17:30 • Akşam** | Açık kalan görevleri yarına aktar; gerekirse yöneticin için çıktı al             | `Seçerek Devret` & `Yazdır / PDF`   |

---

## 4. Ajanda Hızlı Giriş Sözdizimi & Kısayollar

### Akıllı Giriş Örnekleri

- **`14:30 Yönetim kurulu toplantısı`** → Başa saat yazılınca otomatik **Saatli Randevu** olur.
- **`@Ahmet Yılmaz`** → Fihristten kartvizit arayıp kayda bağlar.
- **`!yarın 10:00`** / **`!bugün 16:00`** / **`!2026-12-01 09:30`** → Belirtilen tarih/saat için hatırlatıcı kurar.
- **`[] Protokol listesini hazırla`** → Satır başında `[]` ile **Yapılacak Görev** oluşturur.
- **`☎ @Mehmet Bey geri aranacak`** veya **`[arama] ...`** → **Telefon / Geri Arama** kaydı açar.
- **`#finans #acil`** → Mevcut etiketleri kayda ekler.

### Klavye Kısayolları

- **`Ctrl + K` / `⌘ + K`:** Ajanda kayıtları ve sağ sayfa notlarında aramaya odaklanır.
- **`←` / `→`:** Yazı alanı dışındayken önceki/sonraki güne geçer.
- **`Enter`:** Hızlı giriş kutusundaki satırı seçili güne kaydeder.
- **`?`:** Ajanda içi Kısayol & Modül Rehberini açar.

---

## 5. Güvenlik & Çevrimdışı Çalışma

- **İki Faktörlü Doğrulama (2FA):** `Ayarlar > Güvenlik` bölümünden Google Authenticator veya uyumlu bir TOTP uygulamasıyla hesabınızı koruyabilirsiniz.
- **Çevrimdışı Mod (PWA):** Tarayıcıdan uygulamayı cihazınıza yükleyebilirsiniz. İnternet kesildiğinde mevcut kartlar görüntülenir ve çevrimdışı eklenen kartlar bağlantı geldiğinde otomatik senkronize edilir.
