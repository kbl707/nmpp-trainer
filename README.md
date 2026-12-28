# NMPP Daily Trainer

A tiny daily exam-prep app for H (4th grade, NMPP prep). See [SPEC.md](SPEC.md)
for the full design. This file covers setup and the weekly Claude feedback loop.

## How it works

- Static site (`index.html` / `app.js` / `styles.css`), no build step, hosted on
  GitHub Pages.
- Data lives in a dedicated Supabase project (`nmpp-trainer`), read/written
  through `@supabase/supabase-js` with the anon key, by functions that take the
  plan page's device token: a device signs in once on `/planas/` (SPEC.md §6)
  (see `supabase/schema.sql`).
- The child opens the page, sees only today's task set(s), solves items one at
  a time, and a `results` row is written on completion.
- Claude (via the Supabase MCP connector, from chat) reads `results` and
  writes new `task_sets` rows for future days — no code changes needed.

## Pages

This repo's GitHub Pages site serves more than the trainer app:

- `/` — H's daily trainer (this app)
- `/l/uzduotys/` — L's reading trainer (same app, `NMPP_LEARNER = "l"`)
- `/h/`, `/l/` — the old weekly timetable addresses; they only lead to the
  day plan of H and of L (below)
- `/printables/` — static worksheets linked from `printable` task items
- `/planas/` — the home-study plan for one day, behind a family code (below)

The weekly timetables were removed on 2026-12-24. `/h/` and `/l/` send the
visitor to `/planas/?who=h` and `/planas/?who=l` (`to-plan.js`); a real
`?date=YYYY-MM-DD` is carried over, anything else in the address is dropped
(SPEC.md §8.1). The generator that made the timetables must not be run into
this repo again: it would overwrite the two pages.

The week's lesson times are kept as data in `timetable/h.json` and
`timetable/l.json`: `days` (the day names) and `slots` (one list per day,
Monday first; Vilnius times), as the old pages had them. They are not
published. The sibling repo's `config/timetable.json` is made from them.

`/?date=YYYY-MM-DD` and `/l/uzduotys/?date=YYYY-MM-DD` open that day's set with a
„Praleista diena“ banner; results are saved normally.

### The plan page (SPEC.md §14)

`/planas/?who=h` (or `l`), optional `&date=YYYY-MM-DD` and `&sound=0`; without
a date it opens the device's own calendar day. One page for both children, one
task a screen: the day's plan as a path of stops (returned work, the day's own
lessons, then one old task), each task with its steps, links and one main
button („Atidaryti pamoką“ / „Atidaryti Classroom“ / „Pradėti“, then
„Padariau“ / „Įkėliau“), a „Puiku!“ band after each, the end of the day with
„Dar vienas senas darbas“, and „Mano žvaigždutės“ behind the star counter.
The child's header holds only the day's dots and the star counter; a parent
uses the address: `?who=l` for the other child, `&date=…` for another day,
`&sound=0` for silence, and `#apzvalga` or `#patvirtinti` for the parents'
view. It has two tabs: „Apžvalga“ (`#apzvalga`: the week's minutes against a
goal, a row per subject with time, school work left and topics, the next five
days and, for H, a quiet line to the March tests) and „Patvirtinimas“
(`#patvirtinti`: uploads, approvals, points and undo). The parents' view is a
view of its own: while it is open none of the child's screens is shown; „H“ /
„L“ at its top open the other child's panel for the same day and tab, and
„Uždaryti“ brings the child's page back. Every row with a date carries a label: „vėluoja nuo …“ in red tones
(the only red on the site), „iki šiandien“ in amber, „iki …“ and „be termino“
plain; late rows come first, the oldest first. A hand-in whose steps are all
confirmed is no longer listed under „Įkelti į Classroom“. Stickers are PNGs in
`planas/stickers/`; one that does not load shows an emoji instead.

- A device opens the plan after the **family code** is typed once; the page then
  keeps only a device token (`localStorage["plan:token"]`). A parent confirms
  workbook and notebook work with the **parent code**, typed for every approval
  and never kept. Both codes are checked on the server; the database holds only
  their hashes.
