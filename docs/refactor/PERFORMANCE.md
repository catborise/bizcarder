# R28 performans karşılaştırması

Refaktör öncesi P0 sürümü `e1ae4b3` ile tarayıcı testleri tamamlandıktan sonraki `bab1fc8` karşılaştırıldı. P0 commit’indeki çalışan backend ve frontend dosyaları yerelde saklanan R01 kaynak manifestiyle aynı SHA-256 özetlerine sahip. İki sürümün backend ve frontend bağımlılık kilit dosyaları aynı.

## Tekrar çalıştırma

Repo kök dizininde Node.js 22, Git, tar ve Docker ile çalıştırın.

```sh
npm --prefix backend ci
npm --prefix frontend ci
node scripts/performance/compare.cjs bab1fc8
```

Son argümanı atladığınızda komut `HEAD` sürümünü karşılaştırır. Ölçüm ve sürüm bilgisi JSON olarak standart çıktıya, ilerleme mesajları standart hata akışına yazılır.

## Ölçüm koşulları

- PostgreSQL 18 üzerinde 30 kullanıcı, 12.000 kart, 2.700 ajanda günü, 21.600 ajanda kaydı ve 45.600 denetim kaydı kullanıldı. Veri seti ortak ve özel kartlar, kart–etiket ve ajanda–kart ilişkileri, özel ajanda kayıtları ve etkin bir vekâlet içeriyor. P0 verisi iki ayrı veritabanına kopyalandı ve aday sürüme ait migration’lar ikinci kopyaya uygulandı.
- Her tur yeni bir Node.js süreciyle ve uygulamanın test yapılandırmasıyla çalıştı. İki yerel hesaba gerçek HTTP oturumu açıldı. Her sürüm ve akış için üç turda 6’şar ısınma isteğinin ardından 25’er ölçüm alındı. p50 ve p95, toplam 75 ölçümden hesaplandı. Tur sırasında aynı anda tek istek çalıştı. İki sürümün döndürdüğü kayıt kimlikleri karşılaştırıldı.
- HTTP süresi yerel isteğin başlangıcından JSON gövdesinin okunup ayrıştırılmasına kadar ölçüldü. SQL sayısı Sequelize üzerinden tamamlanan sorguları ve oturum sorgularını içeriyor. SQL süresi Sequelize sorgularının istemci tarafında ölçülen sürelerinin toplamı. Paralel sorguların süreleri toplandığı için bu değer HTTP süresini aşabilir.
- Node.js heap kullanımı ısınmadan ve iş yükünden sonra çöp toplama çalıştırılarak ölçüldü. Tepe RSS, arka uç sürecinin başlangıcından ölçüm sonuna kadar ulaştığı en yüksek yerleşik bellek. PostgreSQL ayrı süreçte çalıştı.
- Başlangıç paketi için üretim derlemesindeki `index.html` dosyasının yüklediği JavaScript, modül ön yüklemeleri ve CSS sayıldı. Gzip boyutu her dosya ayrı ayrı sıkıştırılarak toplandı. Etkileşimle yüklenen parçalar ve tarayıcının çalışma belleği ölçüm kapsamı dışında.

## Sonuçlar

20 Aralık 2026 tarihinde Intel Xeon Gold 5520+, Node.js 22.23.2 ve PostgreSQL 18.7 ile çalıştırıldı. Tablolardaki değerler P0 → aday sırasıyla verilmiştir.

| Akış             | Dönen kayıt | SQL / istek |  SQL p50 (ms) |  SQL p95 (ms) | HTTP p50 (ms) | HTTP p95 (ms) |
| ---------------- | ----------: | ----------: | ------------: | ------------: | ------------: | ------------: |
| Kart listesi     |          50 |       5 → 5 | 10,28 → 10,51 | 13,24 → 14,15 | 13,27 → 13,79 | 16,77 → 18,37 |
| Kart araması     |          50 |       5 → 5 | 21,50 → 22,07 | 23,95 → 34,70 | 19,19 → 19,75 | 23,04 → 31,39 |
| Günlük ajanda    |           8 |       7 → 7 | 10,85 → 11,68 | 22,76 → 20,11 | 11,67 → 12,15 | 14,34 → 16,41 |
| Vekâletli ajanda |           7 |       9 → 9 | 11,38 → 12,39 | 17,07 → 19,43 | 12,54 → 13,10 | 15,43 → 16,27 |
| Ajanda araması   |         100 |       6 → 6 | 11,46 → 11,85 | 15,21 → 18,00 | 16,78 → 17,31 | 20,61 → 20,40 |
| Ajanda geçmişi   |          50 |       4 → 4 |  13,65 → 4,35 |  15,40 → 5,73 |  17,74 → 8,57 | 19,81 → 10,22 |

| Arka uç belleği, üç turun ortancası | P0 (MiB) | Aday (MiB) |
| ----------------------------------- | -------: | ---------: |
| Isınma sonrası heap                 |    45,22 |      45,35 |
| İş yükü sonrası heap                |    46,14 |      46,27 |
| Tepe RSS                            |   171,11 |     171,20 |

| Başlangıç paketi | Dosya |  Ham boyut (bayt) |       Gzip (bayt) |
| ---------------- | ----: | ----------------: | ----------------: |
| JavaScript       | 7 → 7 | 868.488 → 870.301 | 277.181 → 277.566 |
| CSS              | 1 → 1 |   23.277 → 23.277 |     5.087 → 5.087 |
| Toplam           | 8 → 8 | 891.765 → 893.578 | 282.268 → 282.653 |

## Bulgular

- Altı akışta sorgu sayısı aynı kaldı. Ajanda denetim geçmişinin HTTP p50 süresi 17,74 ms’den 8,57 ms’ye, SQL p50 süresi 13,65 ms’den 4,35 ms’ye indi. P0 sürümü sahipliği denetim metninden arıyordu. Aday sürüm yapılandırılmış `ownerId` alanını indeks üzerinden sorgulayabiliyor.
- Aynı iş yüküyle yapılan iki tam tekrarda ajanda denetim geçmişinin HTTP p50 süreleri 18,37 → 9,12 ms ve 18,06 → 9,02 ms oldu. Kart aramasında tablodaki HTTP p95 artışı ilk tekrarda daha küçük kaldı (26,17 → 28,30 ms), ikinci tekrarda tersine döndü (22,66 → 21,23 ms). Kart aramasının HTTP p50 farkı üç ölçümde de 0,6 ms’nin altında kaldı.
- İş yükü sonrasındaki heap farkı +0,13 MiB, tepe RSS farkı +0,09 MiB. Başlangıç JS ve CSS dosyalarının toplam gzip boyutu 385 bayt (%0,14) arttı.
