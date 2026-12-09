-- SQL tests for migration 124 (抽卡使用統計, IDOL-396).
--
-- One transaction, rolled back. Run with scripts/test-gacha-stats-sql.sh
-- (throwaway local Postgres); any failed assertion raises and aborts the run.

begin;

create temp table t_ids (label text primary key, id uuid not null) on commit drop;
grant select on t_ids to anon, authenticated;

insert into groups (id, name, disbanded_at) values
  ('00000000-0000-0000-0000-0000000000a1', '現役團', null),
  ('00000000-0000-0000-0000-0000000000a2', '解散團', date '2020-01-01');

do $$
declare
  i int;
  v uuid;
begin
  for i in 1..6 loop
    insert into members (name) values (format('m%s', i)) returning id into v;
    insert into t_ids values (format('m%s', i), v);
  end loop;
end $$;

create or replace function pg_temp.mid(p text) returns uuid language sql as $$
  select id from t_ids where label = p
$$;

create or replace function pg_temp.expect_error(p_sql text, p_label text, p_code text default null) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception '% should have been rejected', p_label;
exception
  when others then
    if sqlerrm like '% should have been rejected' then raise; end if;
    if p_code is not null and sqlstate <> p_code then
      raise exception '%: expected sqlstate %, got % (%)', p_label, p_code, sqlstate, sqlerrm;
    end if;
    raise notice 'ok: % rejected (%)', p_label, sqlerrm;
end $$;

insert into user_roles (email, role) values
  ('admin@example.com', 'admin'), ('super@example.com', 'superadmin'),
  ('editor@example.com', 'editor'), ('viewer@example.com', 'viewer');

-- ── Logging runs as anon, the way the site calls it ────────────────────────
set local role anon;

select pg_temp.expect_error(
  format('select log_gacha_pack(%L, %L, %L, null, %L::uuid[], 1, true)', 'not-a-token', 'draw-0001', 'all', array[pg_temp.mid('m1')]),
  'bad token', '22023');
select pg_temp.expect_error(
  format('select log_gacha_pack(%L, %L, %L, null, %L::uuid[], 1, true)', '11111111-1111-4111-8111-111111111111', 'x', 'all', array[pg_temp.mid('m1')]),
  'bad draw id', '22023');
select pg_temp.expect_error(
  format('select log_gacha_pack(%L, %L, %L, null, %L::uuid[], 1, true)', '11111111-1111-4111-8111-111111111111', 'draw-0001', 'rare', array[pg_temp.mid('m1')]),
  'bad pack type', '22023');
select pg_temp.expect_error(
  format('select log_gacha_pack(%L, %L, %L, null, %L::uuid[], 1, true)', '11111111-1111-4111-8111-111111111111', 'draw-0001', 'group', array[pg_temp.mid('m1')]),
  'group pack without group', '22023');
select pg_temp.expect_error(
  format('select log_gacha_pack(%L, %L, %L, %L, %L::uuid[], 1, true)', '11111111-1111-4111-8111-111111111111', 'draw-0001', 'group', gen_random_uuid(), array[pg_temp.mid('m1')]),
  'unknown group', '22023');
select pg_temp.expect_error(
  format('select log_gacha_pack(%L, %L, %L, null, %L::uuid[], 1, true)', '11111111-1111-4111-8111-111111111111', 'draw-0001', 'all', array[gen_random_uuid()]),
  'unknown member', '22023');
select pg_temp.expect_error(
  format('select log_gacha_pack(%L, %L, %L, null, %L::uuid[], 1, true)', '11111111-1111-4111-8111-111111111111', 'draw-0001', 'all', array[pg_temp.mid('m1'), pg_temp.mid('m1')]),
  'duplicate member', '22023');
select pg_temp.expect_error(
  format('select log_gacha_pack(%L, %L, %L, null, %L::uuid[], 1, true)', '11111111-1111-4111-8111-111111111111', 'draw-0001', 'all',
         array[pg_temp.mid('m1'), pg_temp.mid('m2'), pg_temp.mid('m3'), pg_temp.mid('m4'), pg_temp.mid('m5'), pg_temp.mid('m6')]),
  '6 members', '22023');