- The page uses no tables directly: the `plan_*` tables have no grants and no
  policies, and the page calls only the RPCs `plan_login`, `plan_day`,
  `plan_tick`, `plan_approve`, `plan_reopen`, `plan_setup`
  (`supabase/migrations/2026-12-04-plan.sql`, then `2026-12-04-plan-2-lanes.sql`,
  then `2026-12-06-plan-3-stars.sql`: returned steps and the held day bonus;
  then `2026-12-06-plan-4-uploads.sql`: confirmed hand-ins leave the upload list;
  later shapes up to `2026-12-17-plan-11-overview.sql`: `plan_overview`, the
  parents' overview, with `plan_steps.done_at`, `plan_topics` and
  `plan_outlook`; then `2026-12-18-plan-13-tests.sql`: `plan_tests`, the
  practice tests' results on that overview; `2026-12-28-plan-15-practice.sql`:
  `plan_practice`, each day's practice sets there).
  The plan itself is written by `plan_put_day`, which the anon key cannot call.
- Setting or changing the codes: put a one-time setup code's hash into
  `plan_access.setup_hash` by SQL, then open `/planas/#setup` (not linked from
  anywhere) and type the setup code and the two new codes (SPEC.md §14.3). The
  setup code works once. Changing the codes signs every device out; each one
  then needs the new family code.
- `/planas/?who=h&mock=1` renders a made-up day without calling the server (for
  screenshots and layout work): ticks and approvals change only the page. In the
  mock the parent code „klaida“ plays a wrong code and „užrakinta“ a lock-out;
  anything else is accepted. `mock=later` shows a day whose own work is done
  (the old task next), `mock=free` a day with no lessons of its own,
  `mock=returned` a returned hand-in, `mock=end` the end of the day,
  `mock=done` the end with no old work left, `mock=stars` a week for the stars
  screen, `mock=empty` and `mock=stale` those states.
  Adding `#apzvalga` opens the parents' overview with made-up numbers for
  either child (`mock=empty`: no coming days and no answers yet).
  Adding `#patvirtinti` to any plan address opens the parents' approvals (the mock
  day also holds two parents-only hand-ins: one due on the viewed day and one
  already confirmed, which the upload list leaves out);
  `?mock=1#setup` shows the setup form without calling the server.

## One-time setup (already done for this deployment)

1. Create a Supabase project and apply the schema:
   ```bash
   # via Supabase MCP / dashboard SQL editor
   supabase/schema.sql
   ```
2. Seed the first week:
   ```bash
   seed/week1.sql
   ```
3. Copy `config.example.js` to `config.js` and fill in the project URL and
   anon/publishable key (Project Settings → API). `config.js` is gitignored —
   it's not meant to sit in git history, even though the anon key itself is
   safe to expose (access is controlled by RLS, not secrecy).
4. Serve the folder locally to test, e.g. `python3 -m http.server 8123`.

## GitHub Pages deployment

Because `config.js` is gitignored, deployment uses a GitHub Actions workflow
(`.github/workflows/deploy.yml`) instead of the plain "deploy from branch"
option: on every push to `master` it checks out the repo, generates
`config.js` from two repository secrets, copies the site's files into `_site/`
(`scripts/build-site.py`, SPEC.md §8.4) and publishes that folder to Pages.
**A new page, script or picture folder must be added to the list in that
script**, or it is not served. There is still no app build step.

Required repo secrets (Settings → Secrets and variables → Actions), already
set for this repo:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Repo → Settings → Pages → Source is set to **GitHub Actions**.

If you ever rotate the anon key, just update the two secrets and re-run the
workflow (or push again) — no other changes needed.

### Checks

A `check` job runs before every deploy and on every pull request (PRs never
deploy). Run the same checks locally; no npm install needed, Node 20+:

```
for f in app.js games.js test-mode.js svg.js links.js to-plan.js look/results.js look/animals.js tests/look.walk.mjs l/uzduotys/learner.js planas/plan-core.js planas/plan.js; do node --check "$f"; done
python3 -m py_compile scripts/stamp-version.py scripts/verify-live.py scripts/build-site.py
node --test tests/*.test.js
python3 -m unittest discover -s tests -p 'test_*.py'
```

