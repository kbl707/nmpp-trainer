-- Plan page, third shape (decision #14, fourth amendment; brief PLAN-6-page):
-- work the evening check did not find goes back to open ("returned"), the
-- day's ten are held while such work is open, and plan_day says which days of
-- the week count and how many old lessons were finished this week.
-- Runs after supabase/migrations/2026-12-04-plan-2-lanes.sql. See SPEC.md §14.
--
-- As before: nothing in a plan_* table is readable or writable with the anon
-- key (RLS on, no policies, no grants); no function returns a hash, a code or
-- a token. A writer that never sends "returned" and a page that never reads
-- the new keys keep working.

-- Tables --------------------------------------------------------------------

-- returned_at: when a reader last sent a ticked step back to open because the
-- work was not found. bonus_day: the day whose ten wait for this step: set
-- once, at the first return of a step whose lesson was then a `today` lesson,
-- to that lesson's day; never cleared, never moved with the lesson.
alter table plan_steps add column if not exists returned_at timestamptz;
alter table plan_steps add column if not exists bonus_day date;
create index if not exists plan_steps_bonus_day_idx on plan_steps (bonus_day)
  where bonus_day is not null;

-- Internal helpers (not callable with the anon key) ---------------------------

-- A step as the page gets it: as before, plus `returned` (open again after a
-- reader did not find the work).
create or replace function plan_step_json(p_step plan_steps)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', p_step.id, 'step_key', p_step.step_key, 'kind', p_step.kind,
    'label', p_step.label, 'confirm', p_step.confirm, 'points', p_step.points,
    'state', p_step.state, 'ticked_at', p_step.ticked_at,
    'approved_at', p_step.approved_at, 'sort', p_step.sort,
    'returned', p_step.state = 'open' and p_step.returned_at is not null);
$$;

-- plan_day_held: are the ten of this learner's day held? True while any step
-- of the learner with bonus_day = that day is open, wherever its lesson sits
-- now (another day, another lane): moving a lesson never brings them back.
create or replace function plan_day_held(p_learner text, p_day date)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from plan_steps s join plan_lessons l on l.id = s.lesson_id
    where l.learner = p_learner and s.bonus_day = p_day and s.state = 'open');
$$;

-- plan_day_sync: as in 2026-12-04-plan-2-lanes.sql, with one change: a step
-- that holds this very day's ten (bonus_day = p_day) is left out of the open
-- count. So a return neither deletes the day's row nor keeps the day from
-- turning passed; the ten are kept back by plan_day_held instead, and they
-- count again the moment that step is not open, on any day and however late
-- (the yesterday-to-tomorrow window is only for inserting a row).
-- Returns whether the day's ten count now: a row and not held.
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

  select count(*),
         count(*) filter (where s.state = 'open' and s.bonus_day is distinct from p_day)
    into v_total, v_open
  from plan_steps s join plan_lessons l on l.id = s.lesson_id
  where l.learner = p_learner and l.day = p_day and l.lane = 'today';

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

-- plan_day: as in 2026-12-04-plan-2-lanes.sql. A day's ten count when it has a
-- plan_days row and is not held (plan_day_held). In `stars`, two more keys:
--   passed_days: the dates of the week of p_day whose ten count, ascending;
--   old_week:    how many of the learner's `later` lessons have at least one
--                step and none open, and their latest ticked_at or
--                approved_at falls in that week on the database's clock.
-- Every other key is as before.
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
                 + case when exists (select 1 from passed where day = p_day) then c_bonus else 0 end,
        'week', (select coalesce(sum(points), 0) from week_steps where state <> 'open')
                + c_bonus * (select count(*) from passed),
        'waiting_week', (select coalesce(sum(points), 0) from week_steps where state = 'ticked'),
        'day_bonus', c_bonus,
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
          and u.hand_in->>'state' = 'open'), '[]'::jsonb)
    )
  );
end;
$$;

-- The writer for the readers (service role; NOT callable with the anon key) ---

-- plan_put_day: as in 2026-12-04-plan-2-lanes.sql, plus one optional key per
-- step:
--   "returned": true — a reader looked after the child said "done" and did not
--   find the work. On a step whose stored state is `ticked`: state `open`,
--   ticked_at null, returned_at now(), and bonus_day set once (kept if already
--   set) to the lesson's stored day when its stored lane is `today` (stored =
--   before this call moves the lesson). On any other state it does nothing.
--   "done": true in the same object wins.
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
  v_old_day date;
  v_old_lane text;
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

    -- the lesson's day and lane before this call moves it (for bonus_day)
    v_old_day := null;
    v_old_lane := null;
    select l.day, l.lane into v_old_day, v_old_lane
    from plan_lessons l where l.learner = p_learner and l.ext_key = v_ext;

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
            state = case
                      when excluded.state = 'auto_done' and plan_steps.state in ('open','ticked')
                        then 'auto_done'
                      when excluded.state <> 'auto_done' and plan_steps.state = 'ticked'
                           and coalesce((v_s->>'returned')::boolean, false)
                        then 'open'
                      else plan_steps.state end,
            ticked_at = case
                      when excluded.state <> 'auto_done' and plan_steps.state = 'ticked'
                           and coalesce((v_s->>'returned')::boolean, false)
                        then null else plan_steps.ticked_at end,
            returned_at = case
                      when excluded.state <> 'auto_done' and plan_steps.state = 'ticked'
                           and coalesce((v_s->>'returned')::boolean, false)
                        then now() else plan_steps.returned_at end,
            bonus_day = case
                      when excluded.state <> 'auto_done' and plan_steps.state = 'ticked'
                           and coalesce((v_s->>'returned')::boolean, false)
                           and plan_steps.bonus_day is null and v_old_lane = 'today'
                        then v_old_day else plan_steps.bonus_day end;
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
  plan_step_json(plan_steps), plan_day_held(text, date), plan_day_sync(text, date),
  plan_day(text, text, date), plan_put_day(text, date, jsonb)
  from public, anon, authenticated;

grant execute on function plan_day(text, text, date) to anon;

grant execute on function plan_put_day(text, date, jsonb) to service_role;