select pg_temp.expect_error(
  format('select log_gacha_pack(%L, %L, %L, null, %L::uuid[], 2, true)', '11111111-1111-4111-8111-111111111111', 'draw-0001', 'all', array[pg_temp.mid('m1')]),
  'more new cards than cards', '22023');
select pg_temp.expect_error(
  format('select log_gacha_pack(%L, %L, %L, null, %L::uuid[], 1, true, %L::text[])', '11111111-1111-4111-8111-111111111111', 'draw-0001', 'all', array[pg_temp.mid('m1')], array['hack:1']),
  'bad goal', '22023');

do $$
begin
  -- Browser A: two packs today (one retried), one group pack.
  if not log_gacha_pack('11111111-1111-4111-8111-111111111111', 'draw-a001', 'all', null,
                        array[pg_temp.mid('m1'), pg_temp.mid('m2')], 2, true, array['members:1']) then
    raise exception 'first pack should be logged';
  end if;
  if log_gacha_pack('11111111-1111-4111-8111-111111111111', 'draw-a001', 'all', null,
                    array[pg_temp.mid('m1'), pg_temp.mid('m2')], 2, true, array['members:1']) then
    raise exception 'a retried pack must not count twice';
  end if;
  perform log_gacha_pack('11111111-1111-4111-8111-111111111111'::text, 'draw-a002', 'group', '00000000-0000-0000-0000-0000000000a1',
                         array[pg_temp.mid('m1')], 0, true);
  -- Browser B: a disbanded pack that could not be saved.
  perform log_gacha_pack('22222222-2222-4222-8222-22222222222A', 'draw-b001', 'disbanded', '00000000-0000-0000-0000-0000000000a2',
                         array[pg_temp.mid('m3')], 1, false);
  raise notice 'ok: anon can log packs, retries are idempotent';
end $$;

-- Direct table access is closed for anon.
select pg_temp.expect_error($q$select * from gacha_pack_log$q$, 'anon select log', '42501');
select pg_temp.expect_error($q$insert into gacha_pack_log (browser_hash, draw_id, opened_on, pack_type, member_ids, card_count, new_cards, saved) values ('x', 'draw-x0001', current_date, 'all', '{}', 0, 0, true)$q$, 'anon insert log', '42501');
select pg_temp.expect_error($q$delete from gacha_pack_log$q$, 'anon delete log', '42501');

-- Stats: anon is refused (no grant at all).
select pg_temp.expect_error($q$select get_gacha_admin_stats()$q$, 'anon stats', '42501');

-- ── Signed-in roles ────────────────────────────────────────────────────────
set local role authenticated;

select pg_temp.expect_error($q$select * from gacha_pack_log$q$, 'authenticated select log', '42501');

select set_config('request.jwt.claim.email', '', true);
select pg_temp.expect_error($q$select get_gacha_admin_stats()$q$, 'signed in, no role', '42501');
select set_config('request.jwt.claim.email', 'viewer@example.com', true);
select pg_temp.expect_error($q$select get_gacha_admin_stats()$q$, 'viewer stats', '42501');
select set_config('request.jwt.claim.email', 'editor@example.com', true);
select pg_temp.expect_error($q$select get_gacha_admin_stats()$q$, 'editor (staff, not admin) stats', '42501');

select set_config('request.jwt.claim.email', 'super@example.com', true);
do $$ begin perform get_gacha_admin_stats(); raise notice 'ok: superadmin can read stats'; end $$;

select set_config('request.jwt.claim.email', 'admin@example.com', true);
do $$
declare
  s jsonb := get_gacha_admin_stats(7);
  w jsonb;
  today jsonb;
