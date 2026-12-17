#!/bin/sh
# Only a new isolated project with trusted backups is accepted.
set -eu
case "${COMPOSE_PROJECT_NAME:-}" in kuhub_restore_*) ;; *) exit 2;; esac
dir=${1:?Backup directory required}
(cd "$dir" && sha256sum -c SHA256SUMS)
[ -z "$(docker compose ps -aq)" ]
[ -z "$(docker volume ls -q --filter label=com.docker.compose.project="$COMPOSE_PROJECT_NAME")" ]
docker compose build app
docker compose up -d --wait db
docker compose exec -T db pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U kuhub -d kuhub < "$dir/db.dump"
docker compose run -T --rm --no-deps app tar -C /app/.kuhub-storage -xf - < "$dir/media.tar"
docker compose exec -T db psql -XAtU kuhub -d kuhub -c 'SELECT count(*) FROM projects'
echo 'Restore complete. Keep isolated until historical sessions and grants are invalidated.'
