#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."

if [[ $# != 4 || ! -f .release/maintenance.yml ]]; then
    echo "Usage during maintenance: bash scripts/release/verify-target.sh DB UPLOADS_VOLUME BACKEND_IMAGE_ID CADDY_IMAGE_ID" >&2
    exit 1
fi
compose=(bash scripts/release/compose.sh)
backend=$("${compose[@]}" ps -q backend)
caddy=$("${compose[@]}" ps -q caddy)
expected_db=$1
expected_volume=$2

check() {
    if [[ $1 != "$2" ]]; then
        printf '%s mismatch. Expected %s, received %s\n' "$3" "$2" "$1" >&2
        exit 1
    fi
}

check "$(docker inspect --format '{{.Image}}' "$backend")" "$3" 'Backend image'
check "$(docker inspect --format '{{.Image}}' "$caddy")" "$4" 'Caddy image'
check "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}' "$backend")" "$expected_volume" 'Uploads volume'
ports=$(docker inspect --format '{{range $port, $bindings := .NetworkSettings.Ports}}{{range $bindings}}{{printf "%s %s:%s\n" $port .HostIp .HostPort}}{{end}}{{end}}' "$caddy")
if [[ ! $ports =~ ^443/tcp\ 127[.]0[.]0[.]1:[0-9]+$ ]]; then
    printf 'Expected only loopback HTTPS in maintenance, got: %s\n' "$ports" >&2
    exit 1
fi

db=$("${compose[@]}" exec -T backend node -e '
    const db = require("./config/database");
    async function run() {
        try {
            const [[row]] = await db.query("SELECT current_database() AS db");
            console.log(row.db);
        } finally {
            await db.close();
        }
    }
    run().catch(error => { console.error(error.message); process.exitCode = 1; });
')
check "$db" "$expected_db" 'Backend database'
printf 'Verified database %s, volume %s, both images and loopback ingress.\n' "$db" "$expected_volume"
