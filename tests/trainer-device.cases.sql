-- Cases for supabase/migrations/2026-12-21-trainer-1-device.sql (and, when it
-- is applied too, 2026-12-21-trainer-2-close.sql). Run after the migration,
-- inside one transaction that is rolled back.
--
-- One block. It ALWAYS ends in an error, so nothing it wrote can stay even
-- without the rollback: "ALL PASSED: n cases (after step 1|2)" is the good
-- answer; "FAILED: …" lists the cases that did not hold.
-- Made-up rows on days in 2099 only; made-up tokens; documentation addresses.
-- Needs fewer than 11 real wrong family codes in the last 15 minutes.
do $cases$
declare
  ok_ text[] := '{}';
  bad_ text[] := '{}';
  tok constant text := repeat('ab', 24);
  off_ constant text := repeat('cd', 24);
  d constant date := '2099-01-05';
  s1 uuid; s2 uuid; s3 uuid; s4 uuid; s5 uuid; s6 uuid; les uuid;
  good constant jsonb := '[{"item_id":"a","correct":true,"stars":2,"seconds":3},
                           {"item_id":"b","correct":false,"stars":0,"seconds":4,"attempts":4},
                           {"item_id":"c","correct":null,"stars":0,"seconds":5,"answer":null}]';
  items3 constant jsonb := '[{"id":"a","type":"quick_math"},{"id":"b","type":"choice"},{"id":"c","type":"passage"}]';
  r jsonb; q jsonb; n int; before_ int; row_ results%rowtype; closed boolean; f text; t text; i int;
  page_fns constant text[] := array[
    'trainer_sets(text,text,date)', 'trainer_stars(text,text)',
    'trainer_save(text,text,uuid,jsonb,int,boolean)', 'trainer_record(text,uuid)',
    'trainer_chest_ready(text,uuid)', 'trainer_chest_open(text,uuid,int)',
    'trainer_week_stats(text,text)', 'trainer_week_status(text,text)'];
  inner_fns constant text[] := array[
    'trainer_result_put(text,uuid,jsonb,int,boolean,date)', 'plan_caller_hash()',
    'plan_code_check(text,text)', 'plan_device_ok(text)'];
  old_fns constant text[] := array[
    'record_progress(uuid)', 'add_stars(uuid,int)', 'chest_ready(uuid)',
    'open_chest(uuid,int)', 'weekly_stats(text)', 'week_status(text)'];
