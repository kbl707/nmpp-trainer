-- Plan page, tenth shape (brief UNIFY-3-old-work-bonus, fix A of
-- UNIFY-0-trainer-into-plan): today's work earns the day; old work is a bonus.
-- The page no longer puts an old task on the day's path; the end screen offers
-- old work, and every old task finished earns c_old more stars, counted here.
-- Runs after supabase/migrations/2026-12-15-plan-9-trainer-done.sql. See SPEC.md §14.4.
-- Safe to run twice.
--
-- plan_day: one more constant beside the day bonus, c_old (the old-work
-- bonus, 5; the only place it is set), and in `stars`:
--   old_bonus: c_old;
--   week:      also c_old for every lesson in old_done (the learner's `later`
--              lessons with at least one step, none open, whose latest
--              ticked_at or approved_at falls in the week of p_day);
--   today:     also c_old for every lesson in old_done whose card sits on p_day.
-- The bonus is counted, not stored: a step handed back or opened again takes
-- its lesson out of old_done and the bonus goes with it. old_done itself, every
-- other key, the order of the list, security definer, the search_path and the
-- grants are as in 2026-12-06-plan-4-uploads.sql.
--
-- No table change. No change of plan_day_sync, plan_day_held, bonus_day (the
-- day's ten held for work handed back), plan_tick, plan_put_day or the
-- trigger plan_trainer_done.

-- plan_day: as in 2026-12-06-plan-4-uploads.sql, with the old-work bonus (above).
create or replace function plan_day(p_token text, p_learner text, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_bonus constant int := 10; -- the day bonus: the only place it is set
  c_old constant int := 5;    -- the old-work bonus: the only place it is set
  v_mon date := date_trunc('week', p_day)::date;
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  return (
    with day_lessons as (
      select l.* from plan_lessons l
      where l.learner = p_learner and l.day = p_day
    ),
    day_steps as (
      select s.* from plan_steps s join day_lessons l on l.id = s.lesson_id
    ),
    week_steps as (
      select s.* from plan_steps s join plan_lessons l on l.id = s.lesson_id
      where l.learner = p_learner and l.day between v_mon and v_mon + 6
    ),
    passed as (
      select d.day from plan_days d
      where d.learner = p_learner and d.day between v_mon and v_mon + 6
        and not plan_day_held(p_learner, d.day)
    ),
    old_done as (
      select l.id
      from plan_lessons l join plan_steps s on s.lesson_id = l.id
      where l.learner = p_learner and l.lane = 'later'
      group by l.id
      having count(*) filter (where s.state = 'open') = 0
         and greatest(max(s.ticked_at), max(s.approved_at))::date between v_mon and v_mon + 6
    )
    select jsonb_build_object(
      'learner', p_learner,
      'day', p_day,
      'lessons', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'subject', l.subject, 'kind', l.kind,
          'lesson_no', l.lesson_no, 'title', l.title, 'note', l.note,
          'hand_in', l.hand_in, 'source', l.source,
          'lane', l.lane, 'minutes', l.minutes,
          'steps', coalesce((
            select jsonb_agg(plan_step_json(s) order by s.sort, s.step_key)
            from plan_steps s where s.lesson_id = l.id), '[]'::jsonb),
          'links', coalesce((
            select jsonb_agg(jsonb_build_object(
              'label', k.label, 'url', k.url, 'kind', k.kind) order by k.sort, k.url)
            from plan_links k where k.lesson_id = l.id), '[]'::jsonb)
        ) order by l.sort, l.subject, l.ext_key)
        from day_lessons l), '[]'::jsonb),
      'progress', jsonb_build_object(
        'done', (select count(*) from day_steps where state in ('approved','auto_done')),
        'total', (select count(*) from day_steps)),
      'waiting', (select count(*) from day_steps where state = 'ticked'),
      'updated_at', (select max(updated_at) from day_lessons),
      'stars', jsonb_build_object(
        'today', (select coalesce(sum(points), 0) from day_steps where state <> 'open')
                 + case when exists (select 1 from passed where day = p_day) then c_bonus else 0 end
                 + c_old * (select count(*) from old_done o join day_lessons l on l.id = o.id),
        'week', (select coalesce(sum(points), 0) from week_steps where state <> 'open')
                + c_bonus * (select count(*) from passed)
                + c_old * (select count(*) from old_done),
        'waiting_week', (select coalesce(sum(points), 0) from week_steps where state = 'ticked'),
        'day_bonus', c_bonus,
        'old_bonus', c_old,
        'passed', exists (select 1 from passed where day = p_day),
        'passed_days', coalesce((select jsonb_agg(day order by day) from passed), '[]'::jsonb),
        'old_week', (select count(*) from old_done)),
      'uploads', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', u.id, 'subject', u.subject, 'kind', u.kind, 'title', u.title,
          'where', u.hand_in->>'where', 'due', u.hand_in->>'due',
          'lane', u.lane, 'day', u.day)
          order by u.hand_in->>'due' nulls last, u.day, u.sort, u.ext_key)
        from plan_lessons u
        where u.learner = p_learner and u.day >= p_day
          and u.hand_in->>'state' = 'open'
          -- still work to upload: a step open or ticked, or no step at all
          and (not exists (select 1 from plan_steps s where s.lesson_id = u.id)
               or exists (select 1 from plan_steps s
                          where s.lesson_id = u.id and s.state in ('open', 'ticked')))),
        '[]'::jsonb)
    )
  );
end;
$$;

-- Who may call what -----------------------------------------------------------
-- create or replace keeps the grants; said again here, as in
-- 2026-12-06-plan-4-uploads.sql, so this file is enough on its own.
revoke execute on function plan_day(text, text, date) from public, anon, authenticated;
grant execute on function plan_day(text, text, date) to anon;
