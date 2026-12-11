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
