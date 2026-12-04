-- Plan page, second shape (decision #14, third amendment; brief PLAN-3-page):
-- lanes and minutes on a lesson, the days whose own work was finished, a tick
-- on every step, and stars and uploads in what plan_day returns.
-- Runs after supabase/migrations/2026-12-04-plan.sql. See SPEC.md §14.
--
-- As before: nothing in a plan_* table is readable or writable with the anon
-- key (RLS on, no policies, no grants); no function returns a hash, a code or
-- a token.

-- Tables --------------------------------------------------------------------

-- lane: today = the day's own work; later = postponed work, offered after the
-- day's own; parent = only for the parents' list. minutes: whole minutes the
-- card is expected to take, or null. Lessons written before this change read
-- back as today.
alter table plan_lessons
  add column if not exists lane text not null default 'today'
    check (lane in ('today','later','parent'));
alter table plan_lessons
  add column if not exists minutes int check (minutes between 0 and 240);

-- The days whose own work was finished (kept by plan_day_sync below).
create table if not exists plan_days (
  learner text not null check (learner in ('h','l')),
  day date not null,
  passed_at timestamptz not null default now(),
  primary key (learner, day)
);
alter table plan_days enable row level security;
revoke all on plan_days from public, anon, authenticated;

-- Internal helpers (not callable with the anon key) ---------------------------

-- plan_day_sync: keeps the plan_days row of one learner's day true.
-- A day is passed when it has at least one step in a `today` lesson and none
-- of those steps is open. Passed and no row -> a row is inserted, but only for
-- yesterday, today or tomorrow on the database's clock (a day whose
-- unfinished cards were moved away must not turn passed later; a future day
-- with a finished hand-in card must not turn passed early). Callers of one
-- day go one at a time (an advisory lock on learner and day). A today step
-- is open and a row exists -> the row is deleted. Returns whether the day has
-- a row now.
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
  -- One caller at a time per (learner, day). Without it two plan_tick calls
  -- at the same moment each count the other's step as still open, and
  -- neither marks the day passed. Taken before the count, in its own
  -- statement: under read committed the count below then takes its snapshot
  -- after the other caller has committed, so the second caller sees both
  -- steps. Held until this transaction ends.
  perform pg_advisory_xact_lock(hashtextextended('plan_day:' || p_learner || ':' || p_day::text, 0));

  select count(*), count(*) filter (where s.state = 'open')
    into v_total, v_open
  from plan_steps s join plan_lessons l on l.id = s.lesson_id
  where l.learner = p_learner and l.day = p_day and l.lane = 'today';

  if v_total > 0 and v_open = 0 then
    -- only yesterday, today or tomorrow on the database's clock: an older
    -- day never turns passed, and a later one (a finished hand-in card may
    -- sit on a future day) never turns passed early
    if p_day between current_date - 1 and current_date + 1 then
      insert into plan_days (learner, day) values (p_learner, p_day)
      on conflict (learner, day) do nothing;
    end if;
  elsif v_open > 0 then
    delete from plan_days d where d.learner = p_learner and d.day = p_day;
  end if;

  return exists (select 1 from plan_days d where d.learner = p_learner and d.day = p_day);
end;
$$;

-- RPCs for the page (anon key) ------------------------------------------------

