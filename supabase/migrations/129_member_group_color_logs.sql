-- Migration 129: public read of a member's per-group colour changes, for the member page edit history.
--
-- NOT APPLIED. Paste into the Supabase SQL Editor (one run; safe to re-run).
--
-- member_group_colors (migration 128) is audited by log_changes() into audit_log, which only staff can read,
-- and proposals do not accept the table, so the public 「編輯紀錄」 panel could not show these changes. This
-- SECURITY DEFINER function returns only the colour fields of one member's member_group_colors audit rows:
-- never the editor (user_id / user_email), the row id or any other table. Until it is applied the member
-- page shows its edit history exactly as before.
--
-- Rollback:
--   drop function if exists public.get_member_group_color_logs(uuid);

create or replace function public.get_member_group_color_logs(p_member_id uuid)
returns table (
  operation      text,
  group_id       uuid,
  color          text,
  color_name     text,
  old_color      text,
  old_color_name text,
  created_at     timestamptz
)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select a.operation,
         coalesce(a.new_data ->> 'group_id', a.old_data ->> 'group_id')::uuid,
         a.new_data ->> 'color',
         a.new_data ->> 'color_name',
         a.old_data ->> 'color',
         a.old_data ->> 'color_name',
         a.created_at
    from public.audit_log a
   where a.table_name = 'member_group_colors'
     and coalesce(a.new_data ->> 'member_id', a.old_data ->> 'member_id') = p_member_id::text
   order by a.created_at desc;
$$;

revoke all on function public.get_member_group_color_logs(uuid) from public;
grant execute on function public.get_member_group_color_logs(uuid) to anon, authenticated;
