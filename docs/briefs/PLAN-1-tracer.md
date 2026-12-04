# PLAN-1-tracer — the plan page, thinnest path: one day, behind two codes

Brief date: 2026-12-03 · decision #14 · Branch: `plan-1-tracer`
Executor: one session, effort high · Size: L · Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #14 in `docs/decisions.md` (with its
amendment), `supabase/schema.sql` (the grants block at the end and one RPC, e.g.
`week_status`), `h/index.html` (how a static page calls an RPC with `fetch`),
then this file. This file is the whole task. If the repo contradicts it, stop
and report.

## Why
Until mid-January 2027 the children study every subject except Lithuanian at
home. They need one page per day that says what to do, with the teachers'
material links, and that records what is done. A parent confirms workbook work
with a code. The school's condition is that every test and task reaches
Classroom, so hand-ins must be impossible to miss.

This brief builds the thinnest end-to-end path: the database, the server
functions with both codes, and the page for one day. The readers that fill the
plan from Classroom, Tamo and Eduka are **not** in this brief: the advisor seeds
one real day through `plan_put_day` after the migration is applied.

## Rules that do not bend
- The repo and the site are public. Learners are `h` and `l` only. No names of
  people, schools or teachers, no places, no time zones, in code, SQL, tests,
  fixtures, screenshots or the PR text.
- Nothing in the new tables is readable or writable with the anon key. RLS on,
  no policies, no table grants. The page talks only to the RPCs below.
- A code is never stored or logged in clear: not in a table, not in
  `localStorage`, not in the URL, not in `console`. The parent code is typed for
  each approval and dropped after the call.
- You do **not** apply the migration to the live project. The operator approves
  the SQL first; the advisor applies it. You may run it inside one
  `begin; … rollback;` on project `loccjeqdokzazmjgsyxj` to test (decision #5:
  never commit test rows).
- Do not edit `app.js`, `games.js`, `h/`, `l/`, `docs/BRIEF.md`,
  `docs/decisions.md`, or anything in school-sync.

## Database — `supabase/migrations/2026-12-04-plan.sql`, mirrored in `supabase/schema.sql`
`pgcrypto` lives in the `extensions` schema on this project: functions that hash
use `set search_path = public, extensions`.

Tables (all: `enable row level security`, no policies, no grants):
- `plan_access` — one row (`id int primary key check (id = 1)`):
  `family_hash text`, `parent_hash text`, `setup_hash text`, `updated_at`.
  Hashes are `crypt(code, gen_salt('bf'))`.
- `plan_devices` — `token_hash text primary key` (sha256 hex of the token),
  `label text`, `created_at`, `last_seen_at`, `revoked boolean default false`.
- `plan_attempts` — `id bigserial`, `kind text check (kind in
  ('setup','family','parent'))`, `ok boolean`, `at timestamptz default now()`.
- `plan_lessons` — `id uuid pk default gen_random_uuid()`, `learner text check
  (learner in ('h','l'))`, `day date`, `subject text`, `kind text check (kind in
  ('lesson','test','homework','trainer','extra'))`, `ext_key text`,
  `lesson_no text`, `title text`, `note text`, `hand_in jsonb` (null, or
  `{"where": text, "due": date, "state": "open" | "done"}`), `sort int`,
  `source text`, `updated_at`; `unique (learner, ext_key)`.
- `plan_steps` — `id uuid pk`, `lesson_id uuid references plan_lessons on delete
  cascade`, `step_key text`, `kind text check (kind in ('textbook','workbook',
  'notebook','eduka','video','read','hand_in','trainer','other'))`,
  `label text`, `confirm text check (confirm in ('auto','child','parent'))`,
  `points int default 0 check (points between 0 and 50)`, `state text check
  (state in ('open','ticked','approved','auto_done')) default 'open'`,
  `ticked_at`, `approved_at`, `sort int`; `unique (lesson_id, step_key)`.
- `plan_links` — `id uuid pk`, `lesson_id` (cascade), `label text`,
  `url text check (url ~ '^https://')`, `kind text check (kind in
  ('video','pdf','doc','post','other'))`, `sort int`; `unique (lesson_id, url)`.
- `plan_points` — the ledger, prepared for version two: `id bigserial`,
  `learner`, `step_id uuid unique references plan_steps on delete set null`,
  `day date`, `points int`, `reason text`, `at timestamptz default now()`.

Rate limit, one helper used by every code check: 8 failed attempts of the same
`kind` in the last 15 minutes → answer `locked` without checking the code.
Every check writes one `plan_attempts` row.

