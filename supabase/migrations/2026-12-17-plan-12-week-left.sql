-- Plan page, twelfth shape (decision #18, brief PROGRESS-3-week-left): what
-- is left of this week's school work, on the parents' overview.
-- Runs after supabase/migrations/2026-12-17-plan-11-overview.sql. See SPEC.md §14.
-- Safe to run twice.
--
-- plan_overview_build: as in 2026-12-17-plan-11-overview.sql (the same
-- signature, every other key unchanged), with one more key in the answer,
-- week_left (below). Reads school_classroom_posts, school_topics and
-- school_classroom (the school-sync tables) to tell a card's week.
--
-- No table change. plan_overview does not change; the grants are said again.

-- plan_overview_build: the overview of one learner around p_day. p_offset is
-- the device's minutes east of UTC (held to ±840): it turns done_at and
-- submitted_at into the device's date. Returns
--   {learner, day,
--    today {done, total, left},
--    week {from, to, subjects {matematika, lietuviu, anglu, kiti}},
--    school {matematika|lietuviu|anglu|kiti: {done, total}},
--    topics [{subject, slug, label, n, right, days}],
--    outlook {updated_at, days} | null,
--    week_left [{subject, lesson_no, title, kind, minutes, due, later}]}
-- A step's minutes: its lesson's minutes shared out over its steps by weight
-- (read, video 5; hand_in 30 in a test, else 20; any other 10); rounded once,
-- at the end of each sum; null minutes count as 0. Subjects other than the
-- three leading ones are `kiti`.
-- week_left: one element per school card (source classroom or eduka, day on
-- or after the cut, as in `school`) with at least one open step that belongs
-- to the week of p_day. Which week: post:<id> -> school_classroom_posts
-- week_start, else the Monday of posted_on (kind lesson); eduka:<id> ->
-- school_topics (source eduka) first_seen (kind lesson); assign:<id> ->
-- school_classroom: a due_on inside the week, or no due_on / a later one with
-- coalesce(posted_on, first_seen) inside the week; a due_on before the week
-- never (kind hand_in). minutes: the open steps' minutes only. due: a
-- hand-in's due_on, else null; later: due after the week's Sunday. subject is
-- the card's own code (not folded into kiti). Order: later last; matematika,
-- lietuviu, anglu, the others by code; the lesson number's first digits as a
-- number; the title.
create or replace function plan_overview_build(p_learner text, p_day date, p_offset int)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_off int := greatest(-840, least(840, coalesce(p_offset, 0)));
  v_mon date := date_trunc('week', p_day)::date;
  v_cut date;
begin
  -- the newest day with a `later` lesson: the builder's last day; open rows of
  -- older days are leftovers
  select coalesce(max(l.day), p_day) into v_cut
  from plan_lessons l where l.learner = p_learner and l.lane = 'later';

  return (
    with st as (
      select s.id, s.state, s.done_at, l.id as lesson_id, l.day, l.lane,
             case when l.subject in ('matematika','lietuviu','anglu') then l.subject else 'kiti' end as subj,
             coalesce(l.minutes, 0)::numeric * w.w
               / nullif(sum(w.w) over (partition by s.lesson_id), 0) as mins
      from plan_steps s
      join plan_lessons l on l.id = s.lesson_id
      cross join lateral (select case
        when s.kind in ('read', 'video') then 5
        when s.kind = 'hand_in' then case when l.kind = 'test' then 30 else 20 end
        else 10 end::numeric as w) w
      where l.learner = p_learner
    ),
    today_l as (
      select l.* from plan_lessons l
      where l.learner = p_learner and l.day = p_day and l.lane = 'today'
    ),
    school as (
      select case when l.subject in ('matematika','lietuviu','anglu') then l.subject else 'kiti' end as subj,
             not exists (select 1 from plan_steps s where s.lesson_id = l.id and s.state = 'open') as done,
             l.day
      from plan_lessons l
      where l.learner = p_learner and l.source in ('classroom', 'eduka')
    ),
    subj(code) as (values ('matematika'), ('lietuviu'), ('anglu'), ('kiti')),
    -- this week's school cards with an open step; one source row at most per
    -- card (limit 1), so no card comes twice
    wl as (
      select l.id, l.subject, l.lesson_no, l.title, w.kind, w.due,
             (w.due is not null and w.due > v_mon + 6) as later,
             (select coalesce(round(sum(st.mins)), 0)::int
              from st where st.lesson_id = l.id and st.state = 'open') as minutes
      from plan_lessons l
      cross join lateral (
        select 'lesson'::text as kind, null::date as due,
               coalesce(p.week_start, date_trunc('week', p.posted_on)::date)
                 between v_mon and v_mon + 6 as in_week
        from school_classroom_posts p
        where l.ext_key like 'post:%' and p.learner = p_learner
          and p.external_id = substr(l.ext_key, 6)
        union all
        select 'lesson'::text, null::date,
               t.first_seen between v_mon and v_mon + 6
        from school_topics t
        where l.ext_key like 'eduka:%' and t.learner = p_learner and t.source = 'eduka'
          and t.external_id = substr(l.ext_key, 7)
        union all
        select 'hand_in'::text, a.due_on,
               case when a.due_on between v_mon and v_mon + 6 then true
                    when a.due_on < v_mon then false
                    else coalesce(a.posted_on, a.first_seen) between v_mon and v_mon + 6 end
        from school_classroom a
        where l.ext_key like 'assign:%' and a.learner = p_learner
          and a.external_id = substr(l.ext_key, 8)
        limit 1
      ) w
      where l.learner = p_learner and l.source in ('classroom', 'eduka')
        and l.day >= v_cut and w.in_week
        and exists (select 1 from plan_steps s where s.lesson_id = l.id and s.state = 'open')
    ),
    -- the first finished result of each of the learner's sets
    firsts as (
      select distinct on (r.task_set_id) r.task_set_id, r.answers, r.submitted_at, t.items
      from results r join task_sets t on t.id = r.task_set_id
      where t.learner = p_learner and r.interrupted = false
      order by r.task_set_id, r.submitted_at, r.id
    ),
    answers as (
      select tp.topic,
             (a->>'correct')::boolean
               and (case when jsonb_typeof(a->'attempts') = 'number'
                         then (a->>'attempts')::numeric else 1 end) = 1 as right_first,
             (f.submitted_at at time zone 'UTC' + make_interval(mins => v_off))::date as on_day
      from firsts f
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(f.answers) = 'array' then f.answers else '[]'::jsonb end) a
      cross join lateral (
        select i->>'topic' as topic
        from jsonb_array_elements(
          case when jsonb_typeof(f.items) = 'array' then f.items else '[]'::jsonb end) i
        where i->>'id' = a->>'item_id'
        limit 1) tp
      where jsonb_typeof(a->'correct') = 'boolean'
        and tp.topic is not null
        and (f.submitted_at at time zone 'UTC' + make_interval(mins => v_off))::date
            between p_day - 29 and p_day
    )
    select jsonb_build_object(
      'learner', p_learner,
      'day', p_day,
      'today', jsonb_build_object(
        'done', (select coalesce(round(sum(st.mins)), 0)::int
                 from st join today_l l on l.id = st.lesson_id where st.state <> 'open'),
        'total', (select coalesce(sum(coalesce(l.minutes, 0)), 0)::int from today_l l),
        'left', (select count(*)::int from today_l l
                 where exists (select 1 from plan_steps s where s.lesson_id = l.id and s.state = 'open'))),
      'week', jsonb_build_object(
        'from', v_mon,
        'to', v_mon + 6,
        'subjects', (
          select jsonb_object_agg(c.code, coalesce((
            select round(sum(st.mins))::int from st
            where st.subj = c.code and st.done_at is not null
              and (st.done_at at time zone 'UTC' + make_interval(mins => v_off))::date
                  between v_mon and v_mon + 6), 0))
          from subj c)),
      'school', (
        select jsonb_object_agg(c.code, jsonb_build_object(
          'done', (select count(*)::int from school x where x.subj = c.code and x.done),
          'total', (select count(*)::int from school x
                    where x.subj = c.code and (x.done or x.day >= v_cut))))
        from subj c),
      'topics', coalesce((
        select jsonb_agg(jsonb_build_object(
          'subject', t.subject, 'slug', t.slug, 'label', t.label,
          'n', (select count(*)::int from answers a where a.topic = t.slug),
          'right', (select count(*)::int from answers a where a.topic = t.slug and a.right_first),
          'days', (select count(distinct a.on_day)::int from answers a where a.topic = t.slug))
          order by t.sort, t.slug)
        from plan_topics t where t.learner = p_learner), '[]'::jsonb),
      'outlook', (
        select jsonb_build_object('updated_at', o.updated_at, 'days', o.days)
        from plan_outlook o where o.learner = p_learner),
      'week_left', coalesce((
        select jsonb_agg(jsonb_build_object(
          'subject', w.subject, 'lesson_no', w.lesson_no, 'title', w.title,
          'kind', w.kind, 'minutes', w.minutes, 'due', w.due, 'later', w.later)
          order by w.later,
                   case w.subject when 'matematika' then 0 when 'lietuviu' then 1
                                  when 'anglu' then 2 else 3 end,
                   w.subject,
                   substring(w.lesson_no from '[0-9]+')::numeric nulls last,
                   w.title, w.id)
        from wl w), '[]'::jsonb)
    )
  );
end;
$$;

-- Who may call what -----------------------------------------------------------
-- create or replace keeps the grants; said again here, as in
-- 2026-12-17-plan-11-overview.sql, so this file is enough on its own.
revoke execute on function plan_overview_build(text, date, int) from public, anon, authenticated;
grant execute on function plan_overview_build(text, date, int) to service_role;
revoke execute on function plan_overview(text, text, date, int) from public, anon, authenticated;
grant execute on function plan_overview(text, text, date, int) to anon;
