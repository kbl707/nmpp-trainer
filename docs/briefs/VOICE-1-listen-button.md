# VOICE-1-listen-button — a lesson with voice plays on the plan page

Brief date: 2026-12-10 · decision #15 · Repo: **nmpp-trainer**, branch
`voice-1-listen-button` · Executor: Opus · Size: M · Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #15 and decision #8 in
`docs/decisions.md`, `SPEC.md` §14 (the plan page: the functions' table, the
child's task screen, the parents' panel, the mock data), `planas/index.html`
(the Content-Security-Policy line), `planas/plan.js` (`rpc`, the mock
answers, `load`, `taskScreen`, `renderParents`), `planas/plan-core.js` (how a
task's view is built), `supabase/migrations/2026-12-10-plan-6-give-back-no-code.sql`
(the pattern for a function, its grants and the schema reload),
`supabase/schema.sql` (the plan section) and `tests/plan.test.js`. Then this
file. This file is the whole task. If the repo contradicts it, stop and
report.

Work in a git worktree of your own, never in the main checkout.

## Why
Decision #15: some lessons get a spoken version, made outside this repo as one
video file (the teacher's slides with a narration). This brief is the thinnest
end-to-end path: a file that already sits in private storage shows as a
„Klausyk“ button on that lesson's screen, plays in the page, and the parents
see whether it was heard. Who makes the files, and when, is not this brief.

## Rules that do not bend
- The site and the repo are public. Children are `h` and `l` only. No names
  of people, schools or places anywhere. No real lesson text, slide or
  recording in the repo, the tests or the mock data.
- Do not apply anything to the database and do not publish. The database
  change is a file; the advisor applies it after the operator's yes, before
  the page is merged.
- `plan_day` and every other existing function, table, the stars, the steps,
  the path of the day, the sign-in and the setup form do not change. A lesson
  with voice is not a step and gives no stars.
- If anything about the recording fails (the new call, the file, the
  player), the day and the lesson work exactly as they do today.
- Never commit `.claude/launch.json`. Commit messages plain, no attribution
  trailers; the PR text too. Never edit `docs/BRIEF.md` or `docs/decisions.md`.

## Part 1 — the database (thinnest path first)
A new file `supabase/migrations/2026-12-11-plan-7-media.sql`, and the same
objects in `supabase/schema.sql`.

1. A private storage bucket `plan-media`: `public = false`, a file size limit
   of 50 MB, mime type `video/mp4` only; `on conflict do nothing`. No storage
   policy is added: with the anon key nothing in it can be listed or read.
   Files are reached only through signed addresses that the maker writes into
   the table below.
2. A table `plan_media`:
   `id uuid primary key default gen_random_uuid()`, `learner text not null`,
   `ext_key text not null` (the lesson's `plan_lessons.ext_key`),
   `kind text not null default 'narration'` checked in (`narration`, `intro`),
   `title text`, `path text not null` (the object's path in the bucket),
   `url text not null` (a signed address), `url_expires timestamptz not null`,
   `narration text` (what the child hears), `reason text` (why it was made),
   `source_hash text`, `off boolean not null default false`,
   `made_at timestamptz not null default now()`, `heard_at timestamptz`;
   unique on (`learner`, `ext_key`, `kind`). Row level security on, no policy,
   nothing granted to `anon` or `authenticated` — as the other `plan_*` tables.
3. `plan_media_day(p_token text, p_learner text, p_day date) returns jsonb`:
   `{"error":"auth"}` unless `plan_device_ok(p_token)`. Otherwise
   `{"media":[…]}`: one entry per `plan_media` row of that learner that is not
   `off`, whose `url_expires` is in the future, and whose `ext_key` equals the
   `ext_key` of a `plan_lessons` row of that learner with `day = p_day` (any
   lane). Each entry: `id`, `lesson_id` (that `plan_lessons.id`), `kind`,
   `title`, `url`, `narration`, `reason`, `heard_at`. An empty list when there
   is none.
4. `plan_media_heard(p_token text, p_media uuid) returns jsonb`: the same
   device check; sets `heard_at = now()` only where it is null; answers
   `{"ok":true,"heard_at":…}`, or `{"error":"none"}` for an unknown id.
5. Both functions: `security definer`, `set search_path = public, pg_temp`,
   revoked from `public, anon, authenticated`, then `grant execute … to anon`,
   and `notify pgrst, 'reload schema'` at the end — as in the plan-6 file.

## Part 2 — the child's screen
- After the day is loaded, the page asks `plan_media_day` for the same learner
  and day. A failed or refused call counts as an empty list and shows nothing.
- On the task screen of a lesson that has an entry: one button
  „▶ Klausyk pamoką“ under the title, above the steps. It is there on every
  task screen of that lesson, whatever the step.
- Pressing it opens a player inside the page: a `<video>` with the browser's
  own controls, `playsinline`, as wide as the screen allows, started by that
  press, and a button „Uždaryti“. Nothing opens in a new tab.
- When the recording reaches its end the page calls `plan_media_heard` once.
  From then on the button reads „✓ Išklausyta · klausyti dar kartą“. It can be
  played again any number of times.
- If the file cannot be played: one calm line „Įrašo dabar atidaryti
  nepavyko.“ in place of the player; nothing else changes.
- The Content-Security-Policy line gets `media-src 'self' https://*.supabase.co`
  and nothing else is loosened.
- Works on an iPad in Safari and on a Mac in Chrome; the button is a large
  touch target like the page's other main buttons, in the page's own style.

## Part 3 — the parents' panel
On the row of a lesson that has an entry: one line „Pamoka su balsu:
išklausyta <day and time>“ or „Pamoka su balsu: dar neišklausyta“, and a
„Tekstas“ toggle that shows the narration and, under it, the reason. No code
is needed for any of this. Switching a recording off is not this brief.

## Part 4 — mock data and SPEC
- The mock answers (`?mock=`) gain one lesson with an entry, so the button,
  the player, the heard state and the parents' line can be seen without a
  sign-in. Its file is a tiny clip made for the mock (a few seconds, a plain
  colour, a few KB, no real content) kept under `planas/`.
- `SPEC.md` §14: the table, the two functions, the button, the player, the
  parents' line, and the rule that a failure leaves the day as it was.

## Tests
`tests/plan.test.js`, in the style already there: a lesson with an entry shows
the button and one without does not; a failed `plan_media_day` leaves the day
unchanged; the end of the recording calls `plan_media_heard` once and only
once; the heard state changes the button's text; the parents' line in both
states; the „Tekstas“ toggle. The existing tests stay green.

## Acceptance (in the PR text)
- The full test output, and the check the deploy workflow runs.
- A screenshot of the mock lesson's task screen with the button, one with the
  player open, and one of the parents' line.
- The list of files changed and one sentence per part.
- What was not checked (a real file from storage, a real iPad).

## Out of scope
Making the recordings; uploading them; the evening check; any change to the
plan builder or to `plan_day`; stars or steps for listening; switching a
recording off; introductions with questions for H; deleting old files.
