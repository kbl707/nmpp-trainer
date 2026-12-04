# PLAN-3-page — the plan page redesigned for the children

Brief date: 2026-12-04 · decision #14 (third amendment of 2026-12-04) ·
Repo: **nmpp-trainer**, branch `plan-3-page` · Executor: Opus, effort high ·
Size: L · Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #14 with all its amendments in
`docs/decisions.md`, SPEC §14, `supabase/migrations/2026-12-04-plan.sql`,
`planas/` (all four files), `tests/plan.test.js`, then this file. This file is
the whole task. If the repo contradicts it, stop and report.

## Why
The operator looked at the first real days: 13 to 15 cards in one list, most of
them uploads and leftovers, small controls, no links. His words: "such a long
list demotivates, we should do in smaller chunks", "show that day's cards >
after they are done reward > previous days left overs", "tasks should be sorted
by that day's curriculum", "I do not like UX". He approved a mockup of the new
page. This brief builds that page and the small database change it needs. The
builder that fills the new fields is `PLAN-4-builder` in school-sync, and the
lesson links are `PLAN-5-links`; neither is yours.

## Rules that do not bend
- Public repo and site: learners are `h` and `l`; no names of people, schools
  or teachers, no places, no time zones, in code, SQL, tests, fixtures,
  screenshots or the PR text.
- Nothing in a `plan_*` table is readable or writable with the anon key: RLS
  on, no policies, no grants. The page talks only to the RPCs.
- A code is never stored or logged in clear. The parent code is typed for each
  approval or undo and dropped after the call. Keep the Content-Security-Policy
  as it is: no inline script or style, no files from other hosts, no audio or
  font files from elsewhere.
- You do **not** apply the migration to the live project. Test it inside one
  rolled-back transaction on project `loccjeqdokzazmjgsyxj` (decision #5: never
  commit test rows; never change a live `plan_*` row).
- Do not edit `app.js`, `games.js`, `h/`, `l/`, `docs/BRIEF.md`,
  `docs/decisions.md`, or anything in school-sync. Do not change the family-code
  form, the setup form or their server functions.

## The contract with the builder (fixed here; PLAN-4 writes to it)
New in `plan_put_day`'s lesson object, both optional:
- `"lane"`: `"today"` (default) — the day's own work; `"later"` — postponed
  work, offered after the day's own; `"parent"` — only for the parents' list.
- `"minutes"`: whole minutes the card is expected to take, or null.
The builder puts every `later` and `parent` card on the current day and gives
`sort` so that: `today` cards come first, in the day's timetable order with the
cards of one subject next to each other; then `later` cards, the most overdue
first; then `parent` cards. The page relies on that order and never re-sorts.
A builder that does not send the new keys must keep working (every card is
then `today`).

## Database — `supabase/migrations/2026-12-04-plan-2-lanes.sql`, mirrored in `supabase/schema.sql`
1. `plan_lessons`: add `lane text not null default 'today' check (lane in
   ('today','later','parent'))` and `minutes int check (minutes between 0 and
   240)`.
2. New table `plan_days (learner text check (learner in ('h','l')), day date,
   passed_at timestamptz not null default now(), primary key (learner, day))`:
   the days whose own work was finished. RLS on, no policies, no grants.
3. Helper `plan_day_sync(p_learner, p_day)` (not callable with the anon key):
   a day is **passed** when it has at least one step in a `today` lane lesson
   and none of those steps is `open`. Passed and no row → insert one, but only
   for a day not older than yesterday on the database's clock (a day whose
   unfinished cards were moved away must not turn passed later). A `today` step
   of that day is `open` and a row exists → delete it.
4. `plan_put_day`: store `lane` and `minutes`; call `plan_day_sync` for the day
   at the end. Everything else as it is.
