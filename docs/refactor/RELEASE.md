# R30 üretime geçiş ve geri dönüş

## Prova ve kapsam

Bu kılavuz, PostgreSQL 18 kullanan mevcut üretim Compose projesi içindir. Geçiş sırasında Caddy ve API durdurulur. Aynı veritabanına yazan harici işleri de bakım penceresine alın. Refaktör sürümleri arasında PostgreSQL ana sürümü değişecekse önce ayrı PostgreSQL yükseltme prosedürünü tamamlayın.

| Migrasyon                                        | Etki                                                                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `20261215100000-create-agenda-rollover-undos.js` | Süreli devir geri alma kayıtlarını PostgreSQL’e taşır                                                        |
| `20261216100000-create-reminder-deliveries.js`   | Hatırlatma denemelerini ve gönderim sonuçlarını saklar                                                       |
| `20261216110000-create-side-effect-jobs.js`      | Dosya silme ve e-posta işlerini kalıcı kuyruğa alır                                                          |
| `20261218100000-add-audit-context.js`            | Geçmişe sahip, aktör ve kaynak alanlarını ekler. Tanınan eski olayları doldurur ve sahip indeksini oluşturur |

Önce aday sürümün testlerini ve yerel veritabanı provasını çalıştırın. Prova komutu geçici bir PostgreSQL 18 konteyneri kullanır. [Tarayıcı testi kurulumu](../../e2e/README.md)

```bash
npm run check:dependencies
npm run test:e2e
node scripts/release/rehearse.cjs
```

## Yayın hazırlığı

1. Çalışan sürümün Git commit’ini, Compose proje adını, aktif Caddy yapılandırmasını ve imaj kimliklerini kaydedin. Aynı proje adı ve üretim `.env` dosyasıyla ilerleyin. `CRM_API_ENCRYPTION_KEY` ve oturum sırrını koruyun. Bu kılavuz, Compose içindeki `db` servisine bağlı kurulumlarda uygulanır. Harici PostgreSQL kullanan kurulumda yedek ve geri yükleme işlemlerini yetkili PostgreSQL sunucusunda yapın.
2. Yedek için erişimi kısıtlı ve şifreli bir hedef seçin. Dağıtımdan önce alınan arşive hizmet makinesinin dışında erişilebildiğini doğrulayın.
3. Aşağıdaki değişkenleri yetkili üretim terminalinde tanımlayın. `R30_PROJECT` çalışan Compose projesinin adı, `R30_BACKUP_ROOT` seçilen yedek dizini ve `R30_ORIGIN` gerçek HTTPS kök adresidir. Komutları proje kökünde Bash ile çalıştırın.

```bash
set -euo pipefail
umask 077
: "${R30_PROJECT:?Çalışan Compose proje adını girin}"
: "${R30_BACKUP_ROOT:?Güvenli yedek dizinini girin}"
: "${R30_ORIGIN:?HTTPS üretim adresini girin}"
: "${R30_DEPLOYED_REV:?Çalışan sürümün kayıtlı Git commit kimliğini girin}"
export R30_TAG="$(date -u +%Y%m%d%H%M%S)"
export R30_BACKUP_DIR="$R30_BACKUP_ROOT/$R30_TAG"
mkdir -m 700 -- "$R30_BACKUP_DIR"

prod=(docker compose -p "$R30_PROJECT" -f docker-compose.yml -f docker-compose.prod.yml --profile prod)
"${prod[@]}" ps
"${prod[@]}" exec -T backend node -e 'console.log(process.env.DB_HOST, process.env.DB_PORT, process.env.DB_NAME)'
"${prod[@]}" exec -T db sh -ec 'exec psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SHOW server_version"'
```

