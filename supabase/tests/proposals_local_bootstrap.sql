-- Minimal stand-in for production's proposals table (created by hand in the
-- dashboard, never in a migration), for running 125_proposal_notices.test.sql
-- on a throwaway local Postgres (scripts/test-proposal-notices-sql.sh).
-- Load after sukigao_local_bootstrap.sql. NOT a migration.

create table if not exists public.proposals (
  id             uuid primary key default gen_random_uuid(),
  table_name     text not null,
  operation      text not null,
  proposed_data  jsonb not null default '{}'::jsonb,
  submitter_id   uuid references auth.users(id),
  submitter_name text not null,
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewer_note  text,
  created_at     timestamptz not null default now(),
  reviewed_at    timestamptz,
  reviewed_by    uuid
);
alter table public.proposals enable row level security;

-- An account that exists before migration 125 runs (gets a seen_at backfill).
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000a001')
on conflict do nothing;
