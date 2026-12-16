-- Trainer sets for three more subjects (brief TRAIN-1-learn-from-mistake,
-- decision #17): the check on task_sets.subject also allows 'anglu' (Anglų
-- kalba), 'visuomene' (Visuomeninis ugdymas) and 'gamta' (Gamtos mokslai).
-- Nothing else changes: the three existing values stay, no other subject is
-- allowed, no row is touched, and no function changes (weekly_stats has no
-- subject; week_status hands the code through and the pages name it).
-- See SPEC.md §4.
-- Safe to run twice.
--
-- The old check was written inline in `create table`, so its name is the one
-- Postgres chose. Every check on task_sets that mentions `subject` is dropped
-- and the one named check below is added in its place.

begin;

do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.task_sets'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%subject%'
  loop
    execute format('alter table public.task_sets drop constraint %I', c.conname);
  end loop;
end;
$$;

alter table public.task_sets
  add constraint task_sets_subject_check
  check (subject in ('matematika', 'lietuviu', 'pratimai', 'anglu', 'visuomene', 'gamta'));

commit;
