-- SQL tests for migration 127 (reviewed_at from the database clock, IDOL-400).
-- One transaction, rolled back. Run with scripts/test-proposal-notices-sql.sh.

begin;

create or replace function pg_temp.assert_eq(p_actual anyelement, p_expected anyelement, p_label text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception '%: expected %, got %', p_label, p_expected, p_actual;
  end if;
end $$;

insert into proposals (id, table_name, operation, submitter_id, submitter_name, status) values
  ('00000000-0000-0000-0000-0000000b0001', 'groups',  'INSERT', '00000000-0000-0000-0000-00000000a001', 'fan', 'pending'),
  ('00000000-0000-0000-0000-0000000b0002', 'members', 'UPDATE', '00000000-0000-0000-0000-00000000a001', 'fan', 'pending'),
  ('00000000-0000-0000-0000-0000000b0003', 'members', 'UPDATE', '00000000-0000-0000-0000-00000000a001', 'fan', 'pending');

-- A reviewer browser an hour slow / an hour fast: the database clock wins.
update proposals set status = 'rejected', reviewed_at = now() - interval '1 hour'
 where id = '00000000-0000-0000-0000-0000000b0001';
update proposals set status = 'approved', reviewed_at = now() + interval '1 hour'
 where id = '00000000-0000-0000-0000-0000000b0002';

do $$ begin
  perform pg_temp.assert_eq((select reviewed_at from proposals where id = '00000000-0000-0000-0000-0000000b0001'), now(), 'rejected stamped with now()');
  perform pg_temp.assert_eq((select reviewed_at from proposals where id = '00000000-0000-0000-0000-0000000b0002'), now(), 'approved stamped with now()');
end $$;

-- An update that does not change status keeps reviewed_at as given (e.g. a later note edit).
update proposals set reviewer_note = 'edited', reviewed_at = timestamptz '2026-01-01'
 where id = '00000000-0000-0000-0000-0000000b0002';
-- Staying pending stamps nothing.
update proposals set reviewer_note = 'still looking' where id = '00000000-0000-0000-0000-0000000b0003';

do $$ begin
  perform pg_temp.assert_eq((select reviewed_at from proposals where id = '00000000-0000-0000-0000-0000000b0002'), timestamptz '2026-01-01', 'same-status update untouched');
  perform pg_temp.assert_eq((select reviewed_at from proposals where id = '00000000-0000-0000-0000-0000000b0003'), null::timestamptz, 'pending untouched');
end $$;

\echo 'proposals reviewed_at SQL tests passed'
rollback;
