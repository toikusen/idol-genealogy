-- SQL tests for migration 129 (get_member_group_color_logs). Runs after 128's test data is gone.
-- One transaction, rolled back. Run with scripts/test-member-group-colors-sql.sh.

begin;

create or replace function pg_temp.assert_eq(p_actual anyelement, p_expected anyelement, p_label text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception '%: expected %, got %', p_label, p_expected, p_actual;
  end if;
end $$;

insert into members (id, name) values ('00000000-0000-0000-0000-000000000009', 'other');
select set_config('request.jwt.claim.email', 'ed@example.com', true);
set local role authenticated;
insert into member_group_colors (member_id, group_id, color, color_name) values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '#123456', '藍'),
  ('00000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000a1', '#999999', null);
update member_group_colors set color = '#654321', color_name = '深藍' where member_id = '00000000-0000-0000-0000-000000000001';
delete from member_group_colors where member_id = '00000000-0000-0000-0000-000000000001';
reset role;

-- revert_audit_log() (migration 044) restoring that DELETE writes operation INSERT, new_data null, row in old_data.
insert into audit_log (table_name, record_id, operation, old_data, new_data, created_at)
select table_name, record_id, 'INSERT', old_data, null, now() + interval '1 minute'
  from audit_log
 where table_name = 'member_group_colors' and operation = 'DELETE';

-- anon reads only this member's rows, with colours before and after, and nothing about the editor.
set local role anon;
do $$
declare r record;
begin
  perform pg_temp.assert_eq((select count(*)::int from get_member_group_color_logs('00000000-0000-0000-0000-000000000001')), 4, 'four changes for the member');
  select * into r from get_member_group_color_logs('00000000-0000-0000-0000-000000000001') where operation = 'UPDATE';
  perform pg_temp.assert_eq(r.group_id, '00000000-0000-0000-0000-0000000000a1'::uuid, 'update group');
  perform pg_temp.assert_eq(r.old_color || '>' || r.color, '#123456>#654321', 'update colours');
  perform pg_temp.assert_eq(r.old_color_name || '>' || r.color_name, '藍>深藍', 'update names');
  select * into r from get_member_group_color_logs('00000000-0000-0000-0000-000000000001') where operation = 'DELETE';
  perform pg_temp.assert_eq(r.group_id, '00000000-0000-0000-0000-0000000000a1'::uuid, 'delete keeps group from old row');
  perform pg_temp.assert_eq(r.color, null::text, 'delete has no new colour');
  perform pg_temp.assert_eq(r.old_color, '#654321', 'delete shows removed colour');
  select * into r from get_member_group_color_logs('00000000-0000-0000-0000-000000000001') limit 1;
  perform pg_temp.assert_eq(r.operation, 'INSERT', 'restore is the newest change');
  perform pg_temp.assert_eq(r.group_id, '00000000-0000-0000-0000-0000000000a1'::uuid, 'restore group');
  perform pg_temp.assert_eq(r.color || ' ' || r.color_name, '#654321 深藍', 'restore reads the colour from old_data');
  perform pg_temp.assert_eq(r.old_color, null::text, 'restore has no previous colour');
  perform pg_temp.assert_eq((select count(*)::int from get_member_group_color_logs('00000000-0000-0000-0000-000000000009')), 1, 'other member separate');
  -- audit_log itself stays closed to anon.
  begin
    perform 1 from audit_log;
    raise exception 'anon read audit_log';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$ begin
  perform pg_temp.assert_eq(has_function_privilege('public', 'get_member_group_color_logs(uuid)', 'execute'), false, 'PUBLIC revoked');
  perform pg_temp.assert_eq(has_function_privilege('anon', 'get_member_group_color_logs(uuid)', 'execute'), true, 'anon granted');
end $$;

-- The member lookup can use the partial index (same expression as the function's where clause).
do $$
declare line text; plan text := '';
begin
  set local enable_seqscan = off;
  for line in execute $q$explain select * from audit_log a
     where a.table_name = 'member_group_colors'
       and coalesce(a.new_data ->> 'member_id', a.old_data ->> 'member_id') = '00000000-0000-0000-0000-000000000001'$q$
  loop plan := plan || line || E'\n'; end loop;
  -- An Index Cond on the coalesce() expression: a full scan of the partial index alone would not prove it matches.
  if plan not like '%audit_log_member_group_colors_member_idx%' or plan not like '%Index Cond: (COALESCE(%' then
    raise exception 'partial index not used: %', plan;
  end if;
  perform pg_temp.assert_eq((select proconfig from pg_proc where proname = 'get_member_group_color_logs'),
    array['search_path=pg_catalog, public, pg_temp'], 'search_path pinned with pg_temp last');
end $$;

\echo 'get_member_group_color_logs SQL tests passed'
rollback;
