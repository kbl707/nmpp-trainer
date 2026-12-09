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
