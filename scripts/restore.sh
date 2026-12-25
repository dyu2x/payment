#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
FILE="${1:-}"
[[ -n "$FILE" && -f "$FILE" ]] || { echo 'Usage: scripts/restore.sh backups/backup.sql.gz' >&2; exit 1; }
echo 'WARNING: This replaces the current database contents.'
read -r -p 'Type RESTORE to continue: ' CONFIRM
[[ "$CONFIRM" == 'RESTORE' ]] || { echo 'Cancelled.'; exit 1; }
docker compose stop app
if [[ "$FILE" == *.gz ]]; then gzip -dc "$FILE" | docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB"'
else cat "$FILE" | docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB"'; fi
docker compose start app
echo 'Restore command completed. Verify application and transaction data.'
