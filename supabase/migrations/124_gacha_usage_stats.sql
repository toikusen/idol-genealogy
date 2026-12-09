-- Migration 124: idolmaps COLLECTION — 抽卡使用統計 (IDOL-396).
--
-- Until now every pack lived only in the player's localStorage; the database
-- had no record that a pack was ever opened. This adds the smallest log that
-- the 後台 page needs:
--
-- 1. gacha_pack_log: one row per opened pack. Players are anonymous (no login
--    needed to play), so a "player" is a browser: the sha256 of a random token
--    the browser keeps. The token itself is never stored.
-- 2. log_gacha_pack(): the only way in. anon + authenticated, validated,
--    idempotent per (browser, draw id), capped per browser and per client IP
--    per Taipei day (the IP cap is 109's idea: a script can mint unlimited
--    browser tokens, but not unlimited IPs; only a salted IP hash is stored).
-- 3. get_gacha_admin_stats(): aggregates only (no per-browser rows), admin /
--    superadmin only (is_admin(), migration 009) — same as the 提案審核 and
--    平面圖 pages, stricter than 顏控9選 (staff).
--
-- No dependency on 122 / 123: it reads members, groups and is_admin() only.
-- Numbers start the day this is applied; nothing before it can be recovered.

-- ── 1. Table ───────────────────────────────────────────────────────────────

create table if not exists public.gacha_pack_log (
  id           bigint generated always as identity primary key,
  -- sha256 of the browser's random token; the token itself is never stored.
  browser_hash text        not null,
  -- The client's id for this pack: a retried call must not count twice.
  draw_id      text        not null,
  opened_at    timestamptz not null default now(),
  -- Asia/Taipei calendar day.
  opened_on    date        not null,
  pack_type    text        not null check (pack_type in ('all', 'group', 'disbanded')),
  group_id     uuid        references public.groups ("id") on delete set null,
  member_ids   uuid[]      not null,
  card_count   smallint    not null,
  new_cards    smallint    not null,
  -- False when the browser could not store the pack (private mode, quota…).
  saved        boolean     not null,
  -- Goal tiers this pack reached, 'members:10', 'groups:all'…
  goals        text[]      not null default '{}',
  constraint gacha_pack_log_browser_draw_key unique (browser_hash, draw_id)
);

create index if not exists idx_gacha_pack_log_day on public.gacha_pack_log (opened_on);
create index if not exists idx_gacha_pack_log_browser_day on public.gacha_pack_log (browser_hash, opened_on);

alter table public.gacha_pack_log enable row level security;

-- Deny-all policy plus revoked grants (same as sukigao_submissions): the only
-- way in or out is the SECURITY DEFINER functions below.
drop policy if exists gacha_pack_log_no_direct_access on public.gacha_pack_log;
create policy gacha_pack_log_no_direct_access on public.gacha_pack_log
  for all using (false) with check (false);

revoke all on table public.gacha_pack_log from anon, authenticated;

-- Per-IP daily pack counter (same shape as sukigao_ip_daily, migration 109).
create table if not exists public.gacha_ip_daily (
  ip_hash   text    not null,
  opened_on date    not null,
  packs     integer not null default 0,
  primary key (ip_hash, opened_on)
);

alter table public.gacha_ip_daily enable row level security;
drop policy if exists gacha_ip_daily_no_direct_access on public.gacha_ip_daily;
create policy gacha_ip_daily_no_direct_access on public.gacha_ip_daily
  for all using (false) with check (false);
revoke all on table public.gacha_ip_daily from anon, authenticated;

-- ── 2. Log one pack ────────────────────────────────────────────────────────

