-- The trainer through the signed-in device, step 2 of 2 (decision #22, brief
-- SEC-1): the public key keeps only the functions that take a device token or
-- a code. Applied on its own, after 2026-12-21-trainer-1-device.sql and after
-- the pages that use its functions are live. Safe to run twice.
--
-- Nothing is dropped: the trainer_* functions call weekly_stats, week_status,
-- chest_ready and open_chest inside, as their owner.

drop policy if exists "anon can read near-term task_sets" on task_sets;
drop policy if exists "anon can insert results" on results;
drop policy if exists "anon can read progress" on progress;

-- A table-level revoke takes the column-level insert grants with it.
revoke select on task_sets, progress from anon;
revoke insert on results from anon;

revoke execute on function record_progress(uuid), add_stars(uuid, int),
  chest_ready(uuid), open_chest(uuid, int), weekly_stats(text), week_status(text)
  from public, anon, authenticated;
