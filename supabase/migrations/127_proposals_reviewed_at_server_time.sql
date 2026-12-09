-- Migration 127: stamp proposals.reviewed_at with the database clock (IDOL-400 follow-up).
--
-- The admin review page sends reviewed_at from the reviewer's browser, while
-- migration 126 compares it with proposal_notice_seen.seen_at = the database's
-- now(). A reviewer clock running slow would hide a result from the bell; one
-- running fast would keep the bell lit after the contributor has looked.
-- Whenever an UPDATE moves a proposal into approved / rejected, the trigger
-- overwrites reviewed_at with now(); other updates leave it alone.

create or replace function public.proposals_stamp_reviewed_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    new.reviewed_at := now();
  end if;
  return new;
end;
$$;

revoke all on function public.proposals_stamp_reviewed_at() from public, anon, authenticated;

drop trigger if exists proposals_stamp_reviewed_at on public.proposals;
create trigger proposals_stamp_reviewed_at
  before update on public.proposals
  for each row
  execute function public.proposals_stamp_reviewed_at();