`tests/games.test.js` covers the pure scorers in `games.js`, and
`tests/plan.test.js` the plan page's logic in `planas/plan-core.js` (dates,
the address, what a day holds, the old pool's order, each task's buttons, the
due pill, the week and old rows, stickers, points, the parents' lists, link
filtering, the mock screens). `tests/svg.test.js` runs the picture cleaner on a
small stand-in for the browser's `DOMParser`, `tests/links.test.js` the rule for
a printable's link, and `tests/test_build_site.py` the published file list.
`tests/look.test.js` holds `look/` to its manifest (a copy, never edited here),
`tests/styles.test.js` the rules of `styles.css`, `tests/results.test.js` the
place in a set against the count at its end.

After a change to a screen, walk them all in a real Chrome (Node 22+, not part
of the check job; it takes about three minutes). The sets are made up, the
database is a stand-in, and the pictures go into the folder you name:

```
node tests/look.walk.mjs /tmp/pictures
```

## The Claude feedback loop (weekly)

With the Supabase MCP connector active in a Claude chat:

1. Ask Claude to read last week's `results` joined with `task_sets` for the
   `nmpp-trainer` project.
2. Claude summarizes: accuracy by item type/topic, time per item, interrupted
   sessions (attention drop-off), retry patterns.
3. Claude generates next week's `task_sets` rows (JSON per SPEC.md §5) and
   inserts them directly via the MCP connector — the page picks them up
   automatically on their `scheduled_date`, no deploy needed.

The item JSON contract (SPEC.md §5) is the stable API between Claude and the
page: unknown `type` values render as a safe `open_schema`-like fallback, so
new item types can be introduced without breaking the app.

### Reading passages (SPEC.md §5.1)

A `passage` item (`{ "type": "passage", "data": { "title", "text" } }`) is a
non-scored, full-card reading step — `\n\n` in `text` becomes a paragraph
break. Any other item can add `"passage_ref": "<passage id>"` to show that
passage in a collapsible panel above the question while it's being answered.
The panel defaults open on desktop/tablet and collapsed on phones (<560px);
the child can toggle it with "Rodyti tekstą" / "Suslėpti tekstą". Passage
lookup only looks backwards through the array, so a passage must appear
before the questions that reference it — a missing/forward reference just
renders the question with no panel, it never breaks the page.

### Printable worksheets (SPEC.md §5.2)

A `printable` item (`{ "type": "printable", "prompt", "data": { "title",
"url", "week_note", "instruction" } }`) is another non-scored step: title,
prompt, an optional highlighted `week_note`, a big "Atsispausdinti lapą"
button that opens `data.url` in a new tab, and "Padariau ✔" to move on.
`data.url` is a relative path into `printables/`, a folder of static HTML
worksheets committed alongside the app and served by the same GitHub Pages
site — e.g. `"printables/ketvirtadienis-akys-ranka-raides.html"`.

The `subject` column also accepts `'pratimai'` (drills/exercises) alongside
`'matematika'`/`'lietuviu'`, for days that are print-and-do rather than
either school subject.

### Rewards (SPEC.md §7.1)

Light gamification on top of the existing scoring, all opt-out-proof by
design (no sound, motion respects `prefers-reduced-motion`,
wrong answers never show a star count). Lifetime state lives in a
single-row `progress` table, writable only through the
`record_progress(set_id uuid)` RPC — it recomputes everything (clamped stars,
streak, badges) from the just-inserted `results` row rather than trusting the
client, and guards against being called twice via `results.stars_credited`.
The header's `⭐ {n}` badge comes from `trainer_stars`.
(`add_stars` is kept as a wrapper for older clients.)

A set earns stars once: the first completed (non-interrupted) result that `record_progress` credits pays out, and a replay of the same set earns 0 stars, no chest and no „Dviguba diena“ multiplier (the end screen says the stars were already counted); past extra stars are not taken back.

### Treasure chest (SPEC.md §7.4)