-- plan_day: one learner's day. Bad or revoked token -> {"error":"auth"}.
-- progress.done counts approved and auto_done steps; a ticked step is not done
-- yet and is counted in `waiting`. updated_at = the last time a reader wrote
-- any lesson of the day (null when the day has no plan).
-- stars: a step's points count once it is not open. today = those points over
-- the lessons of the day, plus the day bonus if the day is passed; week = the
-- same over Monday–Sunday of the week of p_day, plus the bonus per passed day
-- of that week; waiting_week = points of the ticked steps of that week.
-- uploads: every lesson of the learner with an open hand-in on p_day or later,
-- due date ascending, no due date last.
create or replace function plan_day(p_token text, p_learner text, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_bonus constant int := 10; -- the day bonus: the only place it is set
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
                 + case when exists (select 1 from passed where day = p_day) then c_bonus else 0 end,
        'week', (select coalesce(sum(points), 0) from week_steps where state <> 'open')
                + c_bonus * (select count(*) from passed),
        'waiting_week', (select coalesce(sum(points), 0) from week_steps where state = 'ticked'),
        'day_bonus', c_bonus,
        'passed', exists (select 1 from passed where day = p_day)),
      'uploads', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', u.id, 'subject', u.subject, 'kind', u.kind, 'title', u.title,
          'where', u.hand_in->>'where', 'due', u.hand_in->>'due',
          'lane', u.lane, 'day', u.day)
          order by u.hand_in->>'due' nulls last, u.day, u.sort, u.ext_key)
        from plan_lessons u
        where u.learner = p_learner and u.day >= p_day
          and u.hand_in->>'state' = 'open'), '[]'::jsonb)
    )
  );
end;
$$;

