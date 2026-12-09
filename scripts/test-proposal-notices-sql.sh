#!/usr/bin/env bash
# Runs migrations 126-127 (投稿審核通知) + their SQL tests against a throwaway local
# Postgres. Needs initdb / pg_ctl / psql; does not touch Supabase.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PG_BIN="${PG_BIN:-$( (ls -d /usr/lib/postgresql/*/bin 2>/dev/null || true) | sort -V | tail -1)}"
PG_BIN="${PG_BIN:-$(dirname "$(command -v initdb)")}"
PORT="${PORT:-54331}"
TMP="$(mktemp -d)"
chmod 777 "$TMP"

as_pg() {
  if [ "$(id -u)" = "0" ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi
}

cleanup() {
  as_pg "'$PG_BIN/pg_ctl' -D '$TMP/data' -m immediate stop" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

as_pg "'$PG_BIN/initdb' -D '$TMP/data' -A trust -U postgres" >/dev/null
as_pg "'$PG_BIN/pg_ctl' -D '$TMP/data' -o '-p $PORT -k $TMP' -l '$TMP/log' -w start" >/dev/null

PSQL=(psql -X -q -v ON_ERROR_STOP=1 -h "$TMP" -p "$PORT" -U postgres -d postgres)
"${PSQL[@]}" -f "$ROOT/supabase/tests/sukigao_local_bootstrap.sql"
"${PSQL[@]}" -f "$ROOT/supabase/tests/proposals_local_bootstrap.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/126_proposal_notices.sql"
# Twice: re-running the migration must not reset anyone's seen_at.
"${PSQL[@]}" -f "$ROOT/supabase/migrations/126_proposal_notices.sql"
"${PSQL[@]}" -o /dev/null -f "$ROOT/supabase/tests/126_proposal_notices.test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/127_proposals_reviewed_at_server_time.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/127_proposals_reviewed_at_server_time.sql"
"${PSQL[@]}" -o /dev/null -f "$ROOT/supabase/tests/127_proposals_reviewed_at_server_time.test.sql"
