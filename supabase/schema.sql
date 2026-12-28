-- NMPP Daily Trainer — schema + RLS (see SPEC.md §4, §6, §13)

create extension if not exists pgcrypto;

create table if not exists task_sets (
  id uuid primary key default gen_random_uuid(),
  scheduled_date date not null,
  subject text not null check (subject in ('matematika','lietuviu','pratimai','anglu','visuomene','gamta')),
  title text not null,
  items jsonb not null,          -- array of task items, see SPEC.md §5
  phase int not null default 1,  -- 1..3 (prep phases)
  learner text not null default 'h' check (learner in ('h','l')),
  created_at timestamptz default now(),
  unique (scheduled_date, subject, learner)
);

create table if not exists results (
  id uuid primary key default gen_random_uuid(),
  task_set_id uuid references task_sets(id) not null,
  answers jsonb not null,        -- [{item_id, answer, correct|null, seconds, stars,
                                  --   attempts?, first_answer?, rushed?}] — see SPEC.md §7.3
  correct_count int not null,
  total_autochecked int not null,
  duration_seconds int not null, -- whole session
  interrupted boolean default false, -- child abandoned mid-way
  stars_credited boolean not null default false, -- guards record_progress() against double-crediting
  learner text not null default 'h' check (learner in ('h','l')),
  submitted_at timestamptz default now(),
  -- Treasure chest (SPEC.md §7.4). Pre-rolled by record_progress() at
  -- completion: {"rolls":[r1,r2,r3]}; open_chest() later adds
  -- {"pick","reward","opened_at"}. NULL = no chest (interrupted set, or the
  -- set was already rewarded). Written only by the two RPCs — anon has no
  -- INSERT grant on this column (see the grants below).
  chest_reward jsonb,
  stars_multiplier int not null default 1 -- 2 when the set was completed on a "Dviguba diena"
);

-- progress: one row per learner, lifetime rewards state (see SPEC.md §7.1, §13).
create table if not exists progress (
  learner text primary key check (learner in ('h','l')),
  total_stars int not null default 0,
  streak int not null default 0,
  badges jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  double_on date -- "Dviguba diena": sets scheduled on this date earn 2x stars (SPEC.md §7.4)
);

insert into progress (learner) values ('h'), ('l') on conflict (learner) do nothing;

-- For databases created before the treasure chest (§7.4); no-ops on a fresh one.
alter table results add column if not exists chest_reward jsonb;
alter table results add column if not exists stars_multiplier int not null default 1;
alter table progress add column if not exists double_on date;

alter table task_sets enable row level security;
alter table results enable row level security;
alter table progress enable row level security;

-- task_sets: anon may only read rows up to "tomorrow" (timezone slack),
-- never see far-future task sets, and can never write. Same policy serves
-- both learners — the page filters by `learner` itself (SPEC.md §13).
create policy "anon can read near-term task_sets"
  on task_sets for select
  to anon
  using (scheduled_date <= (current_date + 1));

-- results: anon may only insert; no read/update/delete.
create policy "anon can insert results"
  on results for insert
  to anon
  with check (true);

-- ...and only the columns the client actually sends. Without this the policy
-- above would let anon insert its own `chest_reward` / `stars_credited` /
-- `stars_multiplier` (§7.4): those are written solely by the security-definer
-- RPCs. Postgres tests column privileges before RLS, so a forbidden column
-- is rejected with "permission denied".
revoke insert on results from anon;
grant insert (task_set_id, answers, correct_count, total_autochecked,
              duration_seconds, interrupted, learner, submitted_at)
  on results to anon;

-- progress: anon may only read (for the header star badge, either learner).
-- The only way to change it is the record_progress() RPC below, which is
-- security definer and so bypasses RLS on progress/results internally.
create policy "anon can read progress"
  on progress for select
  to anon
  using (true);

