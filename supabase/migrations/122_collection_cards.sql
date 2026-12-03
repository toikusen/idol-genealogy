-- Migration 122: idolmaps COLLECTION — card catalogue and takedown switch.
--
-- NOT APPLIED. Written for review; see docs/collection/launch.md for the
-- order of steps, the checks to run first (migration history has drifted from
-- what is deployed) and how to roll back. The app works without it: it falls
-- back to get_sukigao_candidates() and treats every card as active.
--
-- 1. collection_cards: one row per card that differs from the default. No row
--    means "base card, active, shareable", so nothing has to be backfilled and
--    a new member is collectable the moment they are current and have a photo.
--    A row with status = 'disabled' is the takedown: the card stops being
--    drawn, and every collection that already holds it shows the brand
--    placeholder instead of the photo (the RPC no longer returns the URL).
-- 2. get_collection_cards(): read-only catalogue for the site (anon). Every
--    public member, with the same "current" rule as 108, the current groups
--    with their ids, and the card status. Never returns the staff note.
-- 3. set_collection_card_status(): staff-only switch, so a takedown does not
--    need table access.

create table if not exists public.collection_cards (
  member_id      uuid        not null references public.members ("id") on delete cascade,
  -- ponytail: one base card per member. Parallel editions (outfits, anniversaries)
  -- add rows here later; they are never rarer or worth more than the base card.
  edition        text        not null default 'base' check (edition = 'base'),
  status         text        not null default 'active' check (status in ('active', 'disabled')),
  share_eligible boolean     not null default true,
  note           text,
  updated_at     timestamptz not null default now(),
  updated_by     uuid        default auth.uid(),
  primary key (member_id, edition)
);

alter table public.collection_cards enable row level security;
-- No policies: the table is reached only through the two functions below.
revoke all on table public.collection_cards from anon, authenticated;

create or replace function public.get_collection_cards()
returns table (
  id             uuid,
  name           text,
  name_roman     text,
  photo_url      text,
  color          text,
  color_name     text,
  group_ids      uuid[],
  group_names    text[],
  is_current     boolean,
  card_status    text,
  share_eligible boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with today as (
    select (now() at time zone 'Asia/Taipei')::date as d
  )
  select m."id",
         m.name,
         m.name_roman,
         case when coalesce(c.status, 'active') = 'active' then nullif(btrim(m.photo_url), '') end,
         m.color,
         m.color_name,
         coalesce(cur.ids, '{}'::uuid[]),
         coalesce(cur.names, '{}'::text[]),
         coalesce(cur.names is not null or cur.solo, false),
         coalesce(c.status, 'active'),
         coalesce(c.share_eligible, true)
    from members m
   cross join today t
    left join collection_cards c on c.member_id = m."id" and c.edition = 'base'
    -- Same "current" rule as get_sukigao_candidates() (migration 108).
    left join lateral (
      -- One row per current group: a member can hold several current history rows in one group
      -- (e.g. trainee then active), which must not count twice. ids and names stay index-aligned.
      select array_agg(x.gid order by x.gname, x.gid) filter (where x.gid is not null) as ids,
             array_agg(x.gname order by x.gname, x.gid) filter (where x.gid is not null) as names,
             bool_or(x.gid is null) as solo
        from (
          select distinct g."id" as gid, g.name as gname
            from history h
            left join groups g on g."id" = h.group_id
           where h.member_id = m."id"
             and h.is_approved is not false
             and h.status in ('active', 'trainee', 'concurrent', 'support')
             and (h.left_at is null or h.left_at::date >= t.d)
             and (
               (h.group_id is not null and g."id" is not null
                  and (g.disbanded_at is null or g.disbanded_at::date > t.d))
               or (h.group_id is null and h.external_country is null)
             )
        ) x
    ) cur on true
   order by m."id";
$$;

revoke all on function public.get_collection_cards() from public, anon, authenticated;
grant execute on function public.get_collection_cards() to anon, authenticated;

create or replace function public.set_collection_card_status(
  p_member_id uuid,
  p_status    text,
  p_note      text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not coalesce(public.is_staff(), false) then
    raise exception 'set_collection_card_status: staff only' using errcode = '42501';
  end if;
  if p_status not in ('active', 'disabled') then
    raise exception 'set_collection_card_status: status must be active or disabled' using errcode = '22023';
  end if;
  insert into collection_cards (member_id, edition, status, note, updated_at, updated_by)
  values (p_member_id, 'base', p_status, p_note, now(), auth.uid())
  on conflict (member_id, edition) do update
     set status = excluded.status,
         note = coalesce(excluded.note, collection_cards.note),
         updated_at = now(),
         updated_by = auth.uid();
end;
$$;

revoke all on function public.set_collection_card_status(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_collection_card_status(uuid, text, text) to authenticated;
