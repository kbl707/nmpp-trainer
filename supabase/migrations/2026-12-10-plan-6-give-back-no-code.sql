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
