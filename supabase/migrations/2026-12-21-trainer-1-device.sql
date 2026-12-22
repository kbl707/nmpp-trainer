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
