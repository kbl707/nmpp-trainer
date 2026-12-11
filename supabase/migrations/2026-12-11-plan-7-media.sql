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
