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

PostgreSQL 18 ve Docker Compose 2.24.4 veya üzeri gerekir. Bu akış PostgreSQL’i Compose içindeki `db` servisinde çalıştıran kurulum içindir. Yedek dizini erişimi kısıtlı ve şifreli olmalı. Çalışan sürümün commit kimliğini, üretim HTTPS adresini, Compose proje adını ve yedek dizinini yayın kaydına yazın. Mevcut `.env` ve şifreleme anahtarını koruyun. [Compose birleştirme kuralları](https://docs.docker.com/reference/compose-file/merge/)

İlk kullanımda aynı üretim çalışma ağacında `.release/project` oluşturun. Sonraki üretim işlemleri `scripts/release/compose.sh` üzerinden çalışır. Bu komut proje adını, etkin veri hedefini, imajları ve bakım katmanını diskten okur. Bir terminal kapanırsa aynı çalışma ağacını ve yayın kaydındaki aynı mutlak `R30_BACKUP_DIR` yolunu kullanarak devam edin. Aşağıdaki bloklar hata durumunda durmalıdır. Komutları ayrı bir Bash oturumunda çalıştırın.

```bash
set -euo pipefail
umask 077
: "${R30_ORIGIN:?Üretim HTTPS adresi}"
: "${R30_PROJECT:?Çalışan Compose proje adı}"
: "${R30_BACKUP_DIR:?Bu yayına ayrılmış mutlak yedek dizini}"
: "${R30_DEPLOYED_REV:?Çalışan sürümün commit kimliği}"
[[ $R30_BACKUP_DIR = /* ]]
mkdir -p -m 700 -- .release
mkdir -m 700 -- "$R30_BACKUP_DIR"
if [[ -f .release/project ]]; then
    test "$(cat .release/project)" = "$R30_PROJECT"
else
    printf '%s\n' "$R30_PROJECT" > .release/project
fi
r30() { bash scripts/release/compose.sh "$@"; }
r30 ps

stamp="$(date -u +%Y%m%d%H%M%S)"
for service in backend caddy; do
    container="$(r30 ps -q "$service")"
    image="$(docker inspect --format '{{.Image}}' "$container")"
    printf '%s\n' "$image" > "$R30_BACKUP_DIR/previous-$service.id"
    docker image tag "$image" "crm-r30-${service}-rollback:$stamp"
done
printf '%s\n' "$stamp" > "$R30_BACKUP_DIR/tag"
r30 cp caddy:/etc/caddy/Caddyfile "$R30_BACKUP_DIR/Caddyfile"
git rev-parse --verify --end-of-options "${R30_DEPLOYED_REV}^{commit}" > "$R30_BACKUP_DIR/previous-revision"
docker image save "crm-r30-backend-rollback:$stamp" "crm-r30-caddy-rollback:$stamp" > "$R30_BACKUP_DIR/images.tar"

r30 exec -T backend node -e '
    const assert = require("node:assert/strict");
    assert.equal(process.env.DB_HOST, "db");
    assert.equal(process.env.DB_PORT, "5432");
    const db = require("./config/database");
    db.query("SELECT current_database() AS db")
        .then(([[row]]) => console.log(row.db))
        .finally(() => db.close())
        .catch(error => { console.error(error.message); process.exitCode = 1; });
' > "$R30_BACKUP_DIR/source-db"
docker inspect --format '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}' \
    "$(r30 ps -q backend)" > "$R30_BACKUP_DIR/source-uploads"
test -n "$(cat "$R30_BACKUP_DIR/source-db")"
test -n "$(cat "$R30_BACKUP_DIR/source-uploads")"
r30 config --format json | node scripts/release/verify-config.cjs \
    "$(cat "$R30_BACKUP_DIR/source-db")" "$(cat "$R30_BACKUP_DIR/source-uploads")"
```

Aday commit’i hazırlayın. Derleme girdilerinin commit ile eşleştiğini kontrol edin ve aday imajları ayrı etiketlerle derleyin. Mevcut veri hedefini koruyun.

```bash
git diff --quiet HEAD -- backend frontend Dockerfile.caddy .dockerignore Caddyfile
test -z "$(git ls-files --others --exclude-standard -- backend frontend)"
rev="$(git rev-parse HEAD)"
printf '%s\n' "$rev" > "$R30_BACKUP_DIR/candidate-revision"
cat > "$R30_BACKUP_DIR/candidate.yml" <<YAML
services:
    backend:
        image: crm-r30-backend:$rev
    caddy:
        image: crm-r30-caddy:$rev
        volumes:
            - ./Caddyfile:/etc/caddy/Caddyfile:ro
YAML
r30 -f "$R30_BACKUP_DIR/candidate.yml" config --quiet
r30 -f "$R30_BACKUP_DIR/candidate.yml" build backend caddy
for service in backend caddy; do
    docker image inspect --format '{{.Id}}' "crm-r30-$service:$rev" > "$R30_BACKUP_DIR/candidate-$service.id"
done
```

## Bakım penceresi ve gerçek yedeğin doğrulanması

Harici yazıcıları durdurun. Bakım katmanı etkin kaldığı sürece Caddy yalnızca `127.0.0.1:443` üzerinde başlatılabilir. İlk durdurma anından yayın onayına kadar katmanı yerinde tutun. Bu aşamada önceki imajlar ve etkin veri hedefi korunur. [Docker port yayınlama](https://docs.docker.com/engine/network/port-publishing/)

```bash
cp scripts/release/maintenance.yml .release/maintenance.yml
r30 stop -t 30 caddy backend

source_db="$(cat "$R30_BACKUP_DIR/source-db")"
r30 exec -T db sh -ec 'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1"' sh "$source_db" \
    < scripts/release/manifest.sql > "$R30_BACKUP_DIR/db.manifest"
r30 exec -T db sh -ec 'exec pg_dump -Fc -U "$POSTGRES_USER" -d "$1"' sh "$source_db" > "$R30_BACKUP_DIR/db.dump"
stamp="$(cat "$R30_BACKUP_DIR/tag")"
source_uploads="$(cat "$R30_BACKUP_DIR/source-uploads")"
docker run --rm --network none --pull never \
    --mount "type=volume,source=$source_uploads,target=/app/uploads,readonly" --entrypoint tar \
    "crm-r30-backend-rollback:$stamp" -czf - -C /app uploads > "$R30_BACKUP_DIR/uploads.tar.gz"
gzip -t "$R30_BACKUP_DIR/uploads.tar.gz"
tar -tzf "$R30_BACKUP_DIR/uploads.tar.gz" > "$R30_BACKUP_DIR/uploads.toc"
( cd "$R30_BACKUP_DIR" && sha256sum db.dump db.manifest uploads.tar.gz Caddyfile images.tar previous-{backend,caddy}.id > SHA256SUMS )

verify_db="crm_verify_$(date -u +%Y%m%d%H%M%S%N)"
bash scripts/release/restore-db.sh "$R30_BACKUP_DIR/db.dump" "$verify_db" "$R30_BACKUP_DIR/db.manifest"
printf '%s\n' "$verify_db" > "$R30_BACKUP_DIR/verified-db"
```

Geri yükleme komutu boş hedefte tüm arşivi tek işlemde açar ve migrasyon adlarıyla temel kayıt sayılarını yedek anındaki değerlerle karşılaştırır. Doğrulama geçince `verified-db` kaydını ve yedekleri güvenli hedefe aktarın. Başarısız denemede kaynağı koruyun, nedeni giderin ve yeni doğrulama veritabanı adıyla tekrar deneyin. Prova kopyasını yayın sonrasında DBA saklama prosedürüne göre kaldırın. [PostgreSQL pg_restore](https://www.postgresql.org/docs/18/app-pgrestore.html)

## Migrasyon ve yayın doğrulaması

```bash
test -s "$R30_BACKUP_DIR/verified-db"
test -f .release/maintenance.yml
( cd "$R30_BACKUP_DIR" && sha256sum -c SHA256SUMS )
cp "$R30_BACKUP_DIR/candidate.yml" .release/images.next
mv .release/images.next .release/images.yml
r30 config --format json | node scripts/release/verify-config.cjs \
    "$(cat "$R30_BACKUP_DIR/source-db")" "$(cat "$R30_BACKUP_DIR/source-uploads")"
r30 run --rm -T --no-deps --pull never backend npx --no-install sequelize-cli db:migrate
bash scripts/release/check-migrations.sh
r30 up -d --wait --wait-timeout 120 --no-deps --no-build --pull never backend
r30 up -d --no-deps --no-build --pull never caddy
bash scripts/release/verify-target.sh \
    "$(cat "$R30_BACKUP_DIR/source-db")" "$(cat "$R30_BACKUP_DIR/source-uploads")" \
    "$(cat "$R30_BACKUP_DIR/candidate-backend.id")" "$(cat "$R30_BACKUP_DIR/candidate-caddy.id")"
node scripts/release/smoke.cjs "$R30_ORIGIN" --loopback
r30 logs --since 10m backend caddy
```

Smoke komutunu üretim sunucusunda çalıştırın. `--loopback` bağlantıyı yerel Caddy’ye yönlendirirken gerçek alan adıyla sertifika doğrular. Yetkili test hesabıyla giriş, sayfa yenilemesinde oturum, kart görseli, günlük ajanda, vekâlet ve geçmişi denetleyin. Yerel erişim üzerinden doğrulayamadığınız SAML ve 2FA adımlarını yayın kaydına işleyin. Kontrolleri tamamladıktan sonra bakım katmanını kaldırın, Caddy’yi yeniden oluşturun ve normal bir dış istemciden HTTPS kontrolünü çalıştırın.

```bash
mv .release/maintenance.yml .release/maintenance.disabled
r30 up -d --no-deps --no-build --pull never caddy
node scripts/release/smoke.cjs "$R30_ORIGIN"
```

## Geri dönüş

Trafik açıldıktan sonra gelen yazmaları, teslim edilen e-postaları ve iş kuyruğundaki farkları belirleyin. Geri dönüş kararı öncesi bunları nasıl koruyacağınızı veya uzlaştıracağınızı belirleyin. Eski yedeği yeni bir veritabanına ve yeni bir yükleme birimine açın. Önceki hedefleri inceleme için saklayın.

Komutlara yeni terminalden devam ediyorsanız aynı `R30_BACKUP_DIR` yolunu ve gerçek `R30_ORIGIN` adresini kullanın. `r30() { bash scripts/release/compose.sh "$@"; }` fonksiyonunu yeniden tanımlayın. Her başarısız denemeden sonra yeni bir ad üretin.

```bash
cp scripts/release/maintenance.yml .release/maintenance.yml
r30 stop -t 30 caddy backend
( cd "$R30_BACKUP_DIR" && sha256sum -c SHA256SUMS )
stamp="$(cat "$R30_BACKUP_DIR/tag")"
attempt="$(date -u +%Y%m%d%H%M%S%N)"
restored_db="crm_rollback_$attempt"
restored_uploads="$(cat .release/project)_uploads_rollback_$attempt"

bash scripts/release/restore-db.sh "$R30_BACKUP_DIR/db.dump" "$restored_db" "$R30_BACKUP_DIR/db.manifest"
if docker volume inspect "$restored_uploads" >/dev/null 2>&1; then
    echo 'Choose a fresh rollback volume' >&2
    exit 1
fi
docker image load -i "$R30_BACKUP_DIR/images.tar"
cp "$R30_BACKUP_DIR/Caddyfile" ".release/Caddyfile.$attempt"

cat > .release/target.next <<YAML
services:
    backend:
        environment:
            DB_NAME: $restored_db
            POSTGRES_DB: $restored_db
volumes:
    crm_uploads:
        name: $restored_uploads
YAML
cat > .release/images.next <<YAML
services:
    backend:
        image: crm-r30-backend-rollback:$stamp
    caddy:
        image: crm-r30-caddy-rollback:$stamp
        volumes:
            - ./.release/Caddyfile.$attempt:/etc/caddy/Caddyfile:ro,Z
YAML

# Etkin dosyalara dokunmadan geri yükleme katmanlarını ve Caddyfile erişimini sınayın.
r30 -f .release/target.next -f .release/images.next config --format json | node scripts/release/verify-config.cjs "$restored_db" "$restored_uploads"
r30 -f .release/target.next -f .release/images.next run --rm -T --no-deps --pull never caddy \
    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
r30 -f .release/target.next -f .release/images.next run --rm -T --no-deps --pull never backend \
    tar -xzf - -C /app < "$R30_BACKUP_DIR/uploads.tar.gz"

mv .release/target.next .release/target.yml
mv .release/images.next .release/images.yml
bash scripts/release/check-migrations.sh
r30 up -d --wait --wait-timeout 120 --no-deps --no-build --pull never backend
r30 up -d --no-deps --no-build --pull never caddy
bash scripts/release/verify-target.sh "$restored_db" "$restored_uploads" \
    "$(cat "$R30_BACKUP_DIR/previous-backend.id")" "$(cat "$R30_BACKUP_DIR/previous-caddy.id")"
node scripts/release/smoke.cjs "$R30_ORIGIN" --loopback
```

Giriş, yüklenmiş kart görseli ve günlük ajandayı doğrulayın, ardından yayın doğrulamasındaki trafik açma adımını uygulayın. Sonraki yayın ve yedeklerde `.release/target.yml` dosyasını koruyun. Yayın kaydına etkin veritabanını, yükleme birimini ve imaj kimliklerini yazın.

## 21 Aralık 2026 yerel sonuçları

- Sentetik kullanıcı, kart, ajanda ve geçmiş verisi üzerinde P0 → R30 geçişi, tekrar migrasyon, denetim alanlarının doldurulması ve eski yedeğin ayrı veritabanına dönülmesi geçti. Geri yüklenen kopyaya dört migrasyon tekrar uygulandı.
- Yükleme arşivi ayrı dizine açıldı ve örnek dosyanın baytları karşılaştırıldı.
- Üretim Compose tanımıyla derlenen backend ve Caddy imajları geçici veri birimleri ve yerel HTTPS ile başlatıldı. 13 migrasyon temiz veritabanına uygulandı. TLS, sağlık, anonim erişim ve statik kaynak kontrolleri geçti.
- Ayrı bir Compose projesinde P0 imajlarından aday imajlara geçildi. P0 yedeği yeni veritabanı ve yükleme birimine açılarak eski backend ve Caddy imajlarına dönüldü. Yükleme içeriğinin iki birimde ayrı kaldığı doğrulandı. HTTPS kontrolleri geçiş öncesinde, aday sürümde ve geri dönüş sonrasında geçti.
- Altı Playwright senaryosu, bağımlılık denetimi ve envanter doğrulaması geçti. Canlı ortamın TLS, SAML ve yetkili test hesabı kontrolleri yayın kaydında tamamlanır.

## 29 Aralık 2026 yerel doğrulaması

- PostgreSQL 18 provasında P0 yedeği ayrı veritabanına açıldı. Dört migrasyonun yeniden uygulanması ve veri kontrolleri geçti.
- Geçici Compose projesinde yerel prova imajları kullanıldı. Bekleyen migrasyonlar reddedildi. 13 migrasyondan sonra durum kontrolü ve ayrı veritabanına geri yüklenen yedeğin manifest karşılaştırması geçti.
- Caddy için dinamik bir yerel HTTPS portu kullanıldı. Çalışan imajlar, veritabanı, yükleme birimi, port eşlemesi ve yerel sertifikayla HTTPS kontrolleri doğrulandı.
- Altı Playwright senaryosu, bağımlılık denetimi ve envanter kontrolü geçti.
