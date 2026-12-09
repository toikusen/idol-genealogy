-- Migration 125: primary group first in get_sukigao_candidates() (IDOL-399).
--
-- A member can be current in several groups at once: one regular membership
-- ('active' / 'trainee') plus a 兼任 ('concurrent') or 支援 ('support') stint.
-- 108 returned group_names as array_agg(distinct name), i.e. in collation
-- order, and the card pages (顏控9選, the COLLECTION fallback) print and pick
-- the first name, so 夢笛きむ (時空Astria active, 木苺FRUCTOSE support) could
-- read as 木苺.
--
-- group_names is now ordered primary first:
--   1. status rank: active / trainee, then concurrent, then support
--   2. earliest joined_at (nulls last), then name, so ties stay stable
-- Same columns and the same "current" rule as 108; only the order changes.
-- get_collection_cards() (123, not yet applied) uses the same ordering.
create or replace function public.get_sukigao_candidates()
returns table (
  id          uuid,
  name        text,
  name_roman  text,
  nickname    text,
  photo_url   text,
  color       text,
  group_names text[],
  updated_at  timestamptz,
  is_current  boolean
)
language sql
stable
security invoker
set search_path = public
as $$
  with today as (
    select (now() at time zone 'Asia/Taipei')::date as d
  )
  select m."id",
         m.name,
         m.name_roman,
         m.nickname,
         m.photo_url,
         m.color,
         case
           when cur.names is not null then cur.names
           when cur.solo then '{}'::text[]
           when latest.name is not null then array[latest.name]
           else '{}'::text[]
         end as group_names,
         m.updated_at,
         coalesce(cur.names is not null or cur.solo, false) as is_current
    from members m
   cross join today t
    left join lateral (
      select array_agg(x.gname order by x.rank, x.joined nulls last, x.gname) filter (where x.gname is not null) as names,
             bool_or(x.gid is null) as solo
        from (
          select g."id" as gid,
                 g.name as gname,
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
   where nullif(btrim(m.photo_url), '') is not null
   order by m."id";
$$;

revoke all on function public.get_sukigao_candidates() from public, anon, authenticated;
grant execute on function public.get_sukigao_candidates() to anon, authenticated;
