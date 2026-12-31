#!/usr/bin/env bash
# Runs setup.sql and its checks in a throwaway Postgres.
set -euo pipefail
cd "$(dirname "$0")/.."
B="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"; D="$(mktemp -d)"
AS=(); if [ "$(id -u)" = 0 ]; then chown postgres "$D"; AS=(runuser -u postgres --); fi
trap '"${AS[@]}" "$B/pg_ctl" -D "$D/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"${AS[@]}" "$B/initdb" -D "$D/db" -U postgres -A trust >/dev/null
"${AS[@]}" "$B/pg_ctl" -D "$D/db" -o "-k $D -p 5499 -c listen_addresses=''" -l "$D/log" -w start >/dev/null
psql -h "$D" -p 5499 -U postgres -qAt -f cloud/test.sql 2>&1 | sed -E 's/^psql:[^ ]+ //' | grep -vE '^$|^\[|already exists|not scheduled'
exit "${PIPESTATUS[0]}"
