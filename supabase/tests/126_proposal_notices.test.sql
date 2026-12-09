-- SQL tests for migration 126 (投稿審核通知, IDOL-400).
--
-- One transaction, rolled back. Run with scripts/test-proposal-notices-sql.sh
-- (throwaway local Postgres); any failed assertion raises and aborts the run.
--
-- now() is frozen for the whole transaction and is later than the migration's
-- backfill, so "reviewed at now()" is after launch and "now() - 10 days" before.

begin;

-- a001 existed before the migration (backfilled); a002 signs up afterwards.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000a002'),
  ('00000000-0000-0000-0000-00000000ad01');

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

create or replace function pg_temp.assert_eq(p_actual anyelement, p_expected anyelement, p_label text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception '%: expected %, got %', p_label, p_expected, p_actual;
  end if;
end $$;

do $$ begin
  perform pg_temp.assert_eq(
    (select count(*)::int from proposal_notice_seen where user_id = '00000000-0000-0000-0000-00000000a001'), 1,
    'existing account backfilled');
  perform pg_temp.assert_eq(
    (select count(*)::int from proposal_notice_seen where user_id = '00000000-0000-0000-0000-00000000a002'), 0,
    'later account has no row');
end $$;

-- a001: one counted rejection, one counted approval (reviewer unknown), and
-- noise that must not count.
insert into proposals (table_name, operation, submitter_id, submitter_name, status, reviewer_note, reviewed_at, reviewed_by) values
  ('groups',  'INSERT', '00000000-0000-0000-0000-00000000a001', 'fan', 'rejected', '只收台灣', now(), '00000000-0000-0000-0000-00000000ad01'),
  ('members', 'UPDATE', '00000000-0000-0000-0000-00000000a001', 'fan', 'approved', null, now(), null),
  -- reviewed before launch
  ('members', 'UPDATE', '00000000-0000-0000-0000-00000000a001', 'fan', 'approved', null, now() - interval '10 days', '00000000-0000-0000-0000-00000000ad01'),
  -- still pending
  ('members', 'UPDATE', '00000000-0000-0000-0000-00000000a001', 'fan', 'pending', null, null, null),
  -- an admin's own direct edit (migration 072 shape)
  ('members', 'UPDATE', '00000000-0000-0000-0000-00000000ad01', '管理員', 'approved', null, now(), '00000000-0000-0000-0000-00000000ad01'),
  -- anonymous submission
  ('members', 'UPDATE', null, 'guest', 'rejected', null, now(), '00000000-0000-0000-0000-00000000ad01'),
  -- a002, reviewed long ago: still new to a user who has never looked
  ('groups',  'INSERT', '00000000-0000-0000-0000-00000000a002', 'hk', 'rejected', '只收台灣', now() - interval '10 days', '00000000-0000-0000-0000-00000000ad01');

-- ── anon can call neither RPC nor read the table ────────────────────────────
set local role anon;
select pg_temp.expect_error('select get_proposal_notice_count()', 'anon count', '42501');
select pg_temp.expect_error('select mark_proposal_notices_seen()', 'anon mark', '42501');
select pg_temp.expect_error('select * from proposal_notice_seen', 'anon table read', '42501');
reset role;

-- ── signed in: a001 ────────────────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000a001';
select pg_temp.expect_error('select * from proposal_notice_seen', 'direct table read', '42501');
select pg_temp.expect_error('delete from proposal_notice_seen', 'direct table write', '42501');

do $$ begin
  perform pg_temp.assert_eq(get_proposal_notice_count(), 2, 'a001 unread before seeing');
  perform pg_temp.assert_eq(mark_proposal_notices_seen() is not null, true, 'a001 previous seen_at returned');
  perform pg_temp.assert_eq(get_proposal_notice_count(), 0, 'a001 unread after seeing');
end $$;

-- ── signed in: admin sees nothing for their own direct edit ─────────────────
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad01';
do $$ begin
  perform pg_temp.assert_eq(get_proposal_notice_count(), 0, 'admin direct edit ignored');
end $$;

-- ── signed in: a002 (no row yet) ────────────────────────────────────────────
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000a002';
do $$ begin
  perform pg_temp.assert_eq(get_proposal_notice_count(), 1, 'a002 sees its rejection');
  perform pg_temp.assert_eq(mark_proposal_notices_seen(), null::timestamptz, 'a002 had never seen');
  perform pg_temp.assert_eq(get_proposal_notice_count(), 0, 'a002 after seeing');
end $$;

reset role;
do $$ begin
  perform pg_temp.assert_eq(
    (select count(*)::int from proposal_notice_seen where user_id = '00000000-0000-0000-0000-00000000a002'), 1,
    'mark created a002 row');
end $$;

\echo 'proposal notices SQL tests passed'
rollback;
