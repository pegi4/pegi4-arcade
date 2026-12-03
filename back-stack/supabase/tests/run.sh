#!/usr/bin/env bash
# Runs the migration and its checks in a throwaway Postgres container (needs Docker).
set -euo pipefail
cd "$(dirname "$0")"
name="backstack-sql-test-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
docker run -d --rm --name "$name" -e POSTGRES_PASSWORD=test --tmpfs /var/lib/postgresql/data postgres:17-alpine >/dev/null
# the init server only listens on the socket: wait for TCP
for _ in $(seq 60); do docker exec "$name" pg_isready -q -h 127.0.0.1 -U postgres && break; sleep 0.5; done
psql() { docker exec -i "$name" psql -q -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 "$@"; }
psql < stub.sql
for m in ../migrations/*.sql; do psql -U migrator -d postgres < "$m"; done
out=$(psql < 0001_test.sql)
echo "$out" | grep -E '^(PASS|FAIL)|passed,'
! echo "$out" | grep -q '^FAIL'