-- record_progress: called once per completed set (from submitSession in
-- app.js). Recomputes everything from the saved results row: stars (clamped —
-- a correct answer is worth 1 or 2, anything else 0, whatever the client
-- wrote), the day-streak, and any newly earned badges — all scoped to the
-- learner that set belongs to (derived from task_sets, never trusted from
-- the client), so H's and L's progress rows are independent.
-- Guards against double-crediting via results.stars_credited. See SPEC.md §7.1, §13.
-- A set earns stars once (decision #6): the first non-interrupted row that
-- credits wins; a later row of the same set is a replay — marked credited,
-- 0 stars, no multiplier, no chest, streak/badges recomputed as usual.
-- Return type grew (chest_ready, doubled, replay), so the old one must be dropped first.
drop function if exists record_progress(uuid);
create function record_progress(p_set_id uuid)
returns table(total_stars int, streak int, badges jsonb, new_badges jsonb, set_stars int,
              chest_ready boolean, doubled boolean, replay boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result results%rowtype;
  v_learner text;
  v_set_date date;
  v_today date := (now() at time zone 'Europe/Vilnius')::date;
  v_computed_stars int;
  v_mult int := 1;
  v_replay boolean;
  v_chest jsonb;
  v_streak int := 0;
  v_day record;
  v_existing_badges jsonb;
  v_new_badges jsonb := '[]'::jsonb;
  v_completed_count int;
  v_quickmath_fast_count int;
  v_has_perfect boolean;
begin
  -- Serialise all calls for one set: a concurrent call waits here and then sees
  -- the first call's committed stars_credited, so a set can't be credited twice.
  perform 1 from task_sets where id = p_set_id for update;

  select * into v_result
  from results
  where task_set_id = p_set_id
  order by interrupted, submitted_at desc
  limit 1;

  if v_result.id is null then
    raise exception 'no results row found for set_id %', p_set_id;
  end if;

  select t.learner, t.scheduled_date into v_learner, v_set_date
  from task_sets t where t.id = v_result.task_set_id;

  -- Only a completed (non-interrupted) result can earn (decision #6). The pick
  -- above prefers non-interrupted rows, so an interrupted one here means the set
  -- has none: credit nothing, leave the row untouched, return current progress.
  if v_result.interrupted then
    select p.total_stars, p.streak, p.badges into total_stars, streak, badges
    from progress p where p.learner = v_learner;
    new_badges := '[]'::jsonb;
    set_stars := 0;
    chest_ready := false;
    doubled := false;
    replay := false;
    return next;
    return;
  end if;

  v_replay := exists (select 1 from results r
                      where r.task_set_id = v_result.task_set_id and r.id <> v_result.id
                        and r.stars_credited and not r.interrupted);

  -- Stars are recomputed from the stored answers and clamped: a correct
  -- answer is worth 1 or 2, anything else 0, whatever the client wrote.
  select coalesce(sum(
    case when (a->>'correct')::boolean is true
         then least(greatest(coalesce((a->>'stars')::int, 0), 0), 2)
         else 0 end
  ), 0) into v_computed_stars
  from jsonb_array_elements(v_result.answers) a;

  if v_result.stars_credited then
    -- already credited (e.g. duplicate call after a reload) — no-op
    select p.total_stars, p.streak, p.badges into total_stars, streak, badges
    from progress p where p.learner = v_learner;
    new_badges := '[]'::jsonb;
    set_stars := case when v_replay then 0 else v_computed_stars * v_result.stars_multiplier end;
    -- a chest that was rolled but not opened yet can still be resumed
    chest_ready := v_result.chest_reward is not null and not (v_result.chest_reward ? 'pick');
    doubled := v_result.stars_multiplier > 1 and not v_replay;
    replay := v_replay;
    return next;
    return;
  end if;

  -- "Dviguba diena" (§7.4): a chest on an earlier day flagged this set's date.
  if not v_replay
     and exists (select 1 from progress p where p.learner = v_learner and p.double_on = v_set_date) then
    v_mult := 2;
  end if;

  -- One chest per completed set: none for an interrupted flush, and none if
  -- another result for the same set already got one (a replayed set). The
  -- three rewards are rolled now, from the result id, and stored — so
  -- neither a refresh nor a different button can change what is inside.
  if not v_result.interrupted
     and not exists (select 1 from results r3
                     where r3.task_set_id = v_result.task_set_id and r3.chest_reward is not null) then
    v_chest := jsonb_build_object('rolls', jsonb_build_array(
      chest_roll(v_result.id, 1), chest_roll(v_result.id, 2), chest_roll(v_result.id, 3)));
  end if;

  update results
    set stars_credited = true, stars_multiplier = v_mult, chest_reward = v_chest
    where id = v_result.id;

  -- streak: walk this learner's scheduled days (that actually have a
  -- task_set) backward from today, counting while each day has at least one
  -- completed set; days with no task_set at all are simply absent from this
  -- list. Today counts only once done (an unfinished today is skipped).
  for v_day in (
    select d.scheduled_date,
      exists(
        select 1 from results r2
        join task_sets t2 on t2.id = r2.task_set_id
        where t2.scheduled_date = d.scheduled_date and t2.learner = v_learner and r2.interrupted = false
      ) as completed
    from (select distinct scheduled_date from task_sets where scheduled_date <= v_today and learner = v_learner) d
    order by d.scheduled_date desc
  ) loop
    if v_day.completed then
      v_streak := v_streak + 1;
    elsif v_day.scheduled_date = v_today then
      continue; -- today isn't done yet: it can't break the streak, count from yesterday
    else
      exit;
    end if;
  end loop;

  select p.badges into v_existing_badges from progress p where p.learner = v_learner;

  select count(*) into v_completed_count
  from results r join task_sets t on t.id = r.task_set_id
  where r.interrupted = false and t.learner = v_learner;

  select count(*) into v_quickmath_fast_count
  from results r
  join task_sets t on t.id = r.task_set_id
  cross join lateral jsonb_array_elements(r.answers) ans
  join lateral jsonb_array_elements(t.items) itm on itm->>'id' = ans->>'item_id'
  where t.learner = v_learner
    and itm->>'type' = 'quick_math'
    and (ans->>'correct')::boolean is true
    and (ans->>'seconds')::numeric < 5;

  select exists(
    select 1 from results r join task_sets t on t.id = r.task_set_id
    where r.interrupted = false and t.learner = v_learner
      and r.total_autochecked > 0 and r.correct_count = r.total_autochecked
  ) into v_has_perfect;

  if v_completed_count >= 5 and not (v_existing_badges @> '["pirma_savaite"]') then
    v_new_badges := v_new_badges || '["pirma_savaite"]'::jsonb;
  end if;
  if v_quickmath_fast_count >= 20 and not (v_existing_badges @> '["daugybos_meistras"]') then
    v_new_badges := v_new_badges || '["daugybos_meistras"]'::jsonb;
  end if;
  if v_has_perfect and not (v_existing_badges @> '["be_klaidu"]') then
    v_new_badges := v_new_badges || '["be_klaidu"]'::jsonb;
  end if;
  if v_streak >= 5 and not (v_existing_badges @> '["savaites_ugnis"]') then
    v_new_badges := v_new_badges || '["savaites_ugnis"]'::jsonb;
  end if;

  update progress
    set total_stars = progress.total_stars + case when v_replay then 0 else v_computed_stars * v_mult end,
        streak = v_streak,
        badges = (
          select coalesce(jsonb_agg(distinct b), '[]'::jsonb)
          from jsonb_array_elements_text(progress.badges || v_new_badges) b
        ),
        updated_at = now()
    where learner = v_learner
    returning progress.total_stars, progress.streak, progress.badges
    into total_stars, streak, badges;

  new_badges := v_new_badges;
  set_stars := case when v_replay then 0 else v_computed_stars * v_mult end;
  chest_ready := v_chest is not null;
  doubled := v_mult > 1;
  replay := v_replay;
  return next;
end;
$$;

grant execute on function record_progress(uuid) to anon;

-- Treasure chest (SPEC.md §7.4) -------------------------------------------

-- Reward table, rolled per slot: +1 (50%), +3 (30%), +5 (12%), Dviguba diena (8%).
-- Pure function of (result id, slot); internal — not callable by anon.
create or replace function chest_roll(p_result_id uuid, p_slot int)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select case
    when n < 50 then '{"type":"stars","stars":1}'::jsonb
    when n < 80 then '{"type":"stars","stars":3}'::jsonb
    when n < 92 then '{"type":"stars","stars":5}'::jsonb
    else '{"type":"double"}'::jsonb
  end
  from (select (('x' || substr(md5(p_result_id::text || ':' || p_slot), 1, 8))::bit(32)::bigint % 100)::int as n) s;
$$;

revoke execute on function chest_roll(uuid, int) from public, anon;

-- chest_ready: is there a rolled-but-unopened chest for this set? Lets the page
-- resume the chest screen after a reload. Returns only a boolean.
create or replace function chest_ready(p_set_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from results r
    where r.task_set_id = p_set_id and r.chest_reward is not null and not (r.chest_reward ? 'pick')
  );
$$;

grant execute on function chest_ready(uuid) to anon;

-- open_chest: the child picked button p_pick (1..3). Slot N always maps to
-- roll N of the chest rolled at completion; the pick is recorded once, the
-- reward applied once (stars -> progress.total_stars, or the double-day flag
-- -> the next scheduled day, skipping Sunday). A repeat call just returns the
-- stored reward, so a double-tap or retry cannot pay out twice.
create or replace function open_chest(p_set_id uuid, p_pick int)
returns table(reward_type text, reward_stars int, total_stars int, double_on date)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result results%rowtype;
  v_learner text;
  v_reward jsonb;
  v_next date := ((now() at time zone 'Europe/Vilnius')::date) + 1;
begin
  select * into v_result
  from results
  where task_set_id = p_set_id and chest_reward is not null
  order by submitted_at desc
  limit 1
  for update;

  if v_result.id is null then
    raise exception 'no chest for set %', p_set_id;
  end if;

  select t.learner into v_learner from task_sets t where t.id = p_set_id;

  if v_result.chest_reward ? 'pick' then
    v_reward := v_result.chest_reward->'reward';
  else
    if p_pick is null or p_pick not between 1 and 3 then
      raise exception 'pick must be 1, 2 or 3';
    end if;
    v_reward := v_result.chest_reward->'rolls'->(p_pick - 1);

    update results
      set chest_reward = results.chest_reward
        || jsonb_build_object('pick', p_pick, 'reward', v_reward, 'opened_at', now())
      where id = v_result.id;

    if v_reward->>'type' = 'stars' then
      update progress
        set total_stars = progress.total_stars + (v_reward->>'stars')::int, updated_at = now()
        where learner = v_learner;
    else
      if extract(isodow from v_next) = 7 then v_next := v_next + 1; end if;
      update progress set double_on = v_next, updated_at = now() where learner = v_learner;
    end if;
  end if;

  reward_type := v_reward->>'type';
  reward_stars := coalesce((v_reward->>'stars')::int, 0);
  select p.total_stars, p.double_on into total_stars, double_on
  from progress p where p.learner = v_learner;
  return next;
end;
$$;

grant execute on function open_chest(uuid, int) to anon;

-- Back-compat for clients still calling the old name; the stars argument
-- was never trusted and is now ignored entirely.
create or replace function add_stars(p_set_id uuid, p_stars int)
returns table(total_stars int, streak int, badges jsonb, new_badges jsonb)
language sql
security definer
set search_path = public
as $$
  select r.total_stars, r.streak, r.badges, r.new_badges from record_progress(p_set_id) r;
$$;

grant execute on function add_stars(uuid, int) to anon;

-- weekly_stats(learner): aggregates only for the last 7 Vilnius-local days,
-- scoped to one learner (SPEC.md §7.2, §13). Security definer so it can read
-- results, but it never returns raw answers. Defaults to 'h' so old
-- clients calling weekly_stats() with no args keep working. The L-only
-- fields (avg_wpm_by_day, syllable_build_accuracy_pct,
-- comprehension_accuracy_pct, top_error_words) are cheap to compute for
-- everyone and are simply empty/null for a learner with no such items.
create or replace function weekly_stats(p_learner text default 'h')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with today as (select (now() at time zone 'Europe/Vilnius')::date as d),
  done as (
    select r.id as result_id, t.scheduled_date, r.answers, t.items,
      r.stars_multiplier,
      coalesce((r.chest_reward->'reward'->>'stars')::int, 0) as chest_stars
    from results r
    join task_sets t on t.id = r.task_set_id
    cross join today
    where r.interrupted = false
      and t.learner = p_learner
      and t.scheduled_date between today.d - 6 and today.d
  ),
  ans as (
    select d.result_id, d.scheduled_date, a.value as a,
      (select i->>'type' from jsonb_array_elements(d.items) i
        where i->>'id' = a.value->>'item_id' limit 1) as itype
    from done d
    cross join lateral jsonb_array_elements(d.answers) a
  ),
  scored as (
    select scheduled_date, itype,
      (a->>'correct')::boolean as ok,
      coalesce((a->>'seconds')::numeric, 0) as secs
    from ans
    where jsonb_typeof(a->'correct') = 'boolean'
  ),
  -- answer stars x the day's multiplier (Dviguba diena), plus chest stars (§7.4)
  stars as (
    select (
      coalesce((select sum(
        case when (ans.a->>'correct')::boolean is true
             then least(greatest(coalesce((ans.a->>'stars')::int, 0), 0), 2)
             else 0 end * d.stars_multiplier
      ) from ans join done d on d.result_id = ans.result_id), 0)
      + coalesce((select sum(chest_stars) from done), 0)
    )::int as n
  ),
  by_day as (
    select scheduled_date,
      extract(isodow from scheduled_date)::int as dow,
      count(*)::int as total,
      (count(*) filter (where ok))::int as correct,
      round(100.0 * count(*) filter (where ok) / count(*))::int as accuracy_pct,
      round(avg(secs), 1) as avg_seconds
    from scored
    group by scheduled_date
  ),
  by_type as (
    select itype as type,
      count(*)::int as total,
      (count(*) filter (where ok))::int as correct,
      round(100.0 * count(*) filter (where ok) / count(*))::int as accuracy_pct
    from scored
    where itype is not null
    group by itype
  ),
  -- L extras (SPEC.md §13): read_aloud answers carry words_per_minute
  -- and error_words[] inside `answer` (never scored/autochecked, so they
  -- don't appear in `scored` above).
  wpm_rows as (
    select scheduled_date, (a->'answer'->>'words_per_minute')::numeric as wpm
    from ans
    where itype = 'read_aloud' and a->'answer'->>'words_per_minute' is not null
      and coalesce((a->>'rushed')::boolean, false) = false  -- tap-through reads (§13.4)
  ),
  wpm_by_day as (
    select scheduled_date, extract(isodow from scheduled_date)::int as dow,
      round(avg(wpm), 1) as avg_wpm
    from wpm_rows
    group by scheduled_date
  ),
  error_words as (
    select trim(both '"' from w::text) as word
    from ans
    cross join lateral jsonb_array_elements(coalesce(a->'answer'->'error_words', '[]'::jsonb)) w
    where itype = 'read_aloud'
  ),
  top_errors as (
    select word, count(*)::int as n
    from error_words
    where word <> ''
    group by word
    order by n desc, word
    limit 10
  )
  select jsonb_build_object(
    'sets_completed', (select count(*) from done),
    'total_items', (select count(*) from scored),
    'correct_items', (select count(*) from scored where ok),
    'accuracy_pct', (select round(100.0 * count(*) filter (where ok) / nullif(count(*), 0))::int from scored),
    'avg_seconds_per_item', (select round(avg(secs), 1) from scored),
    'stars_earned', (select n from stars),
    'best_day', (select to_jsonb(b) from (
        select scheduled_date as date, dow, accuracy_pct, total
        from by_day order by accuracy_pct desc, total desc limit 1) b),
    'fastest_day', (select to_jsonb(f) from (
        select scheduled_date as date, dow, avg_seconds
        from by_day order by (total >= 5) desc, avg_seconds asc limit 1) f),
    'by_type', coalesce((select jsonb_agg(to_jsonb(t) order by t.total desc) from by_type t), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object(
        'date', scheduled_date, 'dow', dow, 'total', total, 'correct', correct,
        'accuracy_pct', accuracy_pct, 'avg_seconds', avg_seconds) order by scheduled_date) from by_day), '[]'::jsonb),
    'avg_wpm_by_day', coalesce((select jsonb_agg(jsonb_build_object(
        'date', scheduled_date, 'dow', dow, 'avg_wpm', avg_wpm) order by scheduled_date) from wpm_by_day), '[]'::jsonb),
    'syllable_build_accuracy_pct', (select accuracy_pct from by_type where type = 'syllable_build' limit 1),
    'comprehension_accuracy_pct', (select accuracy_pct from by_type where type = 'choice' limit 1),
    'top_error_words', coalesce((select jsonb_agg(jsonb_build_object('word', word, 'count', n)) from top_errors), '[]'::jsonb)
  );
$$;

grant execute on function weekly_stats(text) to anon;

-- week_status(learner): per-day set counts and scores for the timetable pages
-- (/h, /l), which have no results access. Aggregates only — {date,total,done,
-- correct,scored,subjects[{subject,done,correct,scored}]} for the learner's sets from 14 days back to tomorrow; `done` =
-- sets with a non-interrupted result, `correct`/`scored` = correct_count /
-- total_autochecked of each set's FIRST completed result (so a replay can't
-- change the shown score). Whether a not-done past day is "missed" is decided
-- by the page (SPEC.md §8.1).
create or replace function week_status(p_learner text default 'h')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with today as (select (now() at time zone 'Europe/Vilnius')::date as d),
  per_set as (
    select t.scheduled_date, t.subject,
      (r.id is not null) as done,
      coalesce(r.correct_count, 0) as correct,
      coalesce(r.total_autochecked, 0) as scored
    from task_sets t
    cross join today
    left join lateral (
      select x.id, x.correct_count, x.total_autochecked
      from results x
      where x.task_set_id = t.id and x.interrupted = false
      order by x.submitted_at
      limit 1
    ) r on true
    where t.learner = p_learner
      and t.scheduled_date between today.d - 14 and today.d + 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'date', s.scheduled_date, 'total', s.total, 'done', s.done,
      'correct', s.correct, 'scored', s.scored, 'subjects', s.subjects)
      order by s.scheduled_date), '[]'::jsonb)
  from (
    select scheduled_date,
      count(*)::int as total,
      (count(*) filter (where done))::int as done,
      sum(correct)::int as correct,
      sum(scored)::int as scored,
      jsonb_agg(jsonb_build_object('subject', subject, 'done', done,
        'correct', correct, 'scored', scored) order by subject) as subjects
    from per_set
    group by scheduled_date
  ) s;
