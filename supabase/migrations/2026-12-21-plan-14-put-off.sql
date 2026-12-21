-- Plan page, fourteenth shape (decision #16, third amendment; brief
-- SKIP-2-stars-anyway): a day with a lesson put off still earns its ten.
-- Runs after supabase/migrations/2026-12-18-plan-13-tests.sql. See SPEC.md §14.4.
-- Safe to run twice.
--
-- „Ne šiandien“ on a task of the day is now known to the server: the lesson
-- is put off, and the day's ten count without it. Old work (`lane = 'later'`)
-- stays as it was: put off on the device only.
--
-- plan_lessons.put_off: null, or the date the lesson was put off on. A lesson
-- IS put off when put_off = day. plan_put_day (not changed here) never
-- writes the column: when it moves an unfinished lesson to another day
-- (`day` changes), the lesson stops being put off by itself.
--
-- New:
--   plan_day_counts(learner, day): the two counts of a day (internal);
--   plan_put_off(p_token, p_lesson, p_on): for the page (anon), like plan_tick.
-- Changed:
--   plan_day_sync: counts through plan_day_counts, so the steps of a put-off
--     lesson are left out of both counts. Nothing else changes in it;
--   plan_day: each lesson gets "put_off": true | false. Nothing else changes.
-- No change of plan_put_day, plan_day_held, plan_tick or the grants of the
-- other functions.

-- Tables --------------------------------------------------------------------

alter table plan_lessons add column if not exists put_off date;

-- Internal helpers (not callable with the anon key) ---------------------------

-- plan_day_counts: the two counts plan_day_sync decides a day by, over the
-- steps of the learner's `today` lessons of that day that are not put off
-- (put_off = day):
--   n_total: every such step;
--   n_open:  those that are open, except a step that holds this very day's
--            ten (bonus_day = p_day; see 2026-12-06-plan-3-stars.sql).
-- A day is passed when n_total > 0 and n_open = 0. Stable and on its own, so
-- it can be tested on any day (plan_day_sync writes a row only near today).
create or replace function plan_day_counts(p_learner text, p_day date,
                                           out n_total int, out n_open int)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*)::int,
         (count(*) filter (where s.state = 'open' and s.bonus_day is distinct from p_day))::int
  from plan_steps s join plan_lessons l on l.id = s.lesson_id
  where l.learner = p_learner and l.day = p_day and l.lane = 'today'
    and l.put_off is distinct from l.day;
$$;

-- plan_day_sync: as in 2026-12-06-plan-3-stars.sql, with the counts taken from
-- plan_day_counts (a put-off lesson's steps left out of both). The lock, the
-- yesterday-to-tomorrow window for inserting a row, deleting the row when a
-- counted step is open, and the return value (a row and not held) are as
-- before.
create or replace function plan_day_sync(p_learner text, p_day date)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_total int;
  v_open int;
begin
  -- One caller at a time per (learner, day); see 2026-12-04-plan-2-lanes.sql.
  perform pg_advisory_xact_lock(hashtextextended('plan_day:' || p_learner || ':' || p_day::text, 0));

  select c.n_total, c.n_open into v_total, v_open
  from plan_day_counts(p_learner, p_day) c;

  if v_total > 0 and v_open = 0 then
    if p_day between current_date - 1 and current_date + 1 then
      insert into plan_days (learner, day) values (p_learner, p_day)
      on conflict (learner, day) do nothing;
    end if;
  elsif v_open > 0 then
    delete from plan_days d where d.learner = p_learner and d.day = p_day;
  end if;

  return exists (select 1 from plan_days d where d.learner = p_learner and d.day = p_day)
         and not plan_day_held(p_learner, p_day);
end;
$$;

-- RPCs for the page (anon key) ------------------------------------------------

-- plan_put_off: „Ne šiandien“ on a task of the day (p_on = true) and taking
-- it back (false). Bad or revoked token -> {"error":"auth"}; no such lesson
-- -> {"error":"none"}. Putting off is refused with {"error":"not_allowed"}
-- unless the lesson's lane is `today`, its kind is not `trainer` and its
-- subject is not lietuviu, matematika or anglu (decision #16, second
-- amendment: the server keeps the rule, not only the page); taking back is
-- always allowed. true sets put_off = day, false sets it null; the same value
-- twice changes nothing. Then plan_day_sync of the lesson's learner and day.
-- Returns {"id", "put_off": true | false, "day_passed": plan_day_sync's answer}.
-- updated_at (a reader's last write) is not touched.
create or replace function plan_put_off(p_token text, p_lesson uuid, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_l plan_lessons%rowtype;
  v_on boolean := coalesce(p_on, false);
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  select * into v_l from plan_lessons where id = p_lesson for update;
  if not found then
    return jsonb_build_object('error', 'none');
  end if;

  if v_on and (v_l.lane <> 'today' or v_l.kind = 'trainer'
               or v_l.subject in ('lietuviu', 'matematika', 'anglu')) then
    return jsonb_build_object('error', 'not_allowed');
  end if;

  if v_on and v_l.put_off is distinct from v_l.day then
    update plan_lessons set put_off = day where id = v_l.id returning * into v_l;
  elsif not v_on and v_l.put_off is not null then
    update plan_lessons set put_off = null where id = v_l.id returning * into v_l;
  end if;

  return jsonb_build_object(
    'id', v_l.id,
    'put_off', coalesce(v_l.put_off = v_l.day, false),
    'day_passed', plan_day_sync(v_l.learner, v_l.day));
end;
$$;

-- plan_day: as in 2026-12-15-plan-10-old-bonus.sql, and each lesson gets
-- "put_off": true when its put_off is its day. Every other key is as before;
-- stars.passed follows plan_days as before.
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
          'put_off', coalesce(l.put_off = l.day, false),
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
-- create or replace keeps the grants of the functions that already existed;
-- said again here so this file is enough on its own.
revoke execute on function
  plan_day_counts(text, date), plan_day_sync(text, date),
  plan_put_off(text, uuid, boolean), plan_day(text, text, date)
  from public, anon, authenticated;

grant execute on function plan_put_off(text, uuid, boolean) to anon;
grant execute on function plan_day(text, text, date) to anon;