begin
  insert into plan_devices (token_hash, label, revoked) values
    (encode(sha256(convert_to(tok, 'UTF8')), 'hex'), 'case', false),
    (encode(sha256(convert_to(off_, 'UTF8')), 'hex'), 'case off', true);
  insert into task_sets (scheduled_date, subject, title, items, learner) values (d, 'matematika', 'case 1', items3, 'h') returning id into s1;
  insert into task_sets (scheduled_date, subject, title, items, learner) values (d + 1, 'matematika', 'case 2', items3, 'h') returning id into s2;
  insert into task_sets (scheduled_date, subject, title, items, learner) values (d + 2, 'matematika', 'case 3', items3, 'h') returning id into s3;
  insert into task_sets (scheduled_date, subject, title, items, learner) values (d, 'lietuviu', 'case 4', items3, 'l') returning id into s4;
  insert into task_sets (scheduled_date, subject, title, items, learner) values (d, 'gamta', 'case 5', '[{"id":"a"},{"id":"b"}]', 'h') returning id into s5;
  insert into task_sets (scheduled_date, subject, title, items, learner) values (d, 'anglu', 'case 6', items3, 'h') returning id into s6;
  insert into plan_lessons (learner, day, subject, kind, ext_key, title) values ('h', d, 'matematika', 'trainer', 'trainer:' || s1, 'case') returning id into les;
  insert into plan_steps (lesson_id, step_key, kind, label, confirm) values (les, 'trainer', 'trainer', 'case', 'auto');

  -- the token -----------------------------------------------------------------
  foreach t in array array[null, '', 'x', repeat('00', 24), off_] loop
    foreach r in array array[
      trainer_sets(t, 'h', d), trainer_stars(t, 'h'), trainer_save(t, 'h', s1, good, 60, false),
      trainer_record(t, s1), trainer_chest_ready(t, s1), trainer_chest_open(t, s1, 1),
      trainer_week_stats(t, 'h'), trainer_week_status(t, 'h')] loop
      if r = '{"error":"auth"}' then ok_ := ok_ || 'auth'::text;
      else bad_ := bad_ || format('token %L got %s', left(t, 4), left(r::text, 80)); end if;
    end loop;
  end loop;

  -- reading ------------------------------------------------------------------
  r := trainer_sets(tok, 'h', d);
  if r = '{"sets":[]}' then ok_ := ok_ || 'far day'::text; else bad_ := bad_ || 'a day after tomorrow is not empty'::text; end if;
  r := trainer_stars(tok, 'h');
  if r->'total_stars' = (select to_jsonb(total_stars) from progress where learner = 'h') then ok_ := ok_ || 'stars'::text; else bad_ := bad_ || 'trainer_stars'::text; end if;
  if trainer_week_stats(tok, 'l') = weekly_stats('l') then ok_ := ok_ || 'week stats'::text; else bad_ := bad_ || 'trainer_week_stats'::text; end if;
  if trainer_week_status(tok, 'l') = jsonb_build_object('days', week_status('l')) then ok_ := ok_ || 'week status'::text; else bad_ := bad_ || 'trainer_week_status'::text; end if;

  -- a written result: refused, and no row ---------------------------------------
  r := trainer_save(tok, 'h', s1, good, 60, false); -- the real today: 2099 is after tomorrow
  if r = '{"error":"set"}' then ok_ := ok_ || 'save far'::text; else bad_ := bad_ || ('trainer_save on 2099: ' || r)::text; end if;
  for f, r, q in
    select * from (values
      ('after tomorrow',    '{"error":"set"}'::jsonb,     trainer_result_put('h', s3, good, 60, false, d)),
      ('other learner',     '{"error":"set"}'::jsonb,     trainer_result_put('l', s1, good, 60, false, d)),
      ('no learner',        '{"error":"set"}'::jsonb,     trainer_result_put(null, s1, good, 60, false, d)),
      ('no such set',       '{"error":"set"}'::jsonb,     trainer_result_put('h', gen_random_uuid(), good, 60, false, d)),
      ('null answers',      '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, null, 60, false, d)),
      ('an object',         '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, '{}', 60, false, d)),
      ('entries not objects', '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, '[1,"a"]', 60, false, d)),
      ('one too many',      '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, good || good->0, 60, false, d)),
      ('item twice',        '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, '[{"item_id":"a","correct":true},{"item_id":"a","correct":true}]', 60, false, d)),
      ('not of the set',    '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, '[{"item_id":"z","correct":true}]', 60, false, d)),
      ('no item id',        '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, '[{"correct":true}]', 60, false, d)),
      ('correct not boolean', '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, '[{"item_id":"a","correct":"x"}]', 60, false, d)),
      ('stars not a number', '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, '[{"item_id":"a","correct":true,"stars":"many"}]', 60, false, d)),
      ('seconds not a number', '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, '[{"item_id":"a","correct":true,"seconds":"x"}]', 60, false, d)),
      ('seconds, 21 after the point', '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, format('[{"item_id":"a","correct":true,"seconds":3.%s}]', repeat('1', 21))::jsonb, 60, false, d)),
      ('words_per_minute, 21 after the point', '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, format('[{"item_id":"c","correct":null,"answer":{"words_per_minute":90.%s}}]', repeat('1', 21))::jsonb, 60, false, d)),
      ('error_words not a list', '{"error":"answers"}'::jsonb, trainer_result_put('h', s1, '[{"item_id":"a","correct":null,"answer":{"error_words":null}}]', 60, false, d)),
      ('too large',         '{"error":"size"}'::jsonb,    trainer_result_put('h', s1, jsonb_build_array(jsonb_build_object('item_id', 'a', 'answer', repeat('x', 131072))), 60, false, d))
    ) v(a, b, c) loop
    if q = r then ok_ := ok_ || f; else bad_ := bad_ || format('%s: %s', f, q); end if;
  end loop;
  select count(*) into n from results where task_set_id in (s1, s2, s3, s4, s5, s6);
  if n = 0 then ok_ := ok_ || 'no rows'::text; else bad_ := bad_ || 'a refused result left a row'::text; end if;

  -- a set without a result
  if trainer_record(tok, s1) = '{"error":"none"}' then ok_ := ok_ || 'record none'::text; else bad_ := bad_ || 'record without a result'::text; end if;

  -- an interrupted result earns nothing
  select total_stars into before_ from progress where learner = 'h';
  r := trainer_result_put('h', s6, good, 60, true, d);
  q := trainer_record(tok, s6);
  if r = '{"ok":true}' and (q->>'set_stars')::int = 0 and q->'chest_ready' = 'false' and (q->>'total_stars')::int = before_
    then ok_ := ok_ || 'interrupted'::text; else bad_ := bad_ || ('interrupted: ' || q)::text; end if;

  -- a good result: written, counted here, the server's time, the plan's stop done
  r := trainer_result_put('h', s1, good, -5, false, d);
  select * into row_ from results where task_set_id = s1;
  if r = '{"ok":true}' and row_.correct_count = 1 and row_.total_autochecked = 2 and row_.duration_seconds = 0
     and row_.submitted_at = now() and row_.learner = 'h' and not row_.interrupted and not row_.stars_credited
    then ok_ := ok_ || 'written'::text; else bad_ := bad_ || ('written: ' || r || row_to_json(row_))::text; end if;
  if (select state from plan_steps where lesson_id = les) = 'auto_done' then ok_ := ok_ || 'plan stop'::text; else bad_ := bad_ || 'the plan stop is not done'::text; end if;
  if trainer_result_put('h', s2, good, 60, false, d) = '{"ok":true}' then ok_ := ok_ || 'tomorrow'::text; else bad_ := bad_ || 'tomorrow''s set refused'::text; end if;
  if trainer_result_put('h', s2, format('[{"item_id":"a","correct":true,"seconds":3.%s}]', repeat('1', 20))::jsonb, 60, false, d) = '{"ok":true}'
    then ok_ := ok_ || 'seconds, 20 after the point'::text; else bad_ := bad_ || 'seconds with 20 after the point refused'::text; end if;
  if trainer_result_put('h', s2, format('[{"item_id":"c","correct":null,"answer":{"words_per_minute":90.%s}}]', repeat('1', 20))::jsonb, 60, false, d) = '{"ok":true}'
    then ok_ := ok_ || 'words_per_minute, 20 after the point'::text; else bad_ := bad_ || 'words_per_minute with 20 after the point refused'::text; end if;
  if trainer_result_put('l', s4, good, 60, false, d) = '{"ok":true}' then ok_ := ok_ || 'l'::text; else bad_ := bad_ || 'l refused'::text; end if;

  -- stars, chest
  q := trainer_record(tok, s1);
  if (q->>'set_stars')::int = 2 and (q->>'total_stars')::int = before_ + 2 and q->'chest_ready' = 'true' and q->'replay' = 'false'
    then ok_ := ok_ || 'record'::text; else bad_ := bad_ || ('record: ' || q)::text; end if;
  q := trainer_record(tok, s1);
  if (q->>'total_stars')::int = before_ + 2 and q->'chest_ready' = 'true' then ok_ := ok_ || 'record twice'::text; else bad_ := bad_ || ('record twice: ' || q)::text; end if;
  if trainer_chest_ready(tok, s1) = '{"ready":true}' then ok_ := ok_ || 'chest ready'::text; else bad_ := bad_ || 'chest not ready'::text; end if;
  r := trainer_chest_open(tok, s1, 2);
  q := trainer_chest_open(tok, s1, 3);
  if r = q and r->>'reward_type' in ('stars', 'double') and (r->>'total_stars')::int = before_ + 2 + (r->>'reward_stars')::int
    then ok_ := ok_ || 'chest once'::text; else bad_ := bad_ || format('chest: %s then %s', r, q); end if;
  if trainer_chest_ready(tok, s1) = '{"ready":false}' then ok_ := ok_ || 'chest opened'::text; else bad_ := bad_ || 'chest still ready'::text; end if;
  perform trainer_result_put('h', s1, good, 60, false, d);
  -- same moment as the first row, so either may be picked: no second payment
  select total_stars into n from progress where learner = 'h';
  q := trainer_record(tok, s1);
  if (q->>'total_stars')::int = n then ok_ := ok_ || 'replay pays nothing'::text; else bad_ := bad_ || ('replay: ' || q)::text; end if;

  -- the cap: a stored row with more right answers than the set has items
  insert into results (task_set_id, answers, correct_count, total_autochecked, duration_seconds, interrupted, learner)
  select s5, jsonb_agg('{"item_id":"a","correct":true,"stars":2,"seconds":9}'::jsonb), 30, 30, 60, false, 'h' from generate_series(1, 30);
  q := trainer_record(tok, s5);
  if (q->>'set_stars')::int = 4 then ok_ := ok_ || 'cap'::text; else bad_ := bad_ || ('cap: ' || q)::text; end if;

  -- 20 rows of one set in 24 hours (s4 has one)
  for i in 2..20 loop
    if trainer_result_put('l', s4, good, 60, i % 2 = 0, d) <> '{"ok":true}' then bad_ := bad_ || format('row %s refused', i); end if;
  end loop;
  if trainer_result_put('l', s4, good, 60, false, d) = '{"error":"limit"}' then ok_ := ok_ || 'limit'::text; else bad_ := bad_ || 'the 21st row was taken'::text; end if;

  -- wrong codes per caller ------------------------------------------------------
  perform set_config('request.headers', '{"cf-connecting-ip":"192.0.2.1","x-forwarded-for":"198.51.100.1, 192.0.2.1"}', true);
  for i in 1..8 loop
    if plan_login('case-wrong-code', 'case') is not null then bad_ := bad_ || format('wrong code %s: locked or let in', i); end if;
  end loop;
  perform set_config('request.headers', '{"cf-connecting-ip":"192.0.2.1","x-forwarded-for":"198.51.100.77"}', true);
  if plan_login('case-wrong-code', 'case') = 'locked' then ok_ := ok_ || 'caller locked'::text; else bad_ := bad_ || 'the 9th try is not locked'::text; end if;
  perform set_config('request.headers', '{"cf-connecting-ip":"192.0.2.2"}', true);
  if plan_login('case-wrong-code', 'case') is null then ok_ := ok_ || 'other caller free'::text; else bad_ := bad_ || 'another caller is locked'::text; end if;
  t := plan_caller_hash();
  perform set_config('request.headers', '{"cf-connecting-ip":"2001:db8:1:2::1"}', true); f := plan_caller_hash();
  perform set_config('request.headers', '{"cf-connecting-ip":"2001:db8:1:2:ffff::9"}', true);
  if f = plan_caller_hash() and f <> t and f ~ '^[0-9a-f]{64}$' then ok_ := ok_ || 'one /64'::text; else bad_ := bad_ || 'IPv6 callers'::text; end if;
  perform set_config('request.headers', '{"cf-connecting-ip":"not an address"}', true); f := plan_caller_hash();
  perform set_config('request.headers', '', true);
  if f = plan_caller_hash() and f <> t then ok_ := ok_ || 'no address'::text; else bad_ := bad_ || 'callers without an address'::text; end if;
  -- all callers together: filled up to 19, a new caller is let through (its own
  -- wrong code is the 20th); at 20 the next new caller is locked
  select count(*) into n from plan_attempts a
  where a.kind = 'family' and a.ok = false and a.at > now() - interval '15 minutes';
  insert into plan_attempts (kind, ok, caller_hash) select 'family', false, 'case' || g from generate_series(1, 19 - n) g;
  perform set_config('request.headers', '{"cf-connecting-ip":"192.0.2.3"}', true);
  if plan_login('case-wrong-code', 'case') is null then ok_ := ok_ || '19 from others'::text; else bad_ := bad_ || '19 wrong codes from others lock a new caller'::text; end if;
  perform set_config('request.headers', '{"cf-connecting-ip":"192.0.2.4"}', true);
  if plan_login('case-wrong-code', 'case') = 'locked' then ok_ := ok_ || 'ceiling'::text; else bad_ := bad_ || 'no ceiling for all callers'::text; end if;

  -- who may run what -------------------------------------------------------------
  closed := not has_table_privilege('anon', 'task_sets', 'select');
  foreach f in array page_fns loop
    if has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute')
      then ok_ := ok_ || f; else bad_ := bad_ || ('grants of ' || f); end if;
  end loop;
  foreach f in array inner_fns loop
    if has_function_privilege('anon', f, 'execute') then bad_ := bad_ || ('anon may run ' || f); else ok_ := ok_ || f; end if;
  end loop;
  foreach f in array old_fns loop
    if has_function_privilege('anon', f, 'execute') = closed then bad_ := bad_ || ('grants of the old ' || f); else ok_ := ok_ || f; end if;
  end loop;
  if has_table_privilege('anon', 'progress', 'select') = closed
     or has_column_privilege('anon', 'results', 'answers', 'insert') = closed
     or exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename in ('task_sets', 'progress', 'results')) = closed
    then bad_ := bad_ || 'table grants or policies'::text; else ok_ := ok_ || 'tables'::text; end if;
  if has_table_privilege('anon', 'results', 'select') or has_table_privilege('anon', 'plan_access', 'select')
    then bad_ := bad_ || 'anon reads a closed table'::text; else ok_ := ok_ || 'closed tables'::text; end if;

  if cardinality(bad_) > 0 then
    raise exception 'FAILED: %', array_to_string(bad_, ' | ');
  end if;
  raise exception 'ALL PASSED: % cases (after step %)', cardinality(ok_), case when closed then 2 else 1 end;
end
$cases$;