$$;

grant execute on function week_status(text) to anon;

-- Least-privilege grants (2026-10-18)
-- RLS alone was blocking writes; take the table-level privileges away too.
-- Safe to re-run. Sweep 2026-10-18 #2, #3, #7.

-- 1. Nothing by default for the public-facing roles.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- 2. Re-grant exactly what the app uses.
grant select on task_sets, progress to anon;
grant insert (task_set_id, answers, correct_count, total_autochecked,
              duration_seconds, interrupted, learner, submitted_at)
  on results to anon;

-- 3. Functions: the anon key may call the app's RPCs; nobody else needs to.
--    add_stars is kept because cached iPad pages may still call it.
--    chest_roll is internal (called from open_chest) and was granted to
--    authenticated only.
revoke execute on function add_stars(uuid, int), chest_ready(uuid),
  open_chest(uuid, int), record_progress(uuid), weekly_stats(text),
  week_status(text), chest_roll(uuid, int) from public, authenticated;
grant execute on function add_stars(uuid, int), chest_ready(uuid),
  open_chest(uuid, int), record_progress(uuid), weekly_stats(text),
  week_status(text) to anon;

-- 4. New tables/functions created later don't get these grants back.
alter default privileges in schema public revoke all on tables
  from anon, authenticated;
alter default privileges in schema public revoke all on functions
  from anon, authenticated;
-- Postgres gives PUBLIC execute on every new function; the schema-scoped revoke
-- above cannot remove that, so revoke it for objects created by postgres.
-- Future RPCs must `grant execute ... to anon` explicitly (as above).
alter default privileges for role postgres revoke execute on functions
  from public;
alter default privileges in schema public revoke all on sequences
  from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
-- Not changed: supabase_admin's default ACL in public (postgres cannot alter it).