RPCs — `security definer`, explicit `search_path`, `revoke execute … from
public`, then `grant execute … to anon` only where listed:
| Function | anon | Does |
|---|---|---|
| `plan_setup(p_setup text, p_family text, p_parent text) returns text` | yes | Only while `setup_hash` is set and matches: stores both hashes, clears `setup_hash`. Refuses a family code under 6 characters, a parent code under 6, or two equal codes. Returns `ok`, `bad`, `locked` or `closed`. |
| `plan_login(p_family text, p_label text) returns text` | yes | Right code → a new random token (`encode(gen_random_bytes(24),'hex')`), stored hashed; wrong → null. Rate-limited. |
| `plan_day(p_token text, p_learner text, p_day date) returns jsonb` | yes | Bad or revoked token → `{"error":"auth"}`. Else the day: lessons in `sort` order, each with its steps and links, plus `progress {done,total}` (done = `approved` or `auto_done`; a `ticked` step is not done yet), `waiting` (ticked, not approved) and the latest `updated_at`. |
| `plan_tick(p_token text, p_step uuid, p_on boolean) returns jsonb` | yes | Only for `confirm = 'child'` steps: `open` ↔ `ticked`. Never changes an `approved` or `auto_done` step. Returns the step. |
| `plan_approve(p_token text, p_parent text, p_steps uuid[]) returns jsonb` | yes | Token and parent code both required (parent check rate-limited). Sets the listed `child` and `parent` steps to `approved`, writes one `plan_points` row per step (once). Returns `{"ok":true,"approved":n}` or `{"error":"auth" | "code" | "locked"}`. |
| `plan_reopen(p_token text, p_parent text, p_step uuid) returns jsonb` | yes | Parent undo: an `approved` step back to `open`, its ledger row deleted. |
| `plan_put_day(p_learner text, p_day date, p_lessons jsonb) returns jsonb` | **no** | The writer for the readers (service role). Upserts lessons by `(learner, ext_key)`, steps by `(lesson_id, step_key)`, links by `(lesson_id, url)`. Never changes the `state`, `ticked_at` or `approved_at` of an existing step, except to set `auto_done` when the input says a step is done. A lesson of that day and `source` that is missing from the input is deleted only if none of its steps is `ticked` or `approved`. Returns counts. |

No function returns a hash, a code, or another device's token.

## Page — `planas/index.html`, `planas/plan.js`, `planas/plan-core.js`, `planas/plan.css`
One static page for both children: `/planas/?who=h` (or `l`), optional
`&date=YYYY-MM-DD`; default date is the device's local date. Lithuanian copy,
the same gentle tone as the trainer (SPEC §7), no build step, RPC calls with
`fetch` as in `h/index.html`.
- No token → a form for the family code; on success keep only the token
  (`localStorage['plan:token']`). `{"error":"auth"}` → back to the form.
- Header: the 👽 H / 💍 L switch, the date with previous and next day, a
  progress bar with „n iš m žingsnių“.
- One card per lesson: lesson number and title, material links as buttons
  (`target="_blank" rel="noopener"`, https only), then the steps.
  - `child` step: a large checkbox the child ticks.
  - `parent` step: no checkbox for the child; a lock and „Tvirtina tėvai“.
  - `auto` step: shows its state with the source, not clickable.
- A `test` or a lesson with `hand_in`: a highlighted card with where to upload,
  the due date and the state.
- „Patvirtinti“ at the bottom: lists the ticked and the parent steps of the day
  with checkboxes, asks for the parent code in a password field, calls
  `plan_approve`, clears the field. Wrong code and lock-out get calm messages.
- States: loading; no plan for the day („Šios dienos planas dar neparuoštas“);
  offline; plan older than 36 hours → a line saying when it was last refreshed.
- Works on a tablet and a laptop: touch targets at least 44 px, no hover-only
  controls, readable at 360 px width.
- `plan-core.js` holds the pure logic (progress, which control a step gets,
  link filtering, date stepping) so node can test it. `?mock=1` renders a
  fixture without calling the server, for screenshots.

Also: add the new files to the syntax check in `.github/workflows/deploy.yml`,
`tests/plan.test.js` for `plan-core.js`, a short section in `README.md`
("Pages") and SPEC (a new §14: routes, RPC table, the two codes).

## Tracer bullet first
Before any page work, in one `begin; … rollback;` on the live project: run the
migration, then: set a setup hash by SQL → `plan_setup` → `plan_login` →
`plan_put_day` with one maths lesson (three steps: textbook `child` 2 points,
workbook `parent` 5, an Eduka step `auto` 5; two links) → `plan_day` →
`plan_tick` → `plan_approve` with a wrong code, then the right one →
`plan_day` again. Roll back. Then the page.

## Acceptance (paste in the PR)
1. The transaction output above, plus:
   - 9 wrong family codes → the 9th answers as locked, and a right code is
     refused while locked;
   - `plan_setup` a second time → `closed`;
   - with the anon key: `select` on each new table is denied, and
     `plan_put_day` cannot be executed;
   - `plan_put_day` run twice with the same input changes nothing; run again
     with the workbook step removed while it is `approved` → the lesson stays;
   - `plan_tick` on a `parent` step and on an `approved` step → no change.
2. `node --test tests/*.test.js` output.
3. Two screenshots from `?mock=1` (laptop width and 768 px): a day with a
   lesson, a test with its hand-in line, and the approval panel open.
4. A list of every place a code or token is held in memory or storage.

## Not in this brief
Readers and the plan builder (school-sync), all subjects, the trainer's sets on
the page, the results block, points on screen, the email. Do not start them.