5. `plan_tick`: works on every step, whatever its `confirm`: `open` ↔ `ticked`.
   It still never changes an `approved` or `auto_done` step. It calls
   `plan_day_sync` and returns the step with one more key, `day_passed`.
   A ticked step is the child's "I did it"; who confirms it does not change
   (`plan_put_day` already turns a ticked step into `auto_done` when a reader
   says it is done; a parent step still needs `plan_approve`).
6. `plan_approve` and `plan_reopen`: call `plan_day_sync` for the days of the
   steps they changed. Nothing else changes in them.
7. `plan_day` returns, in addition to what it returns now:
   - per lesson: `lane`, `minutes`;
   - `stars`: `{"today", "week", "waiting_week", "day_bonus": 10, "passed"}`.
     A step's points count once it is not `open`. `today` = those points over
     the lessons of the day, plus 10 if the day has a `plan_days` row. `week` =
     the same over Monday–Sunday of the week of `p_day`, plus 10 per
     `plan_days` row in that week. `waiting_week` = points of the `ticked`
     steps in that week. `passed` = the day has a `plan_days` row;
   - `uploads`: every lesson of the learner with `hand_in.state = 'open'` and
     `day >= p_day`: `id`, `subject`, `kind`, `title`, `where`, `due`, `lane`,
     `day`; due date ascending, no due date last.
   `progress`, `waiting`, `updated_at` stay.
No function returns a hash, a code or a token. The 10 lives in one place in the
SQL.

## The page (`planas/`), for `?who=h` and `?who=l`
Lithuanian, the trainer's gentle tone (SPEC §7), no build step. Keep: the
family-code form, `#setup`, the token handling, the loading / offline / stale
states, the re-read rules, `&date=`, `&mock=`.

**Header.** The H / L switch, the date with previous and next day, a stars pill
(„⭐ 34 šią savaitę“), a sound switch and a lock button „Tėvams“ — all at the
top. Nothing a child can press by mistake sits at the bottom edge: no fixed or
sticky bar there, and the page does not end in a primary button.

**The path.** One round marker per stop and a star at the end; passed stops
turn green with a tick, the open stop is highlighted. A marker opens its stop.

**Stops.** In server order, the `today` lessons form stops: neighbouring
lessons with the same subject are one stop; every `trainer` lesson is a stop of
its own. A stop shows a picture for its subject (an emoji per subject code, in
`plan-core.js`; add the codes the builder sends that the list lacks, such as
`klase`), the subject's name, the lesson numbers and titles, and „apie N min“
(the sum of `minutes`, rounded up to 5; left out when unknown). Exactly one stop
is open; the others are one line each. The child may open any stop.

**Inside the open stop**, per lesson: number and title; the note as a chip;
the material links as large buttons with a picture by kind (video, pdf/doc,
`post` → „Atidaryti Classroom“, other), new tab, `rel="noopener"`, https only;
then the steps, each a full-width row with a round control of at least 56 px
(64 px for `who=l`), its label and its points („+2“):
| Step | Open | After the child's tap | Confirmed |
|---|---|---|---|
| `child` | empty circle | green tick | green tick and a filled star |
| `parent` | circle with a small lock, „Parodyk tėvams“ | amber clock, „Laukia tėvų“ | green tick and a filled star |
| `auto` | circle, „Pasižymės savaime“ under the label | amber clock, „Laukia patikrinimo“ | green tick and a filled star |
A hand-in step also shows where and by when („Classroom → Dailė · iki gruodžio
8 d.“). A second tap on a ticked step takes the mark back. Every tap answers at
once on screen (and goes back with a calm line if it could not be saved), with
a short sound made in code; the sound switch is kept in `localStorage`
(`plan:sound`), and motion is reduced under `prefers-reduced-motion`.
When no step of a stop is open the stop is passed and the next stop that is
not passed opens by itself.

**The second screen** appears when the day is passed (`stars.passed`), in
place of the open stop:
1. a compact reward band: a star, „Šiandienos darbai padaryti“, „+10 už visą
   dieną · šiandien iš viso N“;
