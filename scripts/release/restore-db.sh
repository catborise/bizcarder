#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 || ! $2 =~ ^crm_(verify|rollback)_[a-z0-9_]+$ || ! -s $1 || ! -s $3 ]]; then
    echo "Usage: bash scripts/release/restore-db.sh DUMP crm_verify_OR_rollback_NAME EXPECTED_MANIFEST" >&2
    exit 1
fi
dump=$(realpath -- "$1")
expected=$(realpath -- "$3")
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."

compose=(bash scripts/release/compose.sh)
"${compose[@]}" exec -T db sh -ec 'exec createdb -T template0 -U "$POSTGRES_USER" "$1"' sh "$2"
"${compose[@]}" exec -T db sh -ec 'exec pg_restore --single-transaction -U "$POSTGRES_USER" -d "$1"' sh "$2" < "$dump"
manifest=$("${compose[@]}" exec -T db sh -ec 'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1"' sh "$2" < scripts/release/manifest.sql)
diff -u "$expected" <(printf '%s\n' "$manifest")
printf 'Restore verified in %s\n' "$2"
