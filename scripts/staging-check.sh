#!/bin/sh
# Run inside a separate disposable staging checkout. Never on an existing stack.
set -eu
: "${COMPOSE_PROJECT_NAME:?Set isolated project name}"
case "$COMPOSE_PROJECT_NAME" in kuhub_staging_*) ;; *) exit 2;; esac
[ "${KU_ISSUER:-}" = https://id-staging.kuhub.net ]
[ "${KU_ORIGIN:-}" = "$KU_ISSUER" ]
[ "${APP_ORIGIN:-}" = https://staging.kuhub.net ]
case "${DATABASE_URL:-}" in postgresql://kuhub:*@db:5432/kuhub) ;; *) exit 2;; esac
export KU_WEB_PORT=33100 KU_OP_PORT=33101
docker compose config -q
[ -z "$(docker compose ps -aq)" ]
[ -z "$(docker volume ls -q --filter label=com.docker.compose.project="$COMPOSE_PROJECT_NAME")" ]
docker compose build
docker compose up -d --wait --wait-timeout 180
docker compose run --rm migrate npm run db:import
probe() {
 curl -fsS http://127.0.0.1:33100/api/ready >/dev/null
 curl -fsS -H 'Host: id-staging.kuhub.net' http://127.0.0.1:33101/ready >/dev/null
 docker compose exec -T db psql -XAtU kuhub -d kuhub -c 'SELECT count(*) FROM projects' | grep -qx 10
}
probe
docker compose stop app identity
docker compose restart db
docker compose up -d --wait --wait-timeout 180
probe
echo 'Staging startup and catalog persistence passed. Manual TLS/SSO acceptance still required.'