2. directly under it, on the same screen, the postponed work: „Liko iš
   anksčiau. Pasirink vieną.“ and the first three `later` lessons that still
   have an open step, in server order (the most overdue first), as large cards
   with the subject's picture, the title, „apie N min“ and the points. A tap
   opens that lesson exactly like a stop, with „Atgal“; when it has no open
   step left the child returns here and the next three are shown;
3. „Šiandien užteks“, which folds the postponed list for this visit and shows
   „Iki rytojaus!“.
Before the day is passed the postponed work is one quiet line under the stops:
„N darbai iš anksčiau palauks, kol baigsi šiandienos.“ A day with no `today`
lesson goes straight to the postponed list under „Šiandien naujų pamokų nėra.“
`parent` lessons are never shown to the child.

**„Tėvams“** opens a panel at the top of the page (`#patvirtinti` still opens
it):
- „Laukia patvirtinimo“: the day's `ticked` steps whose `confirm` is `child` or
  `parent` (selected) and the open `parent` steps (not selected), each with its
  lesson and points; the parent code in a password field; „Patvirtinti
  pažymėtus“. Messages as now.
- „Įkelti į Classroom“: the `uploads` list, one line each with subject, title
  and „vėluoja nuo …“ / „iki …“ / „be termino“; the `parent` lane ones folded
  under „Seni darbai (n)“.
- „Taškai“: today, this week, and how many are waiting for a parent.
- „Patvirtinta šiandien“: the steps approved today, each with „Atšaukti“
  (`plan_reopen`, same code field).
No red counters or overdue numbers anywhere in the child's view.

**Sizes.** Body text 18 px for `h`, 19 px for `l`; primary controls at least
56 px (`h`) and 64 px (`l`) in both directions; readable at 360 px. For `who=l`
at 768 × 1024 the header, the path and an open stop with one lesson, two links
and three steps fit without scrolling. `h` gets a calmer look than `l` (smaller
pictures, less colour), same structure.

`plan-core.js` holds the pure logic (stops from lessons, which stop is open,
what a step shows, the postponed three, minutes and points sums) so node can
test it. `&mock=1` shows a made-up day in the new shape; `mock=later` a passed
day with postponed work; `mock=free` a day with no lessons of its own.

Also: SPEC §14 rewritten for the new data and page; `README.md` if it names
anything that changed.

## Tracer bullet first
Before any page work, in one rolled-back transaction on the live project: run
the migration; `plan_put_day` one day with two `today` lessons of one subject,
one `trainer`, two `later` and one `parent` lesson; `plan_login` is not
available to you (you do not know the family code), so insert a device row
with a token of your own inside the transaction; `plan_day`; tick every `today`
step → the day turns passed and `stars` shows the bonus; take one tick back →
not passed. Roll back. Then the page.

## Acceptance (paste in the PR)
1. The transaction output above, plus: a tick on a `parent` and on an `auto`
   step → `ticked`; `plan_put_day` with `"done": true` on that auto step →
   `auto_done`; `plan_approve` on the parent step; `later` steps never change
   `passed`; a day older than yesterday never becomes passed; the `stars`
   numbers checked by hand in the PR text; `uploads` in due order; the anon key
   cannot select `plan_days` or execute `plan_day_sync`; the lessons that exist
   today read back as `today` after the migration; `plan_put_day` twice with
   the same input changes nothing.
2. `node --test tests/*.test.js` output.
3. Screenshots from the mock, each for `h` at 1280 × 800 and `l` at 768 × 1024:
   the day at its start; one stop passed; the second screen; a postponed lesson
   open; the parents' panel; a day with no lessons of its own.
4. Every Lithuanian string that is new or changed, in one list.
5. Every place a code or a token is held, and that none is new.

## Not in this brief
The builder and its rules, lesson links from Classroom, Tamo, payouts and the
ledger for automatic steps, the results block, a hide control for parents, the
email. Do not start them.