begin
  if (s -> 'totals' ->> 'players')::int <> 2 then raise exception 'players: want 2, got %', s -> 'totals'; end if;
  if (s -> 'totals' ->> 'packs')::int <> 3 then raise exception 'packs: want 3, got %', s -> 'totals'; end if;
  if (s -> 'totals' ->> 'cards')::int <> 4 then raise exception 'cards: want 4, got %', s -> 'totals'; end if;
  if (s -> 'totals' ->> 'unsaved_packs')::int <> 1 then raise exception 'unsaved: want 1'; end if;
  if (s -> 'totals' ->> 'returning_players')::int <> 0 then raise exception 'returning: want 0'; end if;
  if jsonb_array_length(s -> 'daily') <> 7 then raise exception 'daily: want 7 days, got %', jsonb_array_length(s -> 'daily'); end if;
  today := s -> 'daily' -> 6;
  if (today ->> 'packs')::int <> 3 or (today ->> 'players')::int <> 2 or (today ->> 'new_players')::int <> 2 then
    raise exception 'today: %', today;
  end if;
  select e into w from jsonb_array_elements(s -> 'windows') e where (e ->> 'days')::int = 1;
  if (w ->> 'players')::int <> 2 or (w ->> 'new_players')::int <> 2 then raise exception 'window 1: %', w; end if;
  if (select (e ->> 'packs')::int from jsonb_array_elements(s -> 'pack_types') e where e ->> 'pack_type' = 'disbanded') <> 1 then
    raise exception 'pack types: %', s -> 'pack_types';
  end if;
  if (s -> 'top_members' -> 0 ->> 'name') <> 'm1' or (s -> 'top_members' -> 0 ->> 'draws')::int <> 2 then
    raise exception 'top members: %', s -> 'top_members';
  end if;
  if (select (e ->> 'players')::int from jsonb_array_elements(s -> 'goals') e where e ->> 'goal' = 'members:1') <> 1 then
    raise exception 'goals: %', s -> 'goals';
  end if;
  if s::text ~ 'browser_hash|draw-a001' then raise exception 'stats must not expose per-browser data'; end if;
  raise notice 'ok: admin stats add up';
end $$;

reset role;

-- A player who comes back another day is a returning player, not a new one.
update gacha_pack_log set opened_on = opened_on - 3 where draw_id = 'draw-a001';
select set_config('request.jwt.claim.email', 'admin@example.com', true);
do $$
declare
  s jsonb := get_gacha_admin_stats();
begin
  if (s -> 'totals' ->> 'returning_players')::int <> 1 then raise exception 'returning: want 1, got %', s -> 'totals'; end if;
  if (s -> 'daily' -> -1 ->> 'new_players')::int <> 1 then raise exception 'today new players: want 1, got %', s -> 'daily' -> -1; end if;
  if (select (e ->> 'new_players')::int from jsonb_array_elements(s -> 'windows') e where (e ->> 'days')::int = 7) <> 2 then
    raise exception 'window 7 new players: %', s -> 'windows';
  end if;
  if jsonb_array_length(s -> 'daily') <> 30 then raise exception 'default 30 days'; end if;
  raise notice 'ok: returning players';
end $$;

-- Daily cap: the 501st pack of the day is dropped, not an error.
do $$
declare
  v_hash text := encode(sha256(convert_to('idolmaps:gacha:33333333-3333-4333-8333-333333333333', 'UTF8')), 'hex');
begin
  insert into gacha_pack_log (browser_hash, draw_id, opened_on, pack_type, member_ids, card_count, new_cards, saved)
  select v_hash, 'cap-' || lpad(i::text, 6, '0'), (now() at time zone 'Asia/Taipei')::date, 'all', array[pg_temp.mid('m1')], 1, 0, true
    from generate_series(1, 500) i;
  if log_gacha_pack('33333333-3333-4333-8333-333333333333', 'cap-over', 'all', null, array[pg_temp.mid('m1')], 0, true) then
    raise exception 'daily cap not enforced';
  end if;
  raise notice 'ok: daily cap';
end $$;

do $$ begin raise notice 'ALL GACHA STATS SQL TESTS PASSED'; end $$;

rollback;
