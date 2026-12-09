-- SQL tests for migration 125 (IDOL-399): primary group first in get_sukigao_candidates().
-- One transaction, rolled back. Run by scripts/test-sukigao-sql.sh.
begin;

insert into groups (id, name, disbanded_at) values
  ('00000000-0000-0000-0000-0000000001a1', 'AA support', null),
  ('00000000-0000-0000-0000-0000000001a2', 'ZZ main', null),
  ('00000000-0000-0000-0000-0000000001a3', 'MM concurrent', null);

do $$
declare
  v uuid;
begin
  -- Main group sorts last by name, the support stint first: the main group must still lead.
  insert into members (name, photo_url) values ('p_support', 'https://x/p.jpg') returning id into v;
  insert into history (member_id, group_id, status, joined_at) values
    (v, '00000000-0000-0000-0000-0000000001a1', 'support', date '2026-06-05'),
    (v, '00000000-0000-0000-0000-0000000001a2', 'active',  date '2024-10-19');
  if (select group_names from get_sukigao_candidates() where id = v) <> array['ZZ main', 'AA support'] then
    raise exception '125: support must follow the main group, got %', (select group_names from get_sukigao_candidates() where id = v);
  end if;

  -- active > concurrent > support, whatever the join dates.
  insert into members (name, photo_url) values ('p_three', 'https://x/p.jpg') returning id into v;
  insert into history (member_id, group_id, status, joined_at) values
    (v, '00000000-0000-0000-0000-0000000001a1', 'support',    date '2020-01-01'),
    (v, '00000000-0000-0000-0000-0000000001a3', 'concurrent', date '2021-01-01'),
    (v, '00000000-0000-0000-0000-0000000001a2', 'trainee',    date '2025-01-01'),
    (v, '00000000-0000-0000-0000-0000000001a2', 'active',     date '2026-01-01');
  if (select group_names from get_sukigao_candidates() where id = v) <> array['ZZ main', 'MM concurrent', 'AA support'] then
    raise exception '125: expected main, concurrent, support, got %', (select group_names from get_sukigao_candidates() where id = v);
  end if;

  -- Two regular memberships: the earlier one leads.
  insert into members (name, photo_url) values ('p_two_active', 'https://x/p.jpg') returning id into v;
  insert into history (member_id, group_id, status, joined_at) values
    (v, '00000000-0000-0000-0000-0000000001a1', 'active', date '2026-01-01'),
    (v, '00000000-0000-0000-0000-0000000001a2', 'active', date '2024-01-01');
  if (select group_names from get_sukigao_candidates() where id = v) <> array['ZZ main', 'AA support'] then
    raise exception '125: earlier membership must lead, got %', (select group_names from get_sukigao_candidates() where id = v);
  end if;

  raise notice 'ok: 125 primary group first';
end $$;

rollback;