After a completed, non-interrupted set (both learners) the child picks one of
three buttons to open a chest: +1/+3/+5 ⭐ or „Dviguba diena“ (next scheduled
day earns 2× stars). The three rewards are rolled by `record_progress` at
completion — seeded by the result id and stored in `results.chest_reward` — so
a refresh can't re-roll; `open_chest(set_id, pick)` records the pick and
applies the reward, and `anon` has no INSERT grant on the reward columns.
H's end-screen emoji is 👽, L's 💍 (her own pick). The trainer's header shows only the `⭐ {n}` badge: no switch between the children and no sound button.

### Tap-to-advance reading (SPEC.md §13.4)

L's `read_aloud` shows the text with the current word highlighted; each
tap on the text (or „Toliau“) moves one word on and the clock runs from the
first tap to the last word. Per-word times land in `answers[].word_times` (ms),
words slower than 2× the median in `answers[].slow_words`; WPM is computed
from the word times. No schema change — just keys inside the existing
`answers[]` jsonb.

### Adaptive think-lock and inline SVG (SPEC.md §7.3, §5.3)

On H's page the "Toliau" lock is 0 s until something in the set goes wrong
on a first attempt, then 6 s for the rest of that set (reload-safe; L's page
keeps 6 s). Any item can carry `data.svg` + `data.svg_alt` (≤ 4 KB, sanitised by
`svg.js`) to show a clock face, fraction circle, diagram, etc. above the prompt.

### Eye / letter training item types (SPEC.md §5.4–§5.8)

Not used for H since 2026-11-02 (decision #11); L still uses `letter_hunt` and `letter_flash`.

Five more item types, on both learners' pages: `letter_hunt` (find every target
letter in a grid before a countdown bar runs out), `letter_flash` (which of two
letters flashed?), `eye_track` (follow a moving dot, tap when it turns red),
`line_find` (tap the number in row r, column c — 1-based — of an unlabelled
table) and `trace` (trace a path with a finger; non-scored, records stroke
quality). The path geometry, red-moment scheduler and scorers are in `games.js`
(pure, unit-testable); the renderers are in `app.js`. An unknown `type` still
falls back to the generic card.

### Cache busting (SPEC.md §8.2)

On every deploy `scripts/stamp-version.py <commit>` appends `?v=<sha>` to each
local script/stylesheet, writes the sha into the page footer and into `app.js`,
and fails the deploy if anything was left unstamped. The footer shows
`Versija abc1234` — the version of the `app.js` that is actually running, so a
stale file on a tablet is visible at a glance (`dev` when served locally).

### Weekly stats (SPEC.md §7.2)

`weekly_stats()` is a `security definer` RPC that anon can run but which only
ever returns aggregates for the last 7 days (sets, items, accuracy, seconds
per item, best/fastest day, stars, accuracy by item type) — no raw answers.
When the set just finished is scheduled on a Saturday, the end screen shows a
„Tavo savaitė“ card with those numbers and an inline-SVG bar chart (Pr–Še).

### Anti-guessing retry flow (SPEC.md §7.3)

`quick_math`/`number_input`/`compare` get a 6s "Toliau" lock on render and
after every wrong attempt (thin progress line, no countdown); `choice` and
`match` have no lock — all five allow up to 4 attempts before revealing the
answer + `hint`. No DB change: `attempts`/`first_answer`/`rushed` are just
extra keys inside the existing `answers[]` jsonb. L's own item types
(`syllable_build`/`word_gap`/`read_aloud`) keep the original one-retry flow.
The retry wording differs per learner (`choice` is shared code, and it's
the only one of the five types reachable on her page, for reading
comprehension) — same mechanic, `SCORED_RETRY_MSG` just picks
"Dar kartą. Skaičiuok sąsiuvinyje." for H vs "Dar kartą. Paskaityk
tekstą." for L.

## Notes on behavior

- Only one row of `task_sets` per `(scheduled_date, subject)` — insert with
  `on conflict (scheduled_date, subject) do update` to replace a day's set.
- If a session is left mid-way and a new day's task set becomes current, the
  old progress is flushed to `results` as `interrupted = true` the next time
  the page loads, using whatever was answered so far.
- The elapsed-time indicator and `duration_seconds` are wall-clock from first
  opening a task set (a reload does not reset the clock).
