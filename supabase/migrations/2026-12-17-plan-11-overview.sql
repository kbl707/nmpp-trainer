-- Plan page, eleventh shape (decision #18, brief PROGRESS-1-overview): the
-- parents' overview, one row per subject. How many minutes of the week, what
-- is left from the school, which topics a child can and cannot do yet, and
-- the coming days.
-- Runs after supabase/migrations/2026-12-15-plan-10-old-bonus.sql. See SPEC.md §14.
-- Safe to run twice.
--
-- New:
--   * plan_steps.done_at: when the step was first done, kept by the trigger
--     plan_step_done_at (below); filled once for the steps done before it.
--   * plan_topics: the topics of a learner's subject (a slug and its label),
--     seeded below. A task item may carry "topic": <slug> (SPEC.md §5).
--   * plan_outlook: the coming days as the builder works them out (written by
--     school-sync, brief PROGRESS-2-outlook).
--   * plan_overview_build(p_learner, p_day, p_offset): the overview, for the
--     service role only; plan_overview(p_token, p_learner, p_day, p_offset):
--     the same behind the device token, for the page.
--
-- No change of plan_day, plan_tick, plan_approve, plan_reopen, plan_return,
-- plan_put_day, plan_day_sync, the stars, the sign-in or the setup. As before:
-- nothing in a plan_* table is readable or writable with the anon key.

-- Tables -----------------------------------------------------------------------

alter table plan_steps add column if not exists done_at timestamptz;

-- A topic of one learner's subject. subject is one of the four rows of the
-- overview; a slug is what a task item names in its "topic".
create table if not exists plan_topics (
  learner text not null check (learner in ('h','l')),
  subject text not null check (subject in ('matematika','lietuviu','anglu','kiti')),
  slug text not null,
  label text not null,
  sort int not null default 0,
  primary key (learner, slug)
);

-- The coming days of one learner, as the builder last worked them out:
-- days = [{day, kind, minutes, missing, stops: [{subject, lesson_no, kind, minutes}]}].
create table if not exists plan_outlook (
  learner text primary key check (learner in ('h','l')),
  days jsonb not null,
  updated_at timestamptz not null default now()
);

-- Row level security on, no policy, nothing granted: as the other plan_* tables.
alter table plan_topics enable row level security;
alter table plan_outlook enable row level security;
revoke all on table plan_topics, plan_outlook from public, anon, authenticated;
grant select, insert, update, delete on table plan_topics, plan_outlook to service_role;

insert into plan_topics (learner, subject, slug, label, sort) values
  ('h', 'matematika', 'daugyba',    'Daugybos lentelė', 1),
  ('h', 'matematika', 'rastu',      'Skaičiavimas raštu', 2),
  ('h', 'matematika', 'plotas',     'Perimetras ir plotas', 3),
  ('h', 'matematika', 'lygtys',     'Lygtys su x', 4),
  ('h', 'matematika', 'laikas',     'Laikas ir trukmė', 5),
  ('h', 'matematika', 'uzdaviniai', 'Kelių veiksmų uždaviniai', 6),
  ('h', 'matematika', 'trupmenos',  'Trupmenos ir dešimtainiai', 7),
  ('h', 'matematika', 'diagramos',  'Diagramos ir lentelės', 8),
  ('h', 'lietuviu',   'tekstas',    'Teksto supratimas', 9),
  ('h', 'lietuviu',   'kalba',      'Kalba: laikai ir linksniai', 10),
  ('h', 'lietuviu',   'kurimas',    'Teksto kūrimas', 11),
  ('l', 'matematika', 'daugyba',    'Daugyba iš 2, 3, 4, 5', 1),
  ('l', 'matematika', 'atimtis',    'Atimtis išardant dešimtį', 2),
  ('l', 'matematika', 'sekos',      'Skaičių sekos', 3),
  ('l', 'matematika', 'palyginti',  'Kiek daugiau, kiek mažiau', 4),
  ('l', 'matematika', 'eile',       'Veiksmai iš eilės', 5),
  ('l', 'lietuviu',   'tekstas',    'Teksto supratimas', 6),
  ('l', 'lietuviu',   'zodis',      'Praleistas žodis', 7),
  ('l', 'lietuviu',   'skiemenys',  'Žodžių dėliojimas iš skiemenų', 8),
  ('l', 'lietuviu',   'rasymas',    'Rašymas', 9)
on conflict (learner, slug) do nothing;

-- done_at: the trigger, and the steps done before it --------------------------

-- open -> null; an UPDATE from open to another state -> now(); an INSERT of a
-- step already done -> null (done before the plan knew it: no week counts it);
-- any other change keeps the value it had.
create or replace function plan_step_done_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.state = 'open' then
    new.done_at := null;
  elsif tg_op = 'INSERT' then
    new.done_at := null;
  elsif old.state = 'open' then
    new.done_at := now();
  else
    new.done_at := old.done_at;
  end if;
  return new;
end;
$$;

-- The backfill runs without the trigger (it keeps done_at on such updates)
-- and touches no other column; plan_steps has no updated_at and no other
-- trigger, so nothing else moves.
drop trigger if exists plan_step_done_at on plan_steps;

update plan_steps
  set done_at = coalesce(ticked_at, approved_at)
  where state <> 'open' and done_at is null
    and coalesce(ticked_at, approved_at) is not null;

-- a trainer step still without one: the first finished result of its set
update plan_steps s
  set done_at = f.first_at
  from plan_lessons l,
       lateral (
         select min(r.submitted_at) as first_at
         from results r join task_sets t on t.id = r.task_set_id
         where r.interrupted = false and t.learner = l.learner
           and l.ext_key = 'trainer:' || t.id::text
       ) f
  where l.id = s.lesson_id and s.kind = 'trainer' and s.state <> 'open'
    and s.done_at is null and f.first_at is not null;

create trigger plan_step_done_at
  before insert or update on plan_steps
  for each row execute function plan_step_done_at();

revoke execute on function plan_step_done_at() from public, anon, authenticated;

-- The overview -------------------------------------------------------------------

-- plan_overview_build: the overview of one learner around p_day. p_offset is
-- the device's minutes east of UTC (held to ±840): it turns done_at and
-- submitted_at into the device's date. Returns
--   {learner, day,
--    today {done, total, left},
--    week {from, to, subjects {matematika, lietuviu, anglu, kiti}},
--    school {matematika|lietuviu|anglu|kiti: {done, total}},
--    topics [{subject, slug, label, n, right, days}],
--    outlook {updated_at, days} | null}
-- A step's minutes: its lesson's minutes shared out over its steps by weight
-- (read, video 5; hand_in 30 in a test, else 20; any other 10); rounded once,
-- at the end of each sum; null minutes count as 0. Subjects other than the
-- three leading ones are `kiti`.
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
        from plan_outlook o where o.learner = p_learner)
    )
  );
end;
$$;

-- plan_overview: the page's call. {"error":"auth"} for a bad or revoked token,
-- else plan_overview_build's answer.
create or replace function plan_overview(p_token text, p_learner text, p_day date, p_offset int default 0)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;
  return plan_overview_build(p_learner, p_day, p_offset);
end;
$$;

-- Who may call what -----------------------------------------------------------
revoke execute on function plan_overview_build(text, date, int) from public, anon, authenticated;
grant execute on function plan_overview_build(text, date, int) to service_role;
revoke execute on function plan_overview(text, text, date, int) from public, anon, authenticated;
grant execute on function plan_overview(text, text, date, int) to anon;
