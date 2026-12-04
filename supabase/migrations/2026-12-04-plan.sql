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
