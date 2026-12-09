#!/usr/bin/env bash
# Runs migrations 128 (per-group member colours + invalid colour fix) and 129 (public colour change log) + their SQL tests against a throwaway
# local Postgres. Needs initdb / pg_ctl / psql; does not touch Supabase.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PG_BIN="${PG_BIN:-$( (ls -d /usr/lib/postgresql/*/bin 2>/dev/null || true) | sort -V | tail -1)}"
PG_BIN="${PG_BIN:-$(dirname "$(command -v initdb)")}"
PORT="${PORT:-54332}"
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
# Stand-ins for what 128 relies on but the sukigao bootstrap lacks: color_name, audit_log, log_changes() (044).
"${PSQL[@]}" <<'SQL'
alter table members add column if not exists color_name text;
create table audit_log (id uuid primary key default gen_random_uuid(), table_name text, record_id uuid,
  operation text, user_id uuid, user_email text, old_data jsonb, new_data jsonb, created_at timestamptz not null default now());
revoke all on audit_log from anon, authenticated;
create function log_changes() returns trigger language plpgsql security definer as $$
begin
  insert into audit_log (table_name, record_id, operation, user_id, user_email, old_data, new_data)
  values (tg_table_name, coalesce(new.id, old.id), tg_op, auth.uid(), auth.email(),
          case when tg_op = 'INSERT' then null else to_jsonb(old) end,
          case when tg_op = 'DELETE' then null else to_jsonb(new) end);
  return null;
end $$;
insert into user_roles (email, role) values ('ed@example.com', 'editor');
insert into members (id, name, color, color_name) values
  ('00000000-0000-0000-0000-000000000001', 'rira',  'red',      '神秘紅'),
  ('00000000-0000-0000-0000-000000000002', 'koha',  'yellow',   null),
  ('00000000-0000-0000-0000-000000000003', 'miria', '#9175c0 ', '紫色'),
  ('00000000-0000-0000-0000-000000000004', 'upper', '#D05253',  null),
  ('00000000-0000-0000-0000-000000000005', 'empty', null,       null),
  ('00000000-0000-0000-0000-000000000006', 'odd',   'sparkly',  null);
insert into groups (id, name) values ('00000000-0000-0000-0000-0000000000a1', 'g1');
SQL
"${PSQL[@]}" -f "$ROOT/supabase/migrations/128_member_group_colors.sql"
# Twice: re-running must not overwrite the backup with the already-fixed values.
"${PSQL[@]}" -f "$ROOT/supabase/migrations/128_member_group_colors.sql"
"${PSQL[@]}" -f "$ROOT/supabase/tests/128_member_group_colors.test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/129_member_group_color_logs.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/129_member_group_color_logs.sql"
"${PSQL[@]}" -f "$ROOT/supabase/tests/129_member_group_color_logs.test.sql"
