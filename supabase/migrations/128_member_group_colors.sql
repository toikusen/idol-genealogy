-- Migration 128: per-group member colour exceptions + fix 5 invalid member colours.
--
-- NOT APPLIED. Paste into the Supabase SQL Editor (one run; safe to re-run).
--
-- members.color / color_name keep meaning "primary representative colour" and every screen keeps reading
-- them. member_group_colors holds only the exceptions: a member whose colour in one group differs from
-- the primary one (a concurrent group, solo + group). Only the card pack of that group reads it, as
-- coalesce(override, members.color). No rows are inserted here: the owner confirms them per member.
--
-- log_changes() (migration 044) and revert_audit_log() key on an `id` column, so the table carries one
-- next to the (member_id, group_id) primary key.
--
-- Rollback: see the PR description (drop table member_group_colors; restore members from
-- member_color_backup_128; drop table member_color_backup_128).

-- ── 1. Exceptions table ─────────────────────────────────────────────────────────
create table if not exists public.member_group_colors (
  id         uuid not null default gen_random_uuid() unique,
  member_id  uuid not null references public.members(id) on delete cascade,
  group_id   uuid not null references public.groups(id) on delete cascade,
  color      text not null check (color ~ '^#[0-9a-f]{6}$'),
  color_name text,
  primary key (member_id, group_id)
);

alter table public.member_group_colors enable row level security;

-- Same as members: anyone reads; editors and admins write (is_staff(), migration 045). Unlike members, editors may also delete:
-- removing an exception only falls back to the primary colour, and the audit log can restore it.
drop policy if exists "anyone can read member_group_colors" on public.member_group_colors;
create policy "anyone can read member_group_colors" on public.member_group_colors
  for select using (true);

drop policy if exists "staff can write member_group_colors" on public.member_group_colors;
create policy "staff can write member_group_colors" on public.member_group_colors
  for all using (public.is_staff()) with check (public.is_staff());

do $$ begin
  create trigger member_group_colors_audit
    after insert or update or delete on public.member_group_colors
    for each row execute function log_changes();
exception when duplicate_object then null;
end $$;

-- ── 2. Invalid member colours → #rrggbb (owner approved 2026-12-09) ───────────────
-- Colour report §4.F2: 'red', 'yellow', 'purple' ×2, '#9175c0 ' (trailing space). Named colours map with
-- the same table as src/app/core/collection-color.utils.ts. Old values are saved first; re-running finds
-- nothing left to fix and never overwrites the backup.
create table if not exists public.member_color_backup_128 (
  member_id  uuid primary key,
  color      text,
  color_name text,
  saved_at   timestamptz not null default now()
);
alter table public.member_color_backup_128 enable row level security;
revoke all on public.member_color_backup_128 from anon, authenticated;

with fix as (
  select m.id, m.color, m.color_name,
         case lower(btrim(m.color))
           when 'red'    then '#e53935'
           when 'purple' then '#8e44ad'
           when 'yellow' then '#f6d32d'
           when 'blue'   then '#2f6fde'
           when 'green'  then '#2e9e5b'
           when 'pink'   then '#f08bb0'
           when 'orange' then '#f28c28'
           when 'white'  then '#ffffff'
           when 'black'  then '#1a1a1a'
           else case when lower(btrim(m.color)) ~ '^#[0-9a-f]{6}$' then lower(btrim(m.color)) end
         end as fixed
    from public.members m
   where m.color is not null
     and m.color !~* '^#[0-9a-f]{6}$'
), saved as (
  insert into public.member_color_backup_128 (member_id, color, color_name)
  select id, color, color_name from fix where fixed is not null
  on conflict (member_id) do nothing
  returning member_id
)
update public.members m
   set color = fix.fixed
  from fix
 where fix.id = m.id
   and fix.fixed is not null
   and m.id in (select member_id from saved);
