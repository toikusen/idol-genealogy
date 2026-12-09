-- SQL tests for migration 128 (member_group_colors + invalid colour fix).
-- One transaction, rolled back. Run with scripts/test-member-group-colors-sql.sh.

begin;

create or replace function pg_temp.assert_eq(p_actual anyelement, p_expected anyelement, p_label text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception '%: expected %, got %', p_label, p_expected, p_actual;
  end if;
end $$;

-- Data fix: named colours mapped, whitespace trimmed; valid, empty and unknown values untouched.
do $$ begin
  perform pg_temp.assert_eq((select color from members where name = 'rira'),  '#e53935', 'red mapped');
  perform pg_temp.assert_eq((select color from members where name = 'koha'),  '#f6d32d', 'yellow mapped');
  perform pg_temp.assert_eq((select color from members where name = 'miria'), '#9175c0', 'trailing space trimmed');
  perform pg_temp.assert_eq((select color from members where name = 'upper'), '#D05253', 'valid hex untouched');
  perform pg_temp.assert_eq((select color from members where name = 'empty'), null::text, 'null untouched');
  perform pg_temp.assert_eq((select color from members where name = 'odd'),   'sparkly', 'unknown name untouched');
  perform pg_temp.assert_eq((select color_name from members where name = 'rira'), '神秘紅', 'colour name kept');
  -- Backup holds the original values, even after the second run.
  perform pg_temp.assert_eq((select count(*)::int from member_color_backup_128), 3, 'three rows backed up');
  perform pg_temp.assert_eq((select b.color from member_color_backup_128 b join members m on m.id = b.member_id where m.name = 'miria'), '#9175c0 ', 'backup keeps raw value');
  perform pg_temp.assert_eq((select b.color from member_color_backup_128 b join members m on m.id = b.member_id where m.name = 'rira'), 'red', 'backup keeps named value');
end $$;

-- CHECK: lowercase #rrggbb only.
do $$ begin
  begin
    insert into member_group_colors (member_id, group_id, color) values
      ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '#ABCDEF');
    raise exception 'uppercase accepted';
  exception when check_violation then null;
  end;
  begin
    insert into member_group_colors (member_id, group_id, color) values
      ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'red');
    raise exception 'named colour accepted';
  exception when check_violation then null;
  end;
end $$;

-- RLS: anon reads but cannot write; an editor writes, deletes, and every write is audited.
set local role anon;
do $$ begin
  begin
    insert into member_group_colors (member_id, group_id, color) values
      ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '#123456');
    raise exception 'anon insert accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- A signed-in user without a staff role cannot write either.
select set_config('request.jwt.claim.email', 'fan@example.com', true);
set local role authenticated;
do $$ begin
  begin
    insert into member_group_colors (member_id, group_id, color) values
      ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '#123456');
    raise exception 'non-staff insert accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select set_config('request.jwt.claim.email', 'ed@example.com', true);
set local role authenticated;
insert into member_group_colors (member_id, group_id, color, color_name) values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '#123456', '藍');
update member_group_colors set color = '#654321' where member_id = '00000000-0000-0000-0000-000000000001';
reset role;
set local role anon;
do $$ begin
  perform pg_temp.assert_eq((select color from member_group_colors), '#654321', 'anon reads the override');
end $$;
reset role;
set local role authenticated;
delete from member_group_colors where member_id = '00000000-0000-0000-0000-000000000001';
reset role;

do $$ begin
  perform pg_temp.assert_eq((select count(*)::int from member_group_colors), 0, 'editor deleted');
  perform pg_temp.assert_eq((select string_agg(operation, ',' order by operation) from audit_log where table_name = 'member_group_colors'),
    'DELETE,INSERT,UPDATE', 'all writes audited');
end $$;

-- Cascade: deleting the member removes their overrides.
insert into member_group_colors (member_id, group_id, color) values
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', '#111111');
delete from members where id = '00000000-0000-0000-0000-000000000002';
do $$ begin
  perform pg_temp.assert_eq((select count(*)::int from member_group_colors), 0, 'cascade on member delete');
end $$;

\echo 'member_group_colors SQL tests passed'
rollback;
