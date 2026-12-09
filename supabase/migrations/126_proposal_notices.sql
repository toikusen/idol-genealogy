-- Migration 126: tell signed-in contributors when their proposals were reviewed (IDOL-400).
--
-- No notification table: the review result already lives on proposals
-- (status / reviewed_at / reviewer_note). Each user only needs one "seen up to"
-- timestamp; unread = own proposals approved or rejected after it.
--
-- * Admin direct edits are logged as approved proposals with
--   submitter_id = reviewed_by = the admin (migration 072); those never count.
-- * Everyone who already has an account starts at the moment this migration
--   runs, so years of past approvals do not show up as unread. Accounts created
--   later have no row: every review of theirs is newer than launch anyway.
-- * The table has no policies: signed-in users reach it only through the two
--   RPCs below, anon reaches nothing. Re-running this file changes nothing.

create table if not exists public.proposal_notice_seen (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now()
);

alter table public.proposal_notice_seen enable row level security;
revoke all on public.proposal_notice_seen from anon, authenticated;

insert into public.proposal_notice_seen (user_id, seen_at)
select id, now() from auth.users
on conflict (user_id) do nothing;

-- Unread review results for the calling user (0 for anon callers that slip through).
create or replace function public.get_proposal_notice_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
    from proposals p
   where auth.uid() is not null
     and p.submitter_id = auth.uid()
     and p.status in ('approved', 'rejected')
     and p.reviewed_by is distinct from p.submitter_id
     and p.reviewed_at > coalesce(
       (select s.seen_at from proposal_notice_seen s where s.user_id = auth.uid()),
       '-infinity'::timestamptz
     );
$$;

-- Marks everything seen. Returns the previous seen_at (null = never seen) so the
-- caller can still highlight what was new on this visit.
create or replace function public.mark_proposal_notices_seen()
returns timestamptz
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prev timestamptz;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select seen_at into v_prev from proposal_notice_seen where user_id = v_uid;
  insert into proposal_notice_seen (user_id, seen_at) values (v_uid, now())
  on conflict (user_id) do update set seen_at = excluded.seen_at;
  return v_prev;
end;
$$;

revoke all on function public.get_proposal_notice_count() from public, anon;
revoke all on function public.mark_proposal_notices_seen() from public, anon;
grant execute on function public.get_proposal_notice_count() to authenticated;
grant execute on function public.mark_proposal_notices_seen() to authenticated;