Backend’in `DB_HOST`, port ve veritabanı adının hedef `db` servisiyle eşleştiğini kontrol edin. Aday sürümü hazırlamadan önce çalışan imajları ve Caddy yapılandırmasını saklayın. Yedek imaj etiketleri, sonradan aynı servis imajlarının yeniden derlenmesinden bağımsız kalır. [Docker Compose build](https://docs.docker.com/reference/cli/docker/compose/build/)

```bash
for service in backend caddy; do
    container="$("${prod[@]}" ps -q "$service")"
    docker image tag "$(docker inspect --format '{{.Image}}' "$container")" "crm-r30-${service}-rollback:$R30_TAG"
done
"${prod[@]}" cp caddy:/etc/caddy/Caddyfile "$R30_BACKUP_DIR/Caddyfile"
git rev-parse --verify --end-of-options "${R30_DEPLOYED_REV}^{commit}" > "$R30_BACKUP_DIR/previous-revision"
docker image save "crm-r30-backend-rollback:$R30_TAG" "crm-r30-caddy-rollback:$R30_TAG" > "$R30_BACKUP_DIR/images.tar"
```

Aday commit’i hazırlayın, kimliğini kaydedin ve bakım penceresinden önce imajları derleyin.

```bash
git rev-parse HEAD > "$R30_BACKUP_DIR/candidate-revision"
"${prod[@]}" config --quiet
"${prod[@]}" build backend caddy
```

## Bakım penceresi ve migrasyon

Gelen trafiği bakım moduna alın ve harici yazıcıları durdurun. Backend durduktan sonra veritabanı ve yüklemelerin aynı kesim anına ait yedeğini alın. SQL arşiv listesini ve yükleme arşivini okuyarak doğrulayın, ardından dosyaları ve kurtarma imajlarını güvenli hedefe aktarın. [PostgreSQL SQL dump](https://www.postgresql.org/docs/18/backup-dump.html) · [Docker Compose run](https://docs.docker.com/reference/cli/docker/compose/run/)

```bash
"${prod[@]}" stop -t 30 caddy backend
"${prod[@]}" exec -T db sh -ec 'exec pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$R30_BACKUP_DIR/db.dump"
"${prod[@]}" run --rm -T --no-deps --pull never backend tar -czf - -C /app uploads > "$R30_BACKUP_DIR/uploads.tar.gz"
"${prod[@]}" exec -T db pg_restore --list < "$R30_BACKUP_DIR/db.dump" > "$R30_BACKUP_DIR/db.toc"
tar -tzf "$R30_BACKUP_DIR/uploads.tar.gz" > "$R30_BACKUP_DIR/uploads.toc"
( cd "$R30_BACKUP_DIR" && sha256sum db.dump uploads.tar.gz Caddyfile images.tar > SHA256SUMS )
```

Yeni backend imajından tek seferlik migrasyon konteynerini çalıştırın. `db:migrate:status` çıktısında bütün satırlar `up` olduğunda API’yi, ardından Caddy’yi başlatın. Trafik bakım modundayken aşağıdaki doğrulamaya geçin. [Docker Compose up](https://docs.docker.com/reference/cli/docker/compose/up/)

```bash
"${prod[@]}" run --rm -T --no-deps --pull never backend npx --no-install sequelize-cli db:migrate
"${prod[@]}" run --rm -T --no-deps --pull never backend npx --no-install sequelize-cli db:migrate:status
"${prod[@]}" up -d --wait --wait-timeout 120 --no-deps --no-build --pull never backend
"${prod[@]}" up -d --no-deps --no-build --pull never caddy
```

## Üretim doğrulaması

Bakım erişimi olan bir terminalden `node scripts/release/smoke.cjs "$R30_ORIGIN"` çalıştırın. Komut geçerli HTTPS sertifikasını, PostgreSQL sağlığını, aynı origin üzerinden API ve SPA’yı, anonim isteklerin reddini ve servis çalışanının önbellek başlığını doğrular. `"${prod[@]}" logs --since 10m backend caddy` çıktısında migrasyon, bağlantı ve arka plan işi hatalarını kontrol edin.

Yetkili test hesabıyla giriş ve oturumun sayfa yenilemesinde sürmesini doğrulayın. Kullanılıyorsa 2FA ve kurumsal SAML girişini deneyin. Kart listesi ve mevcut kart görselini, günlük ajandayı, vekâlet görünümünü ve geçmiş kayıtlarını açın. Onay, anonim paylaşım ve devir–geri alma gibi yazma akışlarına ayrılmış test verisi için Playwright sonucunu kullanın. Yayın kaydına commit, doğrulayıcı, saat ve sonuçları ekleyin. Kontroller geçerse bakım modunu kaldırın.

## Geri dönüş

Veri kaybı sınırı yedek alınan andır. Trafik açıldıktan sonra gelen yazmaları ve teslim edilen e-postaları belirleyin. Geri dönüş kararı öncesi bu farkların nasıl korunacağını veya uzlaştırılacağını belirleyin. Yapılandırılmış denetim alanları ve yeni iş tablolarındaki veriler şema geri alma sırasında kaybolabileceğinden, bu prosedür önceki veritabanı yedeğini ayrı bir hedefe geri yükler.

Trafiği yeniden bakım moduna alın ve harici yazıcıları durdurun. Mevcut veritabanını ve yükleme birimini inceleme için saklayın. Yedek dosyalarını doğrulayın ve boş bir veritabanına atomik olarak geri yükleyin. `createdb` başarıyla yeni veritabanı oluşturduktan sonra devam edin. [PostgreSQL pg_restore](https://www.postgresql.org/docs/18/app-pgrestore.html)

```bash
"${prod[@]}" stop -t 30 caddy backend
( cd "$R30_BACKUP_DIR" && sha256sum -c SHA256SUMS )
export R30_RESTORED_DB="crm_rollback_${R30_TAG}"
export R30_RESTORED_UPLOADS="${R30_PROJECT}_uploads_rollback_${R30_TAG}"

"${prod[@]}" exec -T db sh -ec 'exec createdb -T template0 -U "$POSTGRES_USER" "$1"' sh "$R30_RESTORED_DB"
"${prod[@]}" exec -T db sh -ec 'exec pg_restore --single-transaction -U "$POSTGRES_USER" -d "$1"' sh "$R30_RESTORED_DB" < "$R30_BACKUP_DIR/db.dump"
```

Geri dönüş katmanıyla önceki imajları, Caddy yapılandırmasını, geri yüklenen veritabanını ve yeni yükleme birimini seçin. İmajlar bu makinede yoksa `docker image load -i "$R30_BACKUP_DIR/images.tar"` ile doğrulanmış arşivden yükleyin. `.env` dosyasındaki şifreleme anahtarı veritabanı yedeğiyle aynı olmalıdır.

```bash
cat > "$R30_BACKUP_DIR/rollback.yml" <<'YAML'
services:
    backend:
        image: crm-r30-backend-rollback:${R30_TAG}
        environment:
            DB_NAME: ${R30_RESTORED_DB}
    caddy:
        image: crm-r30-caddy-rollback:${R30_TAG}
        volumes:
            - ${R30_BACKUP_DIR}/Caddyfile:/etc/caddy/Caddyfile:ro
volumes:
    crm_uploads:
        name: ${R30_RESTORED_UPLOADS}
YAML

rollback=("${prod[@]}" -f "$R30_BACKUP_DIR/rollback.yml")
"${rollback[@]}" config --quiet
"${rollback[@]}" run --rm -T --no-deps --pull never backend tar -xzf - -C /app < "$R30_BACKUP_DIR/uploads.tar.gz"
"${rollback[@]}" run --rm -T --no-deps --pull never backend npx --no-install sequelize-cli db:migrate:status
"${rollback[@]}" up -d --wait --wait-timeout 120 --no-deps --no-build --pull never backend
"${rollback[@]}" up -d --no-deps --no-build --pull never caddy
```

Geri yüklenen veritabanının yedekteki migrasyon düzeyini doğrulayın. HTTPS doğrulamasını ve giriş, kart görseli, günlük ajanda kontrollerini tekrarlayın. Daha sonraki komutlarda etkin geri dönüş katmanını kullanın ve hedef veritabanı ile yükleme birimini yayın kaydına yazın.

## 21 Aralık 2026 yerel sonuçları

- Sentetik kullanıcı, kart, ajanda ve geçmiş verisi üzerinde P0 → R30 geçişi, tekrar migrasyon, denetim alanlarının doldurulması ve eski yedeğin ayrı veritabanına dönülmesi geçti. Geri yüklenen kopyaya dört migrasyon tekrar uygulandı.
- Yükleme arşivi ayrı dizine açıldı ve örnek dosyanın baytları karşılaştırıldı.
- Üretim Compose tanımıyla derlenen backend ve Caddy imajları geçici veri birimleri ve yerel HTTPS ile başlatıldı. 13 migrasyon temiz veritabanına uygulandı. TLS, sağlık, anonim erişim ve statik kaynak kontrolleri geçti.
- Ayrı bir Compose projesinde P0 imajlarından aday imajlara geçildi. P0 yedeği yeni veritabanı ve yükleme birimine açılarak eski backend ve Caddy imajlarına dönüldü. Yükleme içeriğinin iki birimde ayrı kaldığı doğrulandı. HTTPS kontrolleri geçiş öncesinde, aday sürümde ve geri dönüş sonrasında geçti.
- Altı Playwright senaryosu, bağımlılık denetimi ve envanter doğrulaması geçti. Canlı ortamın TLS, SAML ve yetkili test hesabı kontrolleri yayın kaydında tamamlanır.