create or replace function public.log_gacha_pack(
  p_browser_token text,
  p_draw_id       text,
  p_pack_type     text,
  p_group_id      uuid,
  p_member_ids    uuid[],
  p_new_cards     integer,
  p_saved         boolean,
  p_goals         text[] default '{}'
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_hash  text;
  v_n     integer;
  v_hdrs  json := nullif(current_setting('request.headers', true), '')::json;
  v_ip    text := btrim(split_part(
                    coalesce(v_hdrs ->> 'cf-connecting-ip', v_hdrs ->> 'x-forwarded-for', ''),
                    ',', 1));
  v_count integer;
begin
  -- The client mints the token with crypto.randomUUID(); accept nothing else.
  if p_browser_token is null
     or p_browser_token !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'log_gacha_pack: invalid browser token' using errcode = '22023';
  end if;
  if p_draw_id is null or p_draw_id !~ '^[0-9A-Za-z-]{8,64}$' then
    raise exception 'log_gacha_pack: invalid draw id' using errcode = '22023';
  end if;
  if p_pack_type is null or p_pack_type not in ('all', 'group', 'disbanded') then
    raise exception 'log_gacha_pack: invalid pack type' using errcode = '22023';
  end if;
  if (p_pack_type = 'all') <> (p_group_id is null) then
    raise exception 'log_gacha_pack: group id required for group packs only' using errcode = '22023';
  end if;
  if p_group_id is not null and not exists (select 1 from groups where "id" = p_group_id) then
    raise exception 'log_gacha_pack: unknown group' using errcode = '22023';
  end if;

  v_n := coalesce(cardinality(p_member_ids), 0);
  if v_n not between 1 and 5 or array_ndims(p_member_ids) is distinct from 1
     or array_position(p_member_ids, null) is not null
     or (select count(distinct m) from unnest(p_member_ids) as t(m)) <> v_n then
    raise exception 'log_gacha_pack: 1–5 distinct members required' using errcode = '22023';
  end if;
  if (select count(*) from members where "id" = any(p_member_ids)) <> v_n then
    raise exception 'log_gacha_pack: unknown member' using errcode = '22023';
  end if;
  if p_new_cards is null or p_new_cards not between 0 and v_n or p_saved is null then
    raise exception 'log_gacha_pack: invalid new card count' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_goals), 0) > 10
     or exists (select 1 from unnest(coalesce(p_goals, '{}')) g where g is null or g !~ '^(members|groups):([0-9]{1,4}|all)$') then
    raise exception 'log_gacha_pack: invalid goals' using errcode = '22023';
  end if;

  v_hash := encode(sha256(convert_to('idolmaps:gacha:' || lower(p_browser_token), 'UTF8')), 'hex');

  -- Per-browser daily cap.
  if (select count(*) from gacha_pack_log where browser_hash = v_hash and opened_on = v_today) >= 500 then
    return false;
  end if;

  -- Per-IP daily cap: generous, since Taiwanese mobile carriers put many people
  -- behind one CGNAT address. Over it the pack is dropped, not an error, so the
  -- site never notices. Skipped when no client IP is available (direct DB use).
  if v_ip <> '' then
    insert into gacha_ip_daily (ip_hash, opened_on, packs)
    values (encode(sha256(convert_to('idolmaps:gacha:ip:' || v_ip, 'UTF8')), 'hex'), v_today, 1)
    on conflict (ip_hash, opened_on)
    do update set packs = gacha_ip_daily.packs + 1
    returning packs into v_count;

    -- Occasional purge keeps the table to a few days of rows.
    if random() < 0.01 then
      delete from gacha_ip_daily where opened_on < v_today - 3;
    end if;

    if v_count > 2500 then
      return false;
    end if;
  end if;

  insert into gacha_pack_log (browser_hash, draw_id, opened_on, pack_type, group_id, member_ids,
                              card_count, new_cards, saved, goals)
  values (v_hash, p_draw_id, v_today, p_pack_type, p_group_id, p_member_ids,
          v_n, p_new_cards, p_saved, coalesce(p_goals, '{}'))
  on conflict (browser_hash, draw_id) do nothing;

  return found;
end;
$$;

revoke all on function public.log_gacha_pack(text, text, text, uuid, uuid[], integer, boolean, text[]) from public, anon, authenticated;
grant execute on function public.log_gacha_pack(text, text, text, uuid, uuid[], integer, boolean, text[]) to anon, authenticated;

-- ── 3. Admin-only stats ────────────────────────────────────────────────────