-- 5. FK lookups on results (sweep #7).
create index if not exists results_task_set_id_idx on results (task_set_id);

-- ===========================================================================
-- Home-study plan page (2026-12-04) — mirror of
-- supabase/migrations/2026-12-04-plan.sql. Kept after the grants block above:
-- it does its own revokes and grants.
-- ===========================================================================
-- Home-study plan page (decision #14, brief PLAN-1-tracer): one day's plan
-- per learner, behind two codes. See SPEC.md §14.
--
-- Nothing here is readable or writable with the anon key: RLS on, no policies,
-- no table grants. The page (/planas/) talks only to the security-definer RPCs
-- at the end of this file. A code is stored only as a bcrypt hash, a device
-- token only as a sha256 hash; no function returns either.
-- pgcrypto lives in the `extensions` schema on this project, hence the
-- search_path of the functions below.

-- Tables --------------------------------------------------------------------

-- One row: the hashes of the family code (see the plan), the parent code
-- (approve) and a one-time setup code (set by SQL, cleared by plan_setup).
create table if not exists plan_access (
  id int primary key check (id = 1),
  family_hash text,
  parent_hash text,
  setup_hash text,
  updated_at timestamptz not null default now()
);
insert into plan_access (id) values (1) on conflict (id) do nothing;

-- A device that typed the family code once. Only the token's sha256 is kept.
create table if not exists plan_devices (
  token_hash text primary key,
  label text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked boolean not null default false
);

-- Every code check, for the rate limit. ok: true = right, false = wrong,
-- null = refused while locked (the code was not looked at).
create table if not exists plan_attempts (
  id bigserial primary key,
  kind text not null check (kind in ('setup','family','parent')),
  ok boolean,
  at timestamptz not null default now()
);
create index if not exists plan_attempts_kind_at_idx on plan_attempts (kind, at);

create table if not exists plan_lessons (
  id uuid primary key default gen_random_uuid(),
  learner text not null check (learner in ('h','l')),
  day date not null,
  subject text not null,
  kind text not null default 'lesson'
    check (kind in ('lesson','test','homework','trainer','extra')),
  ext_key text not null,          -- the reader's stable key for this lesson
  lesson_no text,
  title text not null,
  note text,
  -- null, or {"where": text, "due": "YYYY-MM-DD", "state": "open" | "done"}
  hand_in jsonb check (
    hand_in is null or (
      jsonb_typeof(hand_in) = 'object'
      and jsonb_typeof(hand_in->'where') = 'string'
      and (hand_in->>'state') in ('open','done')
      and (hand_in->>'due' is null or hand_in->>'due' ~ '^\d{4}-\d{2}-\d{2}$')
    )
  ),
  sort int not null default 0,
  source text not null default 'manual',
  updated_at timestamptz not null default now(), -- last time a reader wrote it
  unique (learner, ext_key)
);
create index if not exists plan_lessons_learner_day_idx on plan_lessons (learner, day);

create table if not exists plan_steps (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references plan_lessons(id) on delete cascade,
  step_key text not null,
  kind text not null default 'other' check (kind in
    ('textbook','workbook','notebook','eduka','video','read','hand_in','trainer','other')),
  label text not null,
  -- who confirms: auto = a reader, child = the child's tick (then a parent),
  -- parent = a parent only
  confirm text not null check (confirm in ('auto','child','parent')),
  points int not null default 0 check (points between 0 and 50),
  state text not null default 'open'
    check (state in ('open','ticked','approved','auto_done')),
  ticked_at timestamptz,
  approved_at timestamptz,
  sort int not null default 0,
  unique (lesson_id, step_key)
);

create table if not exists plan_links (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references plan_lessons(id) on delete cascade,
  label text not null,
  url text not null check (url ~ '^https://'),
  kind text not null default 'other'
    check (kind in ('video','pdf','doc','post','other')),
  sort int not null default 0,
  unique (lesson_id, url)
);

-- The points ledger, prepared for version two: one row per approved step.
create table if not exists plan_points (
  id bigserial primary key,
  learner text not null check (learner in ('h','l')),
  step_id uuid unique references plan_steps(id) on delete set null,
  day date not null,
  points int not null,
  reason text,
  at timestamptz not null default now()
);

alter table plan_access enable row level security;
alter table plan_devices enable row level security;
alter table plan_attempts enable row level security;
alter table plan_lessons enable row level security;
alter table plan_steps enable row level security;
alter table plan_links enable row level security;
alter table plan_points enable row level security;

-- No policies and no grants. The project's default privileges already keep new
-- tables away from anon / authenticated; said again here so this file is
-- enough on its own.
revoke all on plan_access, plan_devices, plan_attempts, plan_lessons,
  plan_steps, plan_links, plan_points from public, anon, authenticated;
revoke all on sequence plan_attempts_id_seq, plan_points_id_seq
  from public, anon, authenticated;

-- Internal helpers (not callable with the anon key) ---------------------------

-- The one code check, used by every RPC that takes a code.
-- Returns 'ok', 'bad' or 'locked'. Rate limit: 8 wrong codes of the same kind
-- in the last 15 minutes -> 'locked' without looking at the code. Every call
-- writes one plan_attempts row and first deletes the rows older than 7 days
-- (of every kind), so the table stays small. Calls of one kind run one at a
-- time, so parallel guesses cannot get past the count.
create or replace function plan_code_check(p_kind text, p_code text)
returns text
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_hash text;
  v_ok boolean;
begin
  perform pg_advisory_xact_lock(hashtext('plan_attempts:' || p_kind));

  delete from plan_attempts a where a.at < now() - interval '7 days';

  if (select count(*) from plan_attempts a
      where a.kind = p_kind and a.ok = false
        and a.at > now() - interval '15 minutes') >= 8 then
    insert into plan_attempts (kind, ok) values (p_kind, null);
    return 'locked';
  end if;

  select case p_kind when 'setup' then a.setup_hash
                     when 'family' then a.family_hash
                     when 'parent' then a.parent_hash end
    into v_hash
  from plan_access a where a.id = 1;

  v_ok := v_hash is not null and p_code is not null and p_code <> ''
          and crypt(p_code, v_hash) = v_hash;
  insert into plan_attempts (kind, ok) values (p_kind, v_ok);
  return case when v_ok then 'ok' else 'bad' end;
end;
$$;

-- Is this a known, not revoked device token? Notes when it was last seen.
create or replace function plan_device_ok(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then
    return false;
  end if;
  update plan_devices d
    set last_seen_at = now()
    where d.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
      and not d.revoked;
  return found;
end;
$$;

-- A step as the page gets it.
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
    'approved_at', p_step.approved_at, 'sort', p_step.sort);
$$;

-- RPCs for the page (anon key) ------------------------------------------------

-- plan_setup: sets both codes. Works only while a setup hash is set and the
-- setup code matches; clears the setup hash, so it works once per setup code.
-- Codes are compared without leading and trailing spaces (everywhere).
-- Answers, in this order:
--   'closed'  no setup hash is set;
--   'weak'    a new code is under 6 characters, or the two are equal (the
--             setup code is not looked at and no attempt is spent);
--   'locked'  too many wrong setup codes;
--   'bad'     wrong setup code;
--   'ok'      both hashes stored, the setup hash cleared, and every device
--             signed out: changing the codes is what to do when the family
--             code has leaked, so the old tokens must stop working.
create or replace function plan_setup(p_setup text, p_family text, p_parent text)
returns text
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_family text := btrim(coalesce(p_family, ''));
  v_parent text := btrim(coalesce(p_parent, ''));
  v_res text;
begin
  if not exists (select 1 from plan_access a where a.id = 1 and a.setup_hash is not null) then
    return 'closed';
  end if;

  if length(v_family) < 6 or length(v_parent) < 6 or v_family = v_parent then
    return 'weak';
  end if;

  v_res := plan_code_check('setup', btrim(coalesce(p_setup, '')));
  if v_res <> 'ok' then
    return v_res;
  end if;

  update plan_access
    set family_hash = crypt(v_family, gen_salt('bf')),
        parent_hash = crypt(v_parent, gen_salt('bf')),
        setup_hash = null,
        updated_at = now()
    where id = 1;
  update plan_devices set revoked = true where not revoked;
  return 'ok';
end;
$$;

-- plan_login: the family code, once per device. Right code -> a new random
-- token (shown once, stored as sha256); wrong code -> null; too many wrong
-- codes -> the word 'locked' (a token is 48 hex characters, so the page can
-- tell them apart).
create or replace function plan_login(p_family text, p_label text)
returns text
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_res text;
  v_token text;
begin
  v_res := plan_code_check('family', btrim(coalesce(p_family, '')));
  if v_res = 'locked' then
    return 'locked';
  elsif v_res <> 'ok' then
    return null;
  end if;

  v_token := encode(gen_random_bytes(24), 'hex');
  insert into plan_devices (token_hash, label, last_seen_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
          nullif(left(btrim(coalesce(p_label, '')), 80), ''), now());
  return v_token;
end;
$$;

-- plan_day: one learner's day. Bad or revoked token -> {"error":"auth"}.
-- progress.done counts approved and auto_done steps; a ticked step is not done
-- yet and is counted in `waiting`. updated_at = the last time a reader wrote
-- any lesson of the day (null when the day has no plan).
create or replace function plan_day(p_token text, p_learner text, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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
    )
    select jsonb_build_object(
      'learner', p_learner,
      'day', p_day,
      'lessons', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'subject', l.subject, 'kind', l.kind,
          'lesson_no', l.lesson_no, 'title', l.title, 'note', l.note,
          'hand_in', l.hand_in, 'source', l.source,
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
      'updated_at', (select max(updated_at) from day_lessons)
    )
  );
end;
$$;

-- plan_tick: the child's own tick, only on confirm = 'child' steps:
-- open <-> ticked. An approved or auto_done step, or a step of another kind,
-- is returned unchanged. Returns the step.
create or replace function plan_tick(p_token text, p_step uuid, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_step plan_steps%rowtype;
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  select * into v_step from plan_steps where id = p_step for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if v_step.confirm = 'child' then
    if coalesce(p_on, false) and v_step.state = 'open' then
      update plan_steps set state = 'ticked', ticked_at = now()
        where id = v_step.id returning * into v_step;
    elsif not coalesce(p_on, false) and v_step.state = 'ticked' then
      update plan_steps set state = 'open', ticked_at = null
        where id = v_step.id returning * into v_step;
    end if;
  end if;

  return plan_step_json(v_step);
end;
$$;

-- plan_approve: a parent confirms steps. Needs the device token and the
-- parent code (rate-limited; a bad token is refused before the code is looked
-- at, so only a signed-in device can try parent codes). The listed child and
-- parent steps that are open or ticked become approved; each gets one
-- plan_points row, once. auto steps and steps already approved are skipped.
create or replace function plan_approve(p_token text, p_parent text, p_steps uuid[])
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
  select count(*) into v_n from done;

  return jsonb_build_object('ok', true, 'approved', v_n);
end;
$$;

-- plan_reopen: a parent's undo. An approved step goes back to open and its
-- ledger row is deleted. Same two checks as plan_approve.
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
  end if;

  return jsonb_build_object('ok', true, 'reopened', v_n);
end;
$$;

-- The writer for the readers (service role; NOT callable with the anon key) ---

-- plan_put_day: writes one learner's day. p_lessons is an array of
--   {"ext_key", "subject", "kind", "lesson_no", "title", "note", "hand_in",
--    "sort", "source",
--    "steps": [{"step_key", "kind", "label", "confirm", "points", "sort", "done"}],
--    "links": [{"label", "url", "kind", "sort"}]}
-- Lessons are upserted by (learner, ext_key), steps by (lesson_id, step_key),
-- links by (lesson_id, url). The state, ticked_at and approved_at of an
-- existing step are never changed, with one exception: "done": true turns an
-- open or ticked step into auto_done.
-- What the input no longer has:
--   * a lesson of this day whose source appears in the input is deleted, unless
--     one of its steps is ticked or approved (then it is kept as it is);
--   * a step of a lesson that is in the input is deleted only while it is open;
--   * a link of a lesson that is in the input is deleted.
-- A link that is not https is skipped and counted. All or nothing: a row that
-- breaks a table check fails the whole call.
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
                              title, note, hand_in, sort, source, updated_at)
    values (p_learner, p_day, v_l->>'subject', coalesce(v_l->>'kind', 'lesson'),
            v_ext, v_l->>'lesson_no', v_l->>'title', v_l->>'note',
            nullif(v_l->'hand_in', 'null'::jsonb),
            coalesce((v_l->>'sort')::int, 0),
            coalesce(nullif(v_l->>'source', ''), 'manual'), now())
    on conflict (learner, ext_key) do update
      set day = excluded.day, subject = excluded.subject, kind = excluded.kind,
          lesson_no = excluded.lesson_no, title = excluded.title,
          note = excluded.note, hand_in = excluded.hand_in, sort = excluded.sort,
          source = excluded.source, updated_at = now()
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
revoke execute on function
  plan_code_check(text, text), plan_device_ok(text), plan_step_json(plan_steps),
  plan_setup(text, text, text), plan_login(text, text),
  plan_day(text, text, date), plan_tick(text, uuid, boolean),
  plan_approve(text, text, uuid[]), plan_reopen(text, text, uuid),
  plan_put_day(text, date, jsonb)
  from public, anon, authenticated;

grant execute on function
  plan_setup(text, text, text), plan_login(text, text),
  plan_day(text, text, date), plan_tick(text, uuid, boolean),
  plan_approve(text, text, uuid[]), plan_reopen(text, text, uuid)
  to anon;

-- the readers' writer: service role only
grant execute on function plan_put_day(text, date, jsonb) to service_role;

-- ===========================================================================
-- Plan page, second shape (2026-12-04) — mirror of
-- supabase/migrations/2026-12-04-plan-2-lanes.sql. Runs after the section above.
-- ===========================================================================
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

-- ===========================================================================
-- Plan page, third shape (2026-12-06) — mirror of
-- supabase/migrations/2026-12-06-plan-3-stars.sql. Runs after the section above.
-- ===========================================================================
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

-- ===========================================================================
-- Plan page, fourth shape (2026-12-06) — mirror of
-- supabase/migrations/2026-12-06-plan-4-uploads.sql. Runs after the section above.
-- ===========================================================================
-- Plan page, fourth shape (decision #14, fifth amendment; brief PLAN-9-parents-view):
-- confirmed work leaves „Įkelti į Classroom“. plan_day's `uploads` lists a
-- lesson only while its hand-in is open AND at least one of its steps is
-- `open` or `ticked`; a lesson with no step at all stays listed, as before.
-- A hand-in whose steps are all `approved` or `auto_done` (a parent approved
-- it, or a reader found it) is no longer work to upload.
-- Runs after supabase/migrations/2026-12-06-plan-3-stars.sql. See SPEC.md §14.
--
-- plan_day changes in nothing else: every other key, the order of the list,
-- security definer, the search_path and the grants are as in
-- 2026-12-06-plan-3-stars.sql. No table changes. As before: nothing in a
-- plan_* table is readable or writable with the anon key.

-- plan_day: as in 2026-12-06-plan-3-stars.sql, with one change in `uploads`
-- (above).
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
-- 2026-12-06-plan-3-stars.sql, so this file is enough on its own.
revoke execute on function plan_day(text, text, date) from public, anon, authenticated;
grant execute on function plan_day(text, text, date) to anon;

-- ===========================================================================
-- Plan page, fifth shape (2026-12-09) — mirror of
-- supabase/migrations/2026-12-09-plan-5-give-back.sql. Runs after the section above.
-- ===========================================================================
-- Plan page, fifth shape (decision #14, ninth amendment; brief USE-1-give-back-any-order):
-- a parent can give a step the child marked as done back to the child
-- („Grąžinti“ in the parents' view). The step is open again, the child's page
-- says the parents gave it back, and the stars follow the rule of returned
-- work already in force (2026-12-06-plan-3-stars.sql): the same stars go back
-- to waiting, never more; a passed day's ten are held until the step is done.
-- Runs after supabase/migrations/2026-12-06-plan-4-uploads.sql. See SPEC.md §14.
-- Safe to run twice.
--
-- No change of plan_put_day, plan_tick, plan_approve, plan_reopen,
-- plan_day_sync, plan_day_held or plan_day. As before: nothing in a plan_*
-- table is readable or writable with the anon key; no function returns a
-- hash, a code or a token. A page that never calls plan_return and never
-- reads `returned_by` keeps working.

-- Tables --------------------------------------------------------------------

-- parent_returned_at: when a parent last gave the step back (plan_return).
-- returned_at is set at the same moment, so the step reads "parent" while
-- parent_returned_at >= returned_at; a later return by a reader
-- (plan_put_day) moves returned_at forward, and the step reads "reader".
alter table plan_steps add column if not exists parent_returned_at timestamptz;

-- Internal helpers (not callable with the anon key) ---------------------------

-- A step as the page gets it: as in 2026-12-06-plan-3-stars.sql, plus
-- `returned_by`: "parent" while the step is open, returned_at is set and
-- parent_returned_at >= returned_at; "reader" while it is open with
-- returned_at set otherwise; else null. `returned` is as before.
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
    'returned', p_step.state = 'open' and p_step.returned_at is not null,
    'returned_by', case
      when p_step.state = 'open' and p_step.returned_at is not null
           and p_step.parent_returned_at is not null
           and p_step.parent_returned_at >= p_step.returned_at then 'parent'
      when p_step.state = 'open' and p_step.returned_at is not null then 'reader'
      else null end);
$$;

-- RPCs for the page (anon key) ------------------------------------------------

-- plan_return: built like plan_reopen (the device token, the parent code with
-- the same lock-out). A step with state = 'ticked' and confirm in ('child',
-- 'parent') goes back to 'open': ticked_at null, returned_at and
-- parent_returned_at = now(), and bonus_day set exactly as the returned-work
-- branch of plan_put_day sets it (once, to the lesson's stored day, only when
-- its stored lane is 'today'). Then the step's day is synced. Any other state
-- (open, approved, auto_done, an auto step, no such step): nothing changes.
-- A ticked step has no plan_points row (only plan_approve writes one), so
-- there is none to delete.
-- Returns {"ok":true,"returned":0|1} or {"error":"auth"|"code"|"locked"}.
create or replace function plan_return(p_token text, p_parent text, p_step uuid)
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

  update plan_steps s
    set state = 'open', ticked_at = null,
        returned_at = now(), parent_returned_at = now(),
        bonus_day = case
                      when s.bonus_day is null and l.lane = 'today' then l.day
                      else s.bonus_day end
    from plan_lessons l
    where s.id = p_step and l.id = s.lesson_id
      and s.state = 'ticked' and s.confirm in ('child', 'parent');
  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform plan_day_sync(l.learner, l.day)
    from plan_steps s join plan_lessons l on l.id = s.lesson_id
    where s.id = p_step;
  end if;

  return jsonb_build_object('ok', true, 'returned', v_n);
end;
$$;

-- Who may call what -----------------------------------------------------------
-- The same grants as plan_reopen. create or replace keeps the grants of
-- plan_step_json; said again here so this file is enough on its own.
revoke execute on function
  plan_step_json(plan_steps), plan_return(text, text, uuid)
  from public, anon, authenticated;

grant execute on function plan_return(text, text, uuid) to anon;

-- ===========================================================================
-- Plan page, sixth shape (2026-12-10) — mirror of
-- supabase/migrations/2026-12-10-plan-6-give-back-no-code.sql. Runs after the section above.
-- ===========================================================================
-- Plan page, sixth shape (decision #14, tenth amendment; brief USE-2-give-back-no-code):
-- „Grąžinti“ in the parents' view needs no parent code. Giving a step back
-- moves no stars, so a signed-in device is enough. Approving (plan_approve)
-- and undoing an approval (plan_reopen) keep the parent code.
-- Runs after supabase/migrations/2026-12-09-plan-5-give-back.sql. See SPEC.md §14.
-- Safe to run twice.
--
-- New: plan_return(p_token text, p_step uuid), the call the page makes now.
-- Kept: plan_return(p_token text, p_parent text, p_step uuid) answers as
-- before (the device token, the parent code with its lock-out), so a page
-- loaded before this change keeps working; after its own checks it calls the
-- new function, so the step logic lives in one place. Its grants do not
-- change.
--
-- No change of plan_step_json, plan_put_day, plan_tick, plan_approve,
-- plan_reopen, plan_day_sync, plan_day_held or plan_day, and no table
-- change. As before: nothing in a plan_* table is readable or writable with
-- the anon key; no function returns a hash, a code or a token.
--
-- Through the REST layer both are called by named arguments: {p_token,
-- p_step} matches only the two-argument function and {p_token, p_parent,
-- p_step} only the three-argument one (no parameter has a default), so the
-- two never clash.

-- RPCs for the page (anon key) ------------------------------------------------

-- plan_return (no code): the device token, then exactly what the call with the
-- code did to the step. A step with state = 'ticked' and confirm in ('child',
-- 'parent') goes back to 'open': ticked_at null, returned_at and
-- parent_returned_at = now(), and bonus_day set exactly as the returned-work
-- branch of plan_put_day sets it (once, to the lesson's stored day, only when
-- its stored lane is 'today'). Then the step's day is synced. Any other state
-- (open, approved, auto_done, an auto step, no such step): nothing changes.
-- A ticked step has no plan_points row (only plan_approve writes one), so
-- there is none to delete. No parent code, no lock-out.
-- Returns {"ok":true,"returned":0|1} or {"error":"auth"}.
create or replace function plan_return(p_token text, p_step uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_n int;
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  update plan_steps s
    set state = 'open', ticked_at = null,
        returned_at = now(), parent_returned_at = now(),
        bonus_day = case
                      when s.bonus_day is null and l.lane = 'today' then l.day
                      else s.bonus_day end
    from plan_lessons l
    where s.id = p_step and l.id = s.lesson_id
      and s.state = 'ticked' and s.confirm in ('child', 'parent');
  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform plan_day_sync(l.learner, l.day)
    from plan_steps s join plan_lessons l on l.id = s.lesson_id
    where s.id = p_step;
  end if;

  return jsonb_build_object('ok', true, 'returned', v_n);
end;
$$;

-- plan_return (with the code), kept for a page loaded before this change: the
-- device token and the parent code with the same lock-out as before, then the
-- function above (which checks the device token once more; that only sets
-- last_seen_at again). Answers as before:
-- {"ok":true,"returned":0|1} or {"error":"auth"|"code"|"locked"}.
create or replace function plan_return(p_token text, p_parent text, p_step uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_res text;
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

  return plan_return(p_token, p_step);
end;
$$;

-- Who may call what -----------------------------------------------------------
-- The new function: the same grants as the one with the code. The grants of
-- plan_return(text, text, uuid) are kept by create or replace and do not
-- change.
revoke execute on function plan_return(text, uuid) from public, anon, authenticated;

grant execute on function plan_return(text, uuid) to anon;

-- ===========================================================================
-- Plan page, seventh shape (2026-12-11) — mirror of
-- supabase/migrations/2026-12-11-plan-7-media.sql. Runs after the section above.
-- ===========================================================================
-- Plan page, seventh shape (decision #15, first amendment; brief VOICE-1-listen-button):
-- a lesson with voice. A recording made outside this repo (one video file:
-- the teacher's slides with a narration) sits in a private storage bucket; a
-- row of plan_media holds a signed address to it, and the page shows
-- „▶ Klausyk pamoką“ on that lesson's task screen.
-- Runs after supabase/migrations/2026-12-10-plan-6-give-back-no-code.sql. See SPEC.md §14.
-- Safe to run twice.
--
-- New: the private bucket plan-media, the table plan_media, and two calls for
-- the page: plan_media_day(p_token, p_learner, p_day) and
-- plan_media_heard(p_token, p_media).
--
-- No change of any existing function or table (plan_day, plan_tick, the
-- stars, the steps, the sign-in and the setup stay as they are). A recording
-- is not a step and gives no stars. As before: nothing in a plan_* table is
-- readable or writable with the anon key; no function returns a hash, a code
-- or a token.

-- Storage ----------------------------------------------------------------------

-- A private bucket: video/mp4 only, at most 50 MB a file. No storage policy is
-- added, so with the anon key nothing in it can be listed or read; a file is
-- reached only through the signed address the maker writes into plan_media.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('plan-media', 'plan-media', false, 52428800, array['video/mp4'])
on conflict (id) do nothing;

-- Tables -----------------------------------------------------------------------

-- One recording of one learner's lesson. ext_key is the lesson's
-- plan_lessons.ext_key (the reader's key, unique per learner), so a recording
-- follows its lesson to whatever day the builder puts it on.
--   kind:        narration (the teacher's slides retold) | intro (a short
--                introduction to a new topic)
--   path:        the object's path in the bucket plan-media
--   url:         a signed address to that object, until url_expires
--   narration:   what the child hears (shown to the parents)
--   reason:      why it was made (shown to the parents)
--   source_hash: of the teacher's file it was made from
--   off:         switched off: the page does not offer it
--   heard_at:    the first time it was played to its end on the page
create table if not exists plan_media (
  id uuid primary key default gen_random_uuid(),
  learner text not null check (learner in ('h','l')),
  ext_key text not null,
  kind text not null default 'narration' check (kind in ('narration','intro')),
  title text,
  path text not null,
  url text not null,
  url_expires timestamptz not null,
  narration text,
  reason text,
  source_hash text,
  off boolean not null default false,
  made_at timestamptz not null default now(),
  heard_at timestamptz,
  unique (learner, ext_key, kind)
);

-- Row level security on, no policy, nothing granted: as the other plan_* tables.
alter table plan_media enable row level security;
revoke all on table plan_media from public, anon, authenticated;

-- RPCs for the page (anon key) ------------------------------------------------

-- plan_media_day: the recordings of the learner's lessons of p_day (any lane):
-- rows that are not off, whose url_expires is still ahead, and whose ext_key
-- is the ext_key of one of the learner's plan_lessons rows of that day.
-- Returns {"media":[{id, lesson_id, kind, title, url, narration, reason,
-- heard_at}]} (an empty list when there is none) or {"error":"auth"}.
create or replace function plan_media_day(p_token text, p_learner text, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  return jsonb_build_object('media', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'lesson_id', l.id, 'kind', m.kind, 'title', m.title,
             'url', m.url, 'narration', m.narration, 'reason', m.reason,
             'heard_at', m.heard_at)
           order by l.sort, l.id, m.kind)
    from plan_media m
    join plan_lessons l on l.learner = m.learner and l.ext_key = m.ext_key
    where m.learner = p_learner
      and l.day = p_day
      and not m.off
      and m.url_expires > now()
  ), '[]'::jsonb));
end;
$$;

-- plan_media_heard: the recording was played to its end. heard_at is set to
-- now() only while it is null (the first time counts). Returns
-- {"ok":true,"heard_at":…}, {"error":"none"} for an unknown id, or
-- {"error":"auth"}.
create or replace function plan_media_heard(p_token text, p_media uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_at timestamptz;
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  update plan_media
    set heard_at = coalesce(heard_at, now())
    where id = p_media
    returning heard_at into v_at;
  if not found then
    return jsonb_build_object('error', 'none');
  end if;

  return jsonb_build_object('ok', true, 'heard_at', v_at);
end;
$$;

-- Who may call what -----------------------------------------------------------
revoke execute on function plan_media_day(text, text, date) from public, anon, authenticated;
revoke execute on function plan_media_heard(text, uuid) from public, anon, authenticated;

grant execute on function plan_media_day(text, text, date) to anon;
grant execute on function plan_media_heard(text, uuid) to anon;

-- the REST layer learns the two new calls at once
notify pgrst, 'reload schema';

-- ===========================================================================
-- Plan page, eighth shape (2026-12-11) — mirror of
-- supabase/migrations/2026-12-11-plan-8-media-off.sql. Runs after the section above.
-- ===========================================================================
-- Plan page, eighth shape (decision #15, third amendment; brief VOICE-4-switch-off):
-- the parents can switch a lesson's recording off, and on again. From step 3
-- of decision #15 a recording reaches the child without a parent having
-- looked at it first; the parents' view shows its text and reason, and now
-- has the switch.
-- Runs after supabase/migrations/2026-12-11-plan-7-media.sql. See SPEC.md §14.
-- Safe to run twice.
--
-- Replaced: plan_media_day(p_token, p_learner, p_day) now returns the
-- switched-off recordings too, and every entry gains "off": true|false.
-- New: plan_media_set(p_token, p_media, p_off).
--
-- No table change (plan_media.off is there since plan-7). No change of
-- plan_day, plan_media_heard, the steps, the stars, the sign-in or the setup.
-- As before: nothing in a plan_* table is readable or writable with the anon
-- key; no function returns a hash, a code or a token.

-- RPCs for the page (anon key) ------------------------------------------------

-- plan_media_day: the recordings of the learner's lessons of p_day (any lane):
-- rows whose url_expires is still ahead and whose ext_key is the ext_key of
-- one of the learner's plan_lessons rows of that day, switched off or not.
-- Returns {"media":[{id, lesson_id, kind, title, url, narration, reason,
-- heard_at, off}]} (an empty list when there is none) or {"error":"auth"}.
-- The page does not offer an entry that is off to the child; the parents'
-- view shows it with „Įjungti“.
create or replace function plan_media_day(p_token text, p_learner text, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  return jsonb_build_object('media', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'lesson_id', l.id, 'kind', m.kind, 'title', m.title,
             'url', m.url, 'narration', m.narration, 'reason', m.reason,
             'heard_at', m.heard_at, 'off', m.off)
           order by l.sort, l.id, m.kind)
    from plan_media m
    join plan_lessons l on l.learner = m.learner and l.ext_key = m.ext_key
    where m.learner = p_learner
      and l.day = p_day
      and m.url_expires > now()
  ), '[]'::jsonb));
end;
$$;

-- plan_media_set: a parent switches a recording off (p_off true) or on again
-- (p_off false). The device token only, no parent code: as with giving a step
-- back, it moves no stars. heard_at is not touched. Returns
-- {"ok":true,"off":…}, {"error":"none"} for an unknown id or a null p_off,
-- or {"error":"auth"}.
create or replace function plan_media_set(p_token text, p_media uuid, p_off boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_off boolean;
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  if p_media is null or p_off is null then
    return jsonb_build_object('error', 'none');
  end if;

  update plan_media
    set off = p_off
    where id = p_media
    returning plan_media.off into v_off;
  if not found then
    return jsonb_build_object('error', 'none');
  end if;

  return jsonb_build_object('ok', true, 'off', v_off);
end;
$$;

-- Who may call what -----------------------------------------------------------
revoke execute on function plan_media_day(text, text, date) from public, anon, authenticated;
revoke execute on function plan_media_set(text, uuid, boolean) from public, anon, authenticated;

grant execute on function plan_media_day(text, text, date) to anon;
grant execute on function plan_media_set(text, uuid, boolean) to anon;

-- the REST layer learns the new call at once
notify pgrst, 'reload schema';

-- ===========================================================================
-- Plan page, ninth shape (2026-12-15) — mirror of
-- supabase/migrations/2026-12-15-plan-9-trainer-done.sql. Runs after the section above.
-- ===========================================================================
-- Plan page, ninth shape (brief UNIFY-1-trainer-link, step 1 of
-- UNIFY-0-trainer-into-plan): a finished trainer set marks its plan stop done
-- at once. Until now the plan learned about a result only when school-sync
-- rebuilt it, a few times a day.
-- Runs after supabase/migrations/2026-12-11-plan-8-media-off.sql. See SPEC.md §14.4.
-- Safe to run twice.
--
-- New: the trigger function plan_trainer_done() and the trigger
-- plan_trainer_done on `results`, after insert, for each row. A result with
-- interrupted = false finds its set's learner in task_sets (never the row's
-- own `learner`, which the client writes), then that learner's card
-- plan_lessons with kind = 'trainer' and ext_key = 'trainer:' || <set id>, and
-- on it turns the steps of kind 'trainer' that are open or ticked into
-- auto_done (ticked_at and every other column stay); approved and auto_done
-- steps are not touched. When a step changed, the card's day is synced
-- (plan_day_sync), so the day's ten come with it. No card, no such step:
-- nothing happens.
--
-- A result is never lost because of the plan: all of the above runs in a
-- block that catches any error and only raises a warning; the trigger always
-- returns the new row unchanged.
--
-- No table change. No change of plan_tick, plan_day_sync, plan_put_day,
-- plan_day, the stars, the sign-in or the setup. The trainer keeps saving
-- results exactly as before.

create or replace function plan_trainer_done()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_learner text;
  v_lesson uuid;
  v_day date;
  v_n int;
begin
  if new.interrupted is distinct from false then
    return new;
  end if;

  begin
    select t.learner into v_learner from task_sets t where t.id = new.task_set_id;

    select l.id, l.day into v_lesson, v_day
    from plan_lessons l
    where l.learner = v_learner and l.kind = 'trainer'
      and l.ext_key = 'trainer:' || new.task_set_id::text;

    if v_lesson is not null then
      update plan_steps s
        set state = 'auto_done'
        where s.lesson_id = v_lesson and s.kind = 'trainer'
          and s.state in ('open', 'ticked');
      get diagnostics v_n = row_count;
      -- every changed step sits on this one card, so one sync of its day
      if v_n > 0 then
        perform plan_day_sync(v_learner, v_day);
      end if;
    end if;
  exception when others then
    raise warning 'plan_trainer_done: result % kept, plan not changed: % (%)',
      new.id, sqlerrm, sqlstate;
  end;

  return new;
end;
$$;

drop trigger if exists plan_trainer_done on results;
create trigger plan_trainer_done
  after insert on results
  for each row execute function plan_trainer_done();

-- Who may call what -----------------------------------------------------------
-- Nobody calls it directly; the trigger runs it as its owner.
revoke execute on function plan_trainer_done() from public, anon, authenticated;

-- ===========================================================================
-- Plan page, tenth shape (2026-12-15) — mirror of
-- supabase/migrations/2026-12-15-plan-10-old-bonus.sql. Runs after the section above.
-- ===========================================================================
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

-- ===========================================================================
-- Plan page, eleventh shape (2026-12-17) — mirror of
-- supabase/migrations/2026-12-17-plan-11-overview.sql. Runs after the section above.
-- ===========================================================================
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

-- ===========================================================================
-- Plan page, twelfth shape (2026-12-17) — mirror of
-- supabase/migrations/2026-12-17-plan-12-week-left.sql. Runs after the section above.
-- ===========================================================================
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

-- ===========================================================================
-- Plan page, thirteenth shape (2026-12-18) — mirror of
-- supabase/migrations/2026-12-18-plan-13-tests.sql. Runs after the section above.
-- ===========================================================================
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

-- ===========================================================================
-- Plan page, fourteenth shape (2026-12-21) — mirror of
-- supabase/migrations/2026-12-21-plan-14-put-off.sql. Runs after the section above.
-- ===========================================================================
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

-- ===========================================================================
-- The trainer through the signed-in device, step 1 (2026-12-21) — mirror of
-- supabase/migrations/2026-12-21-trainer-1-device.sql. Runs after the section above.
-- ===========================================================================
-- The trainer through the signed-in device, step 1 of 2 (decision #22, brief
-- SEC-1). Adds the functions the trainer calls with the plan page's device
-- token (SPEC.md §6, §14.3) and counts wrong codes per caller. Everything the
-- trainer used before stays as it was; step 2 closes it:
-- supabase/migrations/2026-12-21-trainer-2-close.sql, applied separately.
-- Runs after supabase/migrations/2026-12-21-plan-14-put-off.sql.
-- Safe to run twice.
--
-- New, for the page (anon), each behind plan_device_ok; a bad or revoked token
-- gets {"error":"auth"} and nothing else happens:
--   trainer_sets(p_token, p_learner, p_day)        the day's sets
--   trainer_stars(p_token, p_learner)              the stars total
--   trainer_save(p_token, p_learner, p_set, p_answers, p_duration, p_interrupted)
--                                                  a result, checked, written
--   trainer_record(p_token, p_set)                 stars, streak, badges, chest
--   trainer_chest_ready(p_token, p_set)            an unopened chest?
--   trainer_chest_open(p_token, p_set, p_pick)     opens it
--   trainer_week_stats(p_token, p_learner)         the Saturday card's numbers
--   trainer_week_status(p_token, p_learner)        done or not, per day
-- New, internal: trainer_result_put (the checks and the insert; takes "today",
-- so it can be tested on any day), plan_caller_hash.
-- Changed: plan_code_check (same signature, same answers).
-- All page functions are volatile, so the REST layer takes them by POST only
-- and a token never sits in an address.

-- Wrong codes, per caller -----------------------------------------------------

-- The salt of the callers' hashes: random, made here, never returned.
alter table plan_access add column if not exists caller_salt text not null
  default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

-- Who tried: a salted hash, never the address. Null on rows older than this.
alter table plan_attempts add column if not exists caller_hash text;

-- The caller's address comes from the `cf-connecting-ip` request header:
-- Supabase's docs read the client's address from it inside a database function
-- and say the platform sets it on every request
-- (https://supabase.com/docs/guides/api/query-plans). `x-forwarded-for` is not
-- used: its first entry can come from the caller. An IPv6 address counts by
-- its /64, the part one household gets. No header or an unreadable one: all
-- such calls count as one caller.
create or replace function plan_caller_hash()
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_ip inet;
  v_who text := 'none';
begin
  begin
    v_ip := nullif(btrim(nullif(current_setting('request.headers', true), '')::json
                         ->> 'cf-connecting-ip'), '')::inet;
    if v_ip is not null then
      v_who := case when family(v_ip) = 6
                    then network(set_masklen(v_ip, 64))::text else host(v_ip) end;
    end if;
  exception when others then
    v_who := 'none';
  end;
  return (select encode(sha256(convert_to(a.caller_salt || ':' || v_who, 'UTF8')), 'hex')
          from plan_access a where a.id = 1);
end;
$$;

-- The one code check, used by every RPC that takes a code.
-- Returns 'ok', 'bad' or 'locked'. Rate limit, per kind of code, over the last
-- 15 minutes: 8 wrong codes from one caller lock that caller; 20 wrong codes
-- from all callers together lock everybody. Locked = the code is not looked
-- at. Every call writes one plan_attempts row and first deletes the rows older
-- than 7 days (of every kind), so the table stays small. Calls of one kind run
-- one at a time, so parallel guesses cannot get past the counts.
create or replace function plan_code_check(p_kind text, p_code text)
returns text
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_caller text := plan_caller_hash();
  v_mine int;
  v_all int;
  v_hash text;
  v_ok boolean;
begin
  perform pg_advisory_xact_lock(hashtext('plan_attempts:' || p_kind));

  delete from plan_attempts a where a.at < now() - interval '7 days';

  select count(*) filter (where a.caller_hash = v_caller), count(*)
    into v_mine, v_all
  from plan_attempts a
  where a.kind = p_kind and a.ok = false
    and a.at > now() - interval '15 minutes';
  if v_mine >= 8 or v_all >= 20 then
    insert into plan_attempts (kind, ok, caller_hash) values (p_kind, null, v_caller);
    return 'locked';
  end if;

  select case p_kind when 'setup' then a.setup_hash
                     when 'family' then a.family_hash
                     when 'parent' then a.parent_hash end
    into v_hash
  from plan_access a where a.id = 1;

  v_ok := v_hash is not null and p_code is not null and p_code <> ''
          and crypt(p_code, v_hash) = v_hash;
  insert into plan_attempts (kind, ok, caller_hash) values (p_kind, v_ok, v_caller);
  return case when v_ok then 'ok' else 'bad' end;
end;
$$;

-- Reading ---------------------------------------------------------------------

-- The learner's sets of one day, whole rows as the page uses them; a day after
-- tomorrow (Vilnius) gives an empty list.
create or replace function trainer_sets(p_token text, p_learner text, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;
  return jsonb_build_object('sets', coalesce((
    select jsonb_agg(to_jsonb(t) order by t.created_at, t.subject)
    from task_sets t
    where t.learner = p_learner and t.scheduled_date = p_day
      and t.scheduled_date <= (now() at time zone 'Europe/Vilnius')::date + 1), '[]'::jsonb));
end;
$$;

create or replace function trainer_stars(p_token text, p_learner text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;
  return jsonb_build_object('total_stars',
    (select p.total_stars from progress p where p.learner = p_learner));
end;
$$;

create or replace function trainer_week_stats(p_token text, p_learner text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;
  return weekly_stats(p_learner);
end;
$$;

create or replace function trainer_week_status(p_token text, p_learner text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;
  return jsonb_build_object('days', week_status(p_learner));
end;
$$;

create or replace function trainer_chest_ready(p_token text, p_set uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;
  return jsonb_build_object('ready', chest_ready(p_set));
end;
$$;

-- Writing ---------------------------------------------------------------------

-- The checks on a result and the insert. Internal; p_today is the Vilnius
-- date. {"ok":true}, or {"error":…} and no row:
--   'set'      no such set, not this learner's, or its day is after tomorrow;
--   'size'     the answers take more than 131072 bytes as text (the only part
--              of a row that can grow);
--   'answers'  not an array, longer than the set's items, an entry that points
--              at no item of the set, two entries for one item, or a field the
--              statistics read that is not of its kind (seconds and
--              words_per_minute: at most 9 digits, then at most 20 after the
--              point);
--   'limit'    the set already has 20 rows from the last 24 hours.
-- correct_count and total_autochecked are counted here from the answers, by
-- the page's own rule (right = true; checked = anything but null), and
-- submitted_at is the server's time.
create or replace function trainer_result_put(p_learner text, p_set uuid, p_answers jsonb,
                                              p_duration int, p_interrupted boolean,
                                              p_today date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_set task_sets%rowtype;
begin
  -- one at a time per set, so the count below holds
  select * into v_set from task_sets t where t.id = p_set for update;
  if v_set.id is null or v_set.learner is distinct from p_learner
     or v_set.scheduled_date > p_today + 1 then
    return jsonb_build_object('error', 'set');
  end if;

  if octet_length(p_answers::text) > 131072 then
    return jsonb_build_object('error', 'size');
  end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'array'
     or jsonb_typeof(v_set.items) <> 'array' then
    return jsonb_build_object('error', 'answers');
  end if;
  if jsonb_array_length(p_answers) > jsonb_array_length(v_set.items)
     or (select count(*) <> count(distinct a->>'item_id')
         from jsonb_array_elements(p_answers) a)
     or exists (
       select 1 from jsonb_array_elements(p_answers) a
       where not exists (select 1 from jsonb_array_elements(v_set.items) i
                         where i->>'id' = a->>'item_id')
          or coalesce(jsonb_typeof(a->'correct'), 'null') not in ('boolean', 'null')
          or coalesce(jsonb_typeof(a->'rushed'), 'null') not in ('boolean', 'null')
          or coalesce(a->>'stars', '0') !~ '^[0-9]{1,3}$'
          or coalesce(a->>'seconds', '0') !~ '^-?[0-9]{1,9}([.][0-9]{1,20})?$'
          or coalesce(a->'answer'->>'words_per_minute', '0') !~ '^[0-9]{1,9}([.][0-9]{1,20})?$'
          or coalesce(jsonb_typeof(a->'answer'->'error_words'), 'array') <> 'array') then
    return jsonb_build_object('error', 'answers');
  end if;

  if (select count(*) from results r
      where r.task_set_id = p_set
        and r.submitted_at > now() - interval '24 hours') >= 20 then
    return jsonb_build_object('error', 'limit');
  end if;

  insert into results (task_set_id, answers, correct_count, total_autochecked,
                       duration_seconds, interrupted, learner, submitted_at)
  select p_set, p_answers,
         (count(*) filter (where a->'correct' = 'true'::jsonb))::int,
         (count(*) filter (where a->'correct' is distinct from 'null'::jsonb))::int,
         greatest(coalesce(p_duration, 0), 0), coalesce(p_interrupted, true),
         v_set.learner, now()
  from jsonb_array_elements(p_answers) a;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function trainer_save(p_token text, p_learner text, p_set uuid,
                                        p_answers jsonb, p_duration int,
                                        p_interrupted boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;
  return trainer_result_put(p_learner, p_set, p_answers, p_duration, p_interrupted,
                            (now() at time zone 'Europe/Vilnius')::date);
end;
$$;

-- trainer_record: record_progress (SPEC.md §7.1) behind the token, with two
-- differences: a set pays at most 2 stars per item of that set (before a
-- „Dviguba diena“ doubles it), and the "first week" badge counts different
-- finished sets, not rows. Returns
--   {total_stars, streak, badges, new_badges, set_stars, chest_ready, doubled,
--    replay}, or {"error":"none"} when the set has no result.
create or replace function trainer_record(p_token text, p_set uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result results%rowtype;
  v_progress progress%rowtype;
  v_learner text;
  v_set_date date;
  v_items jsonb;
  v_today date := (now() at time zone 'Europe/Vilnius')::date;
  v_stars int;
  v_mult int := 1;
  v_replay boolean;
  v_chest jsonb;
  v_streak int := 0;
  v_day record;
  v_new_badges jsonb := '[]'::jsonb;
  v_completed_count int;
  v_quickmath_fast_count int;
  v_has_perfect boolean;
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;

  -- Serialise all calls for one set: a concurrent call waits here and then sees
  -- the first call's committed stars_credited, so a set can't be credited twice.
  select t.learner, t.scheduled_date, t.items into v_learner, v_set_date, v_items
  from task_sets t where t.id = p_set for update;

  select * into v_result
  from results r
  where r.task_set_id = p_set
  order by r.interrupted, r.submitted_at desc
  limit 1;
  if v_result.id is null then
    return jsonb_build_object('error', 'none');
  end if;

  -- Only a completed result can earn (decision #6). The pick above prefers
  -- completed rows, so an interrupted one here means the set has none.
  if v_result.interrupted then
    select * into v_progress from progress p where p.learner = v_learner;
    return jsonb_build_object(
      'total_stars', v_progress.total_stars, 'streak', v_progress.streak,
      'badges', v_progress.badges, 'new_badges', '[]'::jsonb, 'set_stars', 0,
      'chest_ready', false, 'doubled', false, 'replay', false);
  end if;

  v_replay := exists (select 1 from results r
                      where r.task_set_id = p_set and r.id <> v_result.id
                        and r.stars_credited and not r.interrupted);

  -- Recomputed from the stored answers: a correct answer is worth 0 to 2,
  -- anything else 0; the set at most 2 per item.
  select least(coalesce(sum(
    case when (a->>'correct')::boolean is true
         then least(greatest(coalesce((a->>'stars')::int, 0), 0), 2)
         else 0 end
  ), 0), 2 * jsonb_array_length(v_items))::int into v_stars
  from jsonb_array_elements(v_result.answers) a;

  if v_result.stars_credited then
    -- already credited (e.g. duplicate call after a reload): nothing changes;
    -- a chest that was rolled but not opened yet can still be resumed
    select * into v_progress from progress p where p.learner = v_learner;
    return jsonb_build_object(
      'total_stars', v_progress.total_stars, 'streak', v_progress.streak,
      'badges', v_progress.badges, 'new_badges', '[]'::jsonb,
      'set_stars', case when v_replay then 0 else v_stars * v_result.stars_multiplier end,
      'chest_ready', v_result.chest_reward is not null and not (v_result.chest_reward ? 'pick'),
      'doubled', v_result.stars_multiplier > 1 and not v_replay,
      'replay', v_replay);
  end if;

  -- „Dviguba diena“ (§7.4): a chest on an earlier day flagged this set's date.
  if not v_replay
     and exists (select 1 from progress p where p.learner = v_learner and p.double_on = v_set_date) then
    v_mult := 2;
  end if;

  -- One chest per set, its three rewards rolled now from the result id.
  if not exists (select 1 from results r
                 where r.task_set_id = p_set and r.chest_reward is not null) then
    v_chest := jsonb_build_object('rolls', jsonb_build_array(
      chest_roll(v_result.id, 1), chest_roll(v_result.id, 2), chest_roll(v_result.id, 3)));
  end if;

  update results
    set stars_credited = true, stars_multiplier = v_mult, chest_reward = v_chest
    where id = v_result.id;

  -- streak: walk this learner's scheduled days backward from today, counting
  -- while each has a completed set; an unfinished today is skipped.
  for v_day in (
    select d.scheduled_date,
      exists(
        select 1 from results r2
        join task_sets t2 on t2.id = r2.task_set_id
        where t2.scheduled_date = d.scheduled_date and t2.learner = v_learner and r2.interrupted = false
      ) as completed
    from (select distinct scheduled_date from task_sets where scheduled_date <= v_today and learner = v_learner) d
    order by d.scheduled_date desc
  ) loop
    if v_day.completed then
      v_streak := v_streak + 1;
    elsif v_day.scheduled_date = v_today then
      continue;
    else
      exit;
    end if;
  end loop;

  select * into v_progress from progress p where p.learner = v_learner;

  select count(distinct r.task_set_id) into v_completed_count
  from results r join task_sets t on t.id = r.task_set_id
  where r.interrupted = false and t.learner = v_learner;

  select count(*) into v_quickmath_fast_count
  from results r
  join task_sets t on t.id = r.task_set_id
  cross join lateral jsonb_array_elements(r.answers) ans
  join lateral jsonb_array_elements(t.items) itm on itm->>'id' = ans->>'item_id'
  where t.learner = v_learner
    and itm->>'type' = 'quick_math'
    and (ans->>'correct')::boolean is true
    and (ans->>'seconds')::numeric < 5;

  select exists(
    select 1 from results r join task_sets t on t.id = r.task_set_id
    where r.interrupted = false and t.learner = v_learner
      and r.total_autochecked > 0 and r.correct_count = r.total_autochecked
  ) into v_has_perfect;

  if v_completed_count >= 5 and not (v_progress.badges @> '["pirma_savaite"]') then
    v_new_badges := v_new_badges || '["pirma_savaite"]'::jsonb;
  end if;
  if v_quickmath_fast_count >= 20 and not (v_progress.badges @> '["daugybos_meistras"]') then
    v_new_badges := v_new_badges || '["daugybos_meistras"]'::jsonb;
  end if;
  if v_has_perfect and not (v_progress.badges @> '["be_klaidu"]') then
    v_new_badges := v_new_badges || '["be_klaidu"]'::jsonb;
  end if;
  if v_streak >= 5 and not (v_progress.badges @> '["savaites_ugnis"]') then
    v_new_badges := v_new_badges || '["savaites_ugnis"]'::jsonb;
  end if;

  update progress p
    set total_stars = p.total_stars + case when v_replay then 0 else v_stars * v_mult end,
        streak = v_streak,
        badges = (
          select coalesce(jsonb_agg(distinct b), '[]'::jsonb)
          from jsonb_array_elements_text(p.badges || v_new_badges) b
        ),
        updated_at = now()
    where p.learner = v_learner
    returning * into v_progress;

  return jsonb_build_object(
    'total_stars', v_progress.total_stars, 'streak', v_progress.streak,
    'badges', v_progress.badges, 'new_badges', v_new_badges,
    'set_stars', case when v_replay then 0 else v_stars * v_mult end,
    'chest_ready', v_chest is not null, 'doubled', v_mult > 1, 'replay', v_replay);
end;
$$;

-- open_chest behind the token: {reward_type, reward_stars, total_stars, double_on}.
create or replace function trainer_chest_open(p_token text, p_set uuid, p_pick int)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not plan_device_ok(p_token) then
    return jsonb_build_object('error', 'auth');
  end if;
  return (select to_jsonb(o) from open_chest(p_set, p_pick) o);
end;
$$;

-- Who may call what -----------------------------------------------------------
revoke execute on function
  plan_caller_hash(), plan_code_check(text, text),
  trainer_result_put(text, uuid, jsonb, int, boolean, date),
  trainer_sets(text, text, date), trainer_stars(text, text),
  trainer_save(text, text, uuid, jsonb, int, boolean), trainer_record(text, uuid),
  trainer_chest_ready(text, uuid), trainer_chest_open(text, uuid, int),
  trainer_week_stats(text, text), trainer_week_status(text, text)
  from public, anon, authenticated;

grant execute on function
  trainer_sets(text, text, date), trainer_stars(text, text),
  trainer_save(text, text, uuid, jsonb, int, boolean), trainer_record(text, uuid),
  trainer_chest_ready(text, uuid), trainer_chest_open(text, uuid, int),
  trainer_week_stats(text, text), trainer_week_status(text, text)
  to anon;

-- ===========================================================================
-- The trainer through the signed-in device, step 2 (2026-12-21) — mirror of
-- supabase/migrations/2026-12-21-trainer-2-close.sql. Runs after the section above.
-- ===========================================================================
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

-- ===========================================================================
-- Plan page, fifteenth shape (2026-12-28) — mirror of
-- supabase/migrations/2026-12-28-plan-15-practice.sql. Runs after the section above.
-- ===========================================================================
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
