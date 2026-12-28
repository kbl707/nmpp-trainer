-- Plan page, fifteenth shape (decision #18, brief PROGRESS-4-practice-days):
-- the practice sets of each day, and what went wrong in them, on the parents'
-- overview.
-- Runs after supabase/migrations/2026-12-21-plan-14-put-off.sql. See SPEC.md §14.4.
-- Safe to run twice.
--
-- New: plan_practice(p_token, p_learner, p_day), for the page (anon), behind
-- the device token like plan_tests. No table change; nothing else changes.
-- results stays unreadable with the anon key.
--
-- A practice set is a task_sets row whose first item is not "test_start"
-- (those are plan_tests' own); a finished one has a results row
-- interrupted = false, and the first such row counts.
--
-- Returns {"error":"auth"} for a bad or revoked token, else
--   {"sets": [{set_id, day, subject, title, items, answers, correct_count,
--              total_autochecked, duration_seconds, submitted_at}],
--    "older": true|false}
-- sets: the learner's finished ones scheduled from p_day - 6 to p_day, newest
-- day first (then the newest result), at most 40. Each answer is cut down to
-- item_id, answer, first_answer, attempts, correct, seconds and stars (a key it
-- does not have stays absent). older: is there a finished one before p_day - 6.
create or replace function plan_practice(p_token text, p_learner text, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;
  return jsonb_build_object(
    'sets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'set_id', f.set_id, 'day', f.day, 'subject', f.subject, 'title', f.title,
        'items', f.items,
        'answers', coalesce((
          select jsonb_agg((
            select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb)
            from jsonb_each(case when jsonb_typeof(a.value) = 'object' then a.value else '{}'::jsonb end) k
            where k.key in ('item_id', 'answer', 'first_answer', 'attempts', 'correct', 'seconds', 'stars')
          ) order by a.ordinality)
          from jsonb_array_elements(
            case when jsonb_typeof(f.answers) = 'array' then f.answers else '[]'::jsonb end
          ) with ordinality a
        ), '[]'::jsonb),
        'correct_count', f.correct_count, 'total_autochecked', f.total_autochecked,
        'duration_seconds', f.duration_seconds, 'submitted_at', f.submitted_at)
        order by f.day desc, f.submitted_at desc, f.set_id)
      from (
        select * from (
          select distinct on (t.id)
                 t.id as set_id, t.scheduled_date as day, t.subject, t.title, t.items,
                 r.answers, r.correct_count, r.total_autochecked, r.duration_seconds, r.submitted_at
          from task_sets t
          join results r on r.task_set_id = t.id
          where t.learner = p_learner
            and t.scheduled_date between p_day - 6 and p_day
            and r.interrupted = false
            and t.items -> 0 ->> 'type' is distinct from 'test_start'
          order by t.id, r.submitted_at, r.id
        ) first_done
        order by day desc, submitted_at desc, set_id
        limit 40
      ) f), '[]'::jsonb),
    'older', exists (
      select 1
      from task_sets t
      join results r on r.task_set_id = t.id
      where t.learner = p_learner
        and t.scheduled_date < p_day - 6
        and r.interrupted = false
        and t.items -> 0 ->> 'type' is distinct from 'test_start'));
end;
$$;

-- Who may call what -----------------------------------------------------------
revoke execute on function plan_practice(text, text, date) from public, anon, authenticated;
grant execute on function plan_practice(text, text, date) to anon;
