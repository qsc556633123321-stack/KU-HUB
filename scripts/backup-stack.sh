#!/bin/sh
set -eu
umask 077
: "${COMPOSE_PROJECT_NAME:?Dedicated KUHUB stack required}"
case "$COMPOSE_PROJECT_NAME" in kuhub_*) ;; *) exit 2;; esac
dir=${1:?New backup directory outside repository}
case "$dir" in /*) ;; *) exit 2;; esac
case "$(realpath -m "$dir")/" in "$(pwd)/"*) exit 2;; esac
mkdir -m 700 "$dir"
# Operator must stop writes and block ingress before snapshot.
[ -z "$(docker compose ps -q --status running app identity)" ]
docker compose exec -T db pg_dump -U kuhub -d kuhub -Fc > "$dir/db.dump"
docker compose run -T --rm --no-deps app tar -C /app/.kuhub-storage -cf - . > "$dir/media.tar"
(cd "$dir" && sha256sum db.dump media.tar > SHA256SUMS)
