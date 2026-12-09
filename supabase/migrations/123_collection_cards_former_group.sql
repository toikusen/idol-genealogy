-- Migration 123: idolmaps COLLECTION — last group on graduated cards (IDOL-049).
--
-- NOT APPLIED. Apply right after 122 (docs/collection/launch.md, 階段 B).
--
-- get_collection_cards() (122) returns group_ids / group_names for current
-- groups only, so a member who is no longer current (graduated, or whose
-- group disbanded) came back with no group at all and the card printed a bare
-- 已畢業. former_group is the member's last group by joined_at, the same rule
-- get_sukigao_candidates() (108) already uses, and is null for current members.
-- overseas_group (IDOL-049 R1): the overseas group (external_country, no
-- group_id) a non-current member is still in, by the same row rule as 108's
-- "current". The 108 / 122 is_current rule is unchanged: such a member is still
-- not current (not drawn by default, no badge progress); the card only says
-- 海外活動中 instead of 已畢業.
-- group_ids / group_names list the primary group first (IDOL-399, see migration 125).
-- The return type gains columns, so the function is dropped and recreated;
-- the edge cache (functions/api/collection-cards.ts) keys on CACHE_VERSION.
drop function if exists public.get_collection_cards();

create function public.get_collection_cards()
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
  share_eligible boolean,
  former_group   text,
  overseas_group text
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
         coalesce(c.share_eligible, true),
         case when cur.names is null and not coalesce(cur.solo, false) then latest.name end,
         case when cur.names is null and not coalesce(cur.solo, false) then ovs.name end
    from members m
   cross join today t
    left join collection_cards c on c.member_id = m."id" and c.edition = 'base'
    -- Same "current" rule as get_sukigao_candidates() (migration 108).
    left join lateral (
      -- One row per current group: a member can hold several current history rows in one group
      -- (e.g. trainee then active), which must not count twice. ids and names stay index-aligned.
      -- Primary group first (IDOL-399, same order as migration 125): active / trainee, then
      -- concurrent, then support; then earliest joined_at, then name.
      select array_agg(x.gid order by x.rank, x.joined nulls last, x.gname, x.gid) filter (where x.gid is not null) as ids,
             array_agg(x.gname order by x.rank, x.joined nulls last, x.gname, x.gid) filter (where x.gid is not null) as names,
             bool_or(x.gid is null) as solo
        from (
          select g."id" as gid, g.name as gname,
                 min(case h.status when 'concurrent' then 1 when 'support' then 2 else 0 end) as rank,
                 min(h.joined_at) as joined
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
           group by g."id", g.name
        ) x
    ) cur on true
    -- Same "last group" as get_sukigao_candidates() (migration 108): disbanded groups count.
    left join lateral (
      select coalesce(g.name, h.external_group_name) as name
        from history h
        left join groups g on g."id" = h.group_id
       where h.member_id = m."id"
         and h.is_approved is not false
         and (h.group_id is not null or h.external_country is not null)
         and coalesce(g.name, h.external_group_name) is not null
       order by h.joined_at desc nulls last
       limit 1
    ) latest on true
    -- Still active in an overseas group: 108's ongoing-row rule on the overseas rows.
    left join lateral (
      select btrim(h.external_group_name) as name
        from history h
       where h.member_id = m."id"
         and h.is_approved is not false
         and h.group_id is null
         and h.external_country is not null
         and nullif(btrim(h.external_group_name), '') is not null
         and h.status in ('active', 'trainee', 'concurrent', 'support')
         and (h.left_at is null or h.left_at::date >= t.d)
       order by h.joined_at desc nulls last
       limit 1
    ) ovs on true
   order by m."id";
$$;

revoke all on function public.get_collection_cards() from public, anon, authenticated;
grant execute on function public.get_collection_cards() to anon, authenticated;