create or replace function public.get_gacha_admin_stats(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date    := (now() at time zone 'Asia/Taipei')::date;
  v_days  integer := least(greatest(coalesce(p_days, 30), 7), 90);
  v_out   jsonb;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'get_gacha_admin_stats: admin only' using errcode = '42501';
  end if;

  with firsts as (
    select browser_hash, min(opened_on) as first_day, count(distinct opened_on) as days
      from gacha_pack_log
     group by browser_hash
  ),
  win as (
    select w.n,
           count(distinct l.browser_hash) as players,
           count(l.id) as packs,
           coalesce(sum(l.card_count), 0) as cards
      from unnest(array[1, 7, 30]) as w(n)
      left join gacha_pack_log l on l.opened_on > v_today - w.n
     group by w.n
  ),
  days as (
    select d::date as day
      from generate_series(v_today - (v_days - 1), v_today, interval '1 day') as g(d)
  ),
  daily as (
    select dd.day,
           count(distinct l.browser_hash) as players,
           count(l.id) as packs,
           coalesce(sum(l.card_count), 0) as cards
      from days dd
      left join gacha_pack_log l on l.opened_on = dd.day
     group by dd.day
  ),
  drawn as (
    select m_id, count(*) as draws
      from gacha_pack_log l, unnest(l.member_ids) as u(m_id)
     group by m_id
  ),
  goal_rows as (
    select g as goal, count(distinct l.browser_hash) as players
      from gacha_pack_log l, unnest(l.goals) as u(g)
     group by g
  )
  select jsonb_build_object(
    'today', to_char(v_today, 'YYYY-MM-DD'),
    'totals', (
      select jsonb_build_object(
               'players', count(distinct l.browser_hash),
               'packs', count(*),
               'cards', coalesce(sum(l.card_count), 0),
               'new_cards', coalesce(sum(l.new_cards), 0),
               'unsaved_packs', count(*) filter (where not l.saved),
               'returning_players', (select count(*) from firsts f where f.days >= 2))
        from gacha_pack_log l),
    'windows', (
      select jsonb_agg(jsonb_build_object(
               'days', w.n, 'players', w.players, 'packs', w.packs, 'cards', w.cards,
               'new_players', (select count(*) from firsts f where f.first_day > v_today - w.n))
             order by w.n)
        from win w),
    'daily', (
      select jsonb_agg(jsonb_build_object(
               'day', to_char(d.day, 'YYYY-MM-DD'),
               'players', d.players, 'packs', d.packs, 'cards', d.cards,
               'new_players', (select count(*) from firsts f where f.first_day = d.day))
             order by d.day)
        from daily d),
    'pack_types', coalesce((
      select jsonb_agg(jsonb_build_object('pack_type', t.pack_type, 'packs', t.packs, 'players', t.players)
                       order by t.packs desc, t.pack_type)
        from (select l.pack_type, count(*) as packs, count(distinct l.browser_hash) as players
                from gacha_pack_log l group by l.pack_type) t), '[]'::jsonb),
    'top_groups', coalesce((
      select jsonb_agg(jsonb_build_object('group_id', t.group_id, 'name', g.name, 'pack_type', t.pack_type,
                                          'packs', t.packs, 'players', t.players)
                       order by t.packs desc, g.name)
        from (select l.group_id, l.pack_type, count(*) as packs, count(distinct l.browser_hash) as players
                from gacha_pack_log l
               where l.group_id is not null
               group by l.group_id, l.pack_type
               order by count(*) desc
               limit 10) t
        join groups g on g."id" = t.group_id), '[]'::jsonb),
    'top_members', coalesce((
      select jsonb_agg(jsonb_build_object('member_id', t.m_id, 'name', m.name, 'draws', t.draws)
                       order by t.draws desc, m.name)
        from (select d.m_id, d.draws from drawn d order by d.draws desc, d.m_id limit 10) t
        join members m on m."id" = t.m_id), '[]'::jsonb),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object('goal', gr.goal, 'players', gr.players) order by gr.goal)
        from goal_rows gr), '[]'::jsonb)
  ) into v_out;

  return v_out;
end;
$$;

revoke all on function public.get_gacha_admin_stats(integer) from public, anon, authenticated;
grant execute on function public.get_gacha_admin_stats(integer) to authenticated;
