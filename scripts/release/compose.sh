#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."

if [[ -f .release/project ]]; then
    IFS= read -r project < .release/project
    if [[ -n ${COMPOSE_PROJECT_NAME:-} && $COMPOSE_PROJECT_NAME != "$project" ]]; then
        echo "COMPOSE_PROJECT_NAME differs from .release/project" >&2
        exit 1
    fi
else
    project=${COMPOSE_PROJECT_NAME:?Set COMPOSE_PROJECT_NAME or record it in .release/project}
fi
[[ $project =~ ^[a-z0-9][a-z0-9_-]*$ ]] || { echo "Invalid Compose project name" >&2; exit 1; }

compose=(docker compose -p "$project" -f docker-compose.yml -f docker-compose.prod.yml --profile prod)
for layer in .release/{target,images,maintenance}.yml; do
    if [[ -f $layer ]]; then compose+=(-f "$layer"); fi
done
exec "${compose[@]}" "$@"
