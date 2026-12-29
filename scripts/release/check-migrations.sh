#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."

status=$(bash scripts/release/compose.sh run --rm -T --no-deps --pull never backend npx --no-install sequelize-cli db:migrate:status)
printf '%s\n' "$status"
if ! grep -Eq '^up[[:space:]]' <<< "$status" || grep -Eq '^down[[:space:]]' <<< "$status"; then
    echo 'Migration status missing or migrations pending' >&2
    exit 1
fi
