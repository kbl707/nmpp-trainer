-- Plan page, thirteenth shape (decisions #18, #19, brief TEST-2-parents-result):
-- the results of the practice tests on the parents' overview.
-- Runs after supabase/migrations/2026-12-17-plan-12-week-left.sql. See SPEC.md §14.
-- Safe to run twice.
--
-- New: plan_tests(p_token, p_learner), for the page (anon), behind the device
-- token like plan_overview. No table change; nothing else changes. results
-- stays unreadable with the anon key: this function is the only way the page
-- sees a test's answers.
--
-- A test is a task_sets row whose first item has "type": "test_start" (brief
-- TEST-1-test-mode); a finished test is one with a results row
-- interrupted = false, and the first such row counts (the same set done twice:
-- the first finished result).
--
-- Returns {"error":"auth"} for a bad or revoked token, else
--   {"tests": [{set_id, day, subject, title, items, answers,
--               duration_seconds, submitted_at}]}
-- of the learner, newest day first (then the newest result), at most 8; an
-- empty list when there is none.
create or replace function plan_tests(p_token text, p_learner text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;
  return jsonb_build_object('tests', coalesce((
    select jsonb_agg(jsonb_build_object(
      'set_id', f.set_id, 'day', f.day, 'subject', f.subject, 'title', f.title,
      'items', f.items, 'answers', f.answers,
      'duration_seconds', f.duration_seconds, 'submitted_at', f.submitted_at)
      order by f.day desc, f.submitted_at desc, f.set_id)
    from (
      select * from (
        select distinct on (t.id)
               t.id as set_id, t.scheduled_date as day, t.subject, t.title, t.items,
               r.answers, r.duration_seconds, r.submitted_at
        from task_sets t
        join results r on r.task_set_id = t.id
        where t.learner = p_learner
          and r.interrupted = false
          and jsonb_typeof(t.items) = 'array'
          and t.items -> 0 ->> 'type' = 'test_start'
        order by t.id, r.submitted_at, r.id
      ) first_done
      order by day desc, submitted_at desc, set_id
      limit 8
    ) f), '[]'::jsonb));
end;
$$;

-- Who may call what -----------------------------------------------------------
revoke execute on function plan_tests(text, text) from public, anon, authenticated;
grant execute on function plan_tests(text, text) to anon;