-- plan_tick: the child's "I did it", on every step whatever its confirm:
-- open <-> ticked. An approved or auto_done step is returned unchanged. Who
-- confirms the step does not change: plan_put_day turns a ticked step into
-- auto_done when a reader says it is done, and a parent step still needs
-- plan_approve. Returns the step with one more key, day_passed.
create or replace function plan_tick(p_token text, p_step uuid, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_step plan_steps%rowtype;
  v_learner text;
  v_day date;
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  select * into v_step from plan_steps where id = p_step for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if coalesce(p_on, false) and v_step.state = 'open' then
    update plan_steps set state = 'ticked', ticked_at = now()
      where id = v_step.id returning * into v_step;
  elsif not coalesce(p_on, false) and v_step.state = 'ticked' then
    update plan_steps set state = 'open', ticked_at = null
      where id = v_step.id returning * into v_step;
  end if;

  select l.learner, l.day into v_learner, v_day
  from plan_lessons l where l.id = v_step.lesson_id;

  return plan_step_json(v_step)
    || jsonb_build_object('day_passed', plan_day_sync(v_learner, v_day));
end;
$$;

-- plan_approve: as before (decision #14, PLAN-1-tracer), and then the days of
-- the steps it changed are synced.
create or replace function plan_approve(p_token text, p_parent text, p_steps uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_res text;
  v_n int;
  v_lessons uuid[];
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  v_res := plan_code_check('parent', btrim(coalesce(p_parent, '')));
  if v_res = 'locked' then
    return jsonb_build_object('error', 'locked');
  elsif v_res <> 'ok' then
    return jsonb_build_object('error', 'code');
  end if;

  with done as (
    update plan_steps s
      set state = 'approved', approved_at = now()
      where s.id = any (coalesce(p_steps, '{}'::uuid[]))
        and s.confirm in ('child','parent')
        and s.state in ('open','ticked')
      returning s.id, s.lesson_id, s.points
  ),
  paid as (
    insert into plan_points (learner, step_id, day, points, reason)
    select l.learner, d.id, l.day, d.points, 'approved'
    from done d join plan_lessons l on l.id = d.lesson_id
    on conflict (step_id) do nothing
  )
  select count(*), coalesce(array_agg(distinct lesson_id), '{}') into v_n, v_lessons from done;

  perform plan_day_sync(x.learner, x.day)
  from (select distinct l.learner, l.day from plan_lessons l where l.id = any (v_lessons)
        order by 1, 2) x; -- one order for the day locks: no two calls wait on each other

  return jsonb_build_object('ok', true, 'approved', v_n);
end;
$$;

-- plan_reopen: as before, and then the step's day is synced.
create or replace function plan_reopen(p_token text, p_parent text, p_step uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_res text;
  v_n int;
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  v_res := plan_code_check('parent', btrim(coalesce(p_parent, '')));
  if v_res = 'locked' then
    return jsonb_build_object('error', 'locked');
  elsif v_res <> 'ok' then
    return jsonb_build_object('error', 'code');
  end if;

  update plan_steps
    set state = 'open', ticked_at = null, approved_at = null
    where id = p_step and state = 'approved';
  get diagnostics v_n = row_count;
  if v_n > 0 then
    delete from plan_points where step_id = p_step;
    perform plan_day_sync(l.learner, l.day)
    from plan_steps s join plan_lessons l on l.id = s.lesson_id
    where s.id = p_step;
  end if;

  return jsonb_build_object('ok', true, 'reopened', v_n);
end;
$$;

-- The writer for the readers (service role; NOT callable with the anon key) ---

-- plan_put_day: as in 2026-12-04-plan.sql, plus two optional keys per lesson:
--   "lane": "today" (default) | "later" | "parent"
--   "minutes": whole minutes, or null
-- and at the end the day is synced (plan_day_sync). A writer that sends
-- neither key keeps working: every lesson is then `today`.
create or replace function plan_put_day(p_learner text, p_day date, p_lessons jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_l jsonb;
  v_s jsonb;
  v_k jsonb;
  v_lesson_id uuid;
  v_ext text;
  v_keys text[] := '{}';
  v_sources text[] := '{}';
  v_step_keys text[];
  v_urls text[];
  v_n int;
  n_lessons int := 0;
  n_lessons_deleted int := 0;
  n_lessons_kept int := 0;
  n_steps int := 0;
  n_steps_auto int := 0;
  n_steps_deleted int := 0;
  n_links int := 0;
  n_links_deleted int := 0;
  n_links_skipped int := 0;
begin
  if p_learner is null or p_learner not in ('h','l') then
    raise exception 'plan_put_day: learner must be h or l';
  end if;
  if p_day is null then
    raise exception 'plan_put_day: day is required';
  end if;
  if p_lessons is null or jsonb_typeof(p_lessons) <> 'array' then
    raise exception 'plan_put_day: lessons must be a json array';
  end if;

  for v_l in select * from jsonb_array_elements(p_lessons) loop
    v_ext := nullif(v_l->>'ext_key', '');
    if v_ext is null then
      raise exception 'plan_put_day: a lesson has no ext_key';
    end if;
    v_keys := v_keys || v_ext;
    v_sources := v_sources || coalesce(nullif(v_l->>'source', ''), 'manual');

    insert into plan_lessons (learner, day, subject, kind, ext_key, lesson_no,
                              title, note, hand_in, sort, source, lane, minutes,
                              updated_at)
    values (p_learner, p_day, v_l->>'subject', coalesce(v_l->>'kind', 'lesson'),
            v_ext, v_l->>'lesson_no', v_l->>'title', v_l->>'note',
            nullif(v_l->'hand_in', 'null'::jsonb),
            coalesce((v_l->>'sort')::int, 0),
            coalesce(nullif(v_l->>'source', ''), 'manual'),
            coalesce(nullif(v_l->>'lane', ''), 'today'),
            (v_l->>'minutes')::int,
            now())
    on conflict (learner, ext_key) do update
      set day = excluded.day, subject = excluded.subject, kind = excluded.kind,
          lesson_no = excluded.lesson_no, title = excluded.title,
          note = excluded.note, hand_in = excluded.hand_in, sort = excluded.sort,
          source = excluded.source, lane = excluded.lane,
          minutes = excluded.minutes, updated_at = now()
    returning id into v_lesson_id;
    n_lessons := n_lessons + 1;

    -- steps
    v_step_keys := '{}';
    for v_s in select * from jsonb_array_elements(coalesce(nullif(v_l->'steps', 'null'::jsonb), '[]'::jsonb)) loop
      if nullif(v_s->>'step_key', '') is null then
        raise exception 'plan_put_day: a step of lesson % has no step_key', v_ext;
      end if;
      v_step_keys := v_step_keys || (v_s->>'step_key');

      insert into plan_steps (lesson_id, step_key, kind, label, confirm, points, state, sort)
      values (v_lesson_id, v_s->>'step_key', coalesce(v_s->>'kind', 'other'),
              v_s->>'label', v_s->>'confirm', coalesce((v_s->>'points')::int, 0),
              case when coalesce((v_s->>'done')::boolean, false) then 'auto_done' else 'open' end,
              coalesce((v_s->>'sort')::int, 0))
      on conflict (lesson_id, step_key) do update
        set kind = excluded.kind, label = excluded.label, confirm = excluded.confirm,
            points = excluded.points, sort = excluded.sort,
            state = case when excluded.state = 'auto_done'
                              and plan_steps.state in ('open','ticked')
                         then 'auto_done' else plan_steps.state end;
      n_steps := n_steps + 1;
      if coalesce((v_s->>'done')::boolean, false) then
        n_steps_auto := n_steps_auto + 1;
      end if;
    end loop;

    delete from plan_steps s
      where s.lesson_id = v_lesson_id and s.step_key <> all (v_step_keys)
        and s.state = 'open';
    get diagnostics v_n = row_count;
    n_steps_deleted := n_steps_deleted + v_n;

    -- links
    v_urls := '{}';
    for v_k in select * from jsonb_array_elements(coalesce(nullif(v_l->'links', 'null'::jsonb), '[]'::jsonb)) loop
      if coalesce(v_k->>'url', '') !~ '^https://' then
        n_links_skipped := n_links_skipped + 1;
        continue;
      end if;
      v_urls := v_urls || (v_k->>'url');

      insert into plan_links (lesson_id, label, url, kind, sort)
      values (v_lesson_id, coalesce(nullif(v_k->>'label', ''), v_k->>'url'), v_k->>'url',
              coalesce(v_k->>'kind', 'other'), coalesce((v_k->>'sort')::int, 0))
      on conflict (lesson_id, url) do update
        set label = excluded.label, kind = excluded.kind, sort = excluded.sort;
      n_links := n_links + 1;
    end loop;

    delete from plan_links k
      where k.lesson_id = v_lesson_id and k.url <> all (v_urls);
    get diagnostics v_n = row_count;
    n_links_deleted := n_links_deleted + v_n;
  end loop;

  -- lessons of this day (and of the sources this call covers) that are gone
  select count(*) into n_lessons_kept
  from plan_lessons l
  where l.learner = p_learner and l.day = p_day
    and l.source = any (v_sources) and l.ext_key <> all (v_keys)
    and exists (select 1 from plan_steps s
                where s.lesson_id = l.id and s.state in ('ticked','approved'));

  delete from plan_lessons l
    where l.learner = p_learner and l.day = p_day
      and l.source = any (v_sources) and l.ext_key <> all (v_keys)
      and not exists (select 1 from plan_steps s
                      where s.lesson_id = l.id and s.state in ('ticked','approved'));
  get diagnostics n_lessons_deleted = row_count;

  perform plan_day_sync(p_learner, p_day);

  return jsonb_build_object(
    'lessons', jsonb_build_object('put', n_lessons, 'deleted', n_lessons_deleted,
                                  'kept', n_lessons_kept),
    'steps', jsonb_build_object('put', n_steps, 'done', n_steps_auto,
                                'deleted', n_steps_deleted),
    'links', jsonb_build_object('put', n_links, 'deleted', n_links_deleted,
                                'skipped', n_links_skipped));
end;
$$;

-- Who may call what -----------------------------------------------------------
-- create or replace keeps the grants of the functions that already existed;
-- said again here so this file is enough on its own.
revoke execute on function
  plan_day_sync(text, date),
  plan_day(text, text, date), plan_tick(text, uuid, boolean),
  plan_approve(text, text, uuid[]), plan_reopen(text, text, uuid),
  plan_put_day(text, date, jsonb)
  from public, anon, authenticated;

grant execute on function
  plan_day(text, text, date), plan_tick(text, uuid, boolean),
  plan_approve(text, text, uuid[]), plan_reopen(text, text, uuid)
  to anon;

grant execute on function plan_put_day(text, date, jsonb) to service_role;
