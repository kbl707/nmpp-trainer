# PLAN-6-page — the children's page from the mockup: one task a screen

Brief date: 2026-12-06 · decision #14 (fourth amendment, 2026-12-06) ·
Repo: **nmpp-trainer**, branch `plan-6-page` · Executor: Opus · Size: L ·
Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #14 with all its amendments in
`docs/decisions.md` (the fourth is this task), SPEC §14, both
`supabase/migrations/2026-12-04-plan*.sql`, `planas/` (all four files),
`tests/plan.test.js`, then this file. The advisor's start message names a
private folder with the approved mockup (`mock.src.html`, its variant `d`:
`tasks`, `model`, `viewD`, `pathD`, `endD`, `starsD`, and the pictures 16–30).
The mockup is the look and the flow; this file is the rules. Where they
disagree this file wins; if the repo contradicts this file, stop and report.

## Why
The operator found the live page crowded: "minify number of elements in the
page so the kid could concentrate", "the child must see what the first task
is". After research and three mockups with real days he and the other parent
chose this one: one task on the screen, the day's plan as a path, stickers,
old work one task at a time. This brief builds it and the small database
change it needs. The reader of hand-in texts (`PLAN-7-handin-text`) and the
builder (`PLAN-8-builder`) are in school-sync and are not yours.

## Rules that do not bend
- Public repo and site: learners are `h` and `l`; no names of people, schools
  or teachers, no places, no time zones, in code, SQL, tests, fixtures,
  screenshots or the PR text. The mockup folder holds real tasks: nothing of
  it is copied into the repo except code and styles you rewrite, and no
  picture of it goes into the PR.
- Nothing in a `plan_*` table is readable or writable with the anon key. The
  page talks only to the RPCs. Keep the Content-Security-Policy as it is: no
  inline script or style, no file from another host.
- You do **not** apply the migration to the live project: test it inside one
  rolled-back transaction on project `loccjeqdokzazmjgsyxj` (decision #5:
  never commit test rows, never change a live row). You type no code into the
  live site; look at the page with `?mock=`.
- You download nothing. The sticker files are added to your branch by the
  advisor; build so that a missing file falls back to the subject's emoji
  (`onerror` is not possible under the CSP: use an `error` listener).
- Do not edit `app.js`, `games.js`, `h/`, `l/`, `docs/BRIEF.md`,
  `docs/decisions.md`, `.claude/launch.json`, or anything in school-sync. Do
  not change the family-code form, the setup form or their server functions.
  The parents' panel keeps its function as it is.

## The contract with the builder (fixed here; PLAN-8 writes to it)
- A step object of `plan_put_day` may carry `"returned": true`: the reader
  looked after the child said "done" and did not find the work.
- A hand-in lesson may now carry `note` (the teacher's task text, up to 600
  characters) and `links` (its attachments, and last a link of kind `post`:
  the assignment's own page).
- A builder that sends neither must keep working, and the new page must work
  against the database as it is today (a missing key reads as empty).

## Database — `supabase/migrations/2026-12-06-plan-3-stars.sql`, mirrored in `supabase/schema.sql`
1. `plan_steps`: `returned_at timestamptz`, `bonus_day date`.
2. `plan_put_day`: `"returned": true` on a step whose stored state is `ticked`
   → state `open`, `ticked_at` null, `returned_at = now()`, and `bonus_day`
   set once (kept if already set) to the lesson's stored day when its stored
   lane is `today`. On any other state the key does nothing. `"done": true`
   in the same object wins.
3. `plan_step_json`: one more key, `returned` — true while the step is `open`
   and `returned_at` is set.
4. The held bonus. A day's ten are **held** while any step of that learner
   with `bonus_day` = that day is `open`. Required behaviour (the mechanics
   are yours; one way is to keep the `plan_days` row and leave such steps out
   of `plan_day_sync`'s open count):
   - a return on a passed day takes that day's ten out of `stars.today`,
     `stars.week`, `stars.passed` and `stars.passed_days` at once;
   - they count again the moment that step is ticked, approved or auto_done,
     on whatever day the lesson sits by then and however many days later
     (the yesterday-to-tomorrow window does not apply to this);
   - moving the lesson to another day or lane never brings them back;
   - a return of a `later` or `parent` step, or on a day that was not passed,
     touches no day's ten; nothing is ever taken twice or below zero.
5. `plan_day`, in `stars`: `passed_days` (the dates of the week of `p_day`
   whose ten count, ascending) and `old_week` (the learner's `later` lessons
   with at least one step and none open, whose latest `ticked_at` or
   `approved_at` falls in that week on the database's clock). Every key it
   returns today stays as it is.
6. Grants as before: the page's RPCs to anon, `plan_put_day` to the service
   role only.

## The page
**What a day holds** (a pure function in `plan-core.js`, tested), in order:
1. returned tasks: any lesson with a step `returned`, whatever its lane;
2. the day's own: `today` lessons, in the order the server gives;
3. old tasks done on this day: `later` lessons with no open step whose latest
   `ticked_at` falls on the viewed day by the device's date;
4. one open old task, if fewer than `1 + extra` old tasks are done or open in
   the list; `extra` grows by one each time the child presses the end
   screen's button, and is kept for that learner and day on the device.
`parent` lessons are never shown to the child.

**The old pool** is the `later` lessons with an open step, ranked:
0. a hand-in with a date, the most recent date first;
1. a hand-in with no date, or `source` `eduka`;
2. `lietuviu`, `matematika`, `anglu`;
3. the rest.
Inside ranks 1–3 the server's order stays. The system picks; the child is
never shown the pool or its size.

**Screens** (as the mockup):
- **The day's plan**: the child's character, „Šiandienos planas“, the stops as
  a path (subject sticker, subject, title; „Iš anksčiau“ on an old one), the
  last stop the day's star, one button: „Pradėti“ before the first task,
  „Toliau“ after. Shown at the start and after every task.
- **A task**: top line (subject or „KBL treniruotė · subject“, kind, „apie N
  min“, and the due date as a pill: „iki šiandien“, „iki rytojaus“, „iki
  gruodžio 7 d.“), sticker and title in one row, then by kind:
  - a lesson: its steps as a numbered list, its links as small buttons; main
    button „Atidaryti pamoką“ (the `post` link, or the first link), then
    „Padariau“; with no link, „Padariau“ at once;
  - a hand-in: the note (six lines, „Skaityti visą“ opens the rest in place)
    and its links; main button „Atidaryti Classroom“ (the `post` link, else
    `https://classroom.google.com/a/not-turned-in/all`), then „Įkėliau“ and
    „Ne šiandien“ on one line; a returned one shows the character and
    „Classroom dar nemato tavo darbo. Įkelk dar kartą.“;
  - a trainer or Eduka task: „Pradėti“ opens its link, then „Padariau“.
  Every link opens in a new tab. „Padariau“ / „Įkėliau“ calls `plan_tick` for
  every open step of the lesson; then the band „Puiku!“ with a sticker and
  „+N ⭐“ (the points just ticked) for about 1.3 s, then the day's plan. A
  failed save says so calmly and keeps the task open, as the page does now.
  „Ne šiandien“ moves on without a tick, for this visit only.
- **The end of the day**: „Šiandienos užduotys padarytos!“, small „Gavai +10 ⭐
  už dieną.“ when the server says the day is passed, the row „Seni darbai šią
  savaitę“ (five boxes, a tick per old task done), and one main button „Dar
  vienas senas darbas +N ⭐“ while the pool has one. With skipped tasks:
  „Beveik viskas.“ and each skipped task with „Daryti dabar“.
- **„Mano žvaigždutės“** behind the star counter: „⭐ N šią savaitę“ from
  `stars.week`, the week row Pr A T K Pn Š from `stars.passed_days`, the old
  row from `stars.old_week`, a small grey line „Lipdukai: Flaticon.com“
  (a link to `https://www.flaticon.com/`), „Atgal“.
The day's ten depend on the day's own work only, as the server counts them.
The page never says "waiting" or "we will check" to a child.

**Header**: only the day's dots (a button back to the day's plan) and the star
counter. Gone from the child's view: the switch between the children, the
date row, the sound button, the parents' button. They are the address:
`?who=`, `?date=`, `?sound=0`, and `#patvirtinti` for the parents' panel. The
family-code gate, the stale-data notice and the setup form stay.

**Stickers**: `planas/stickers/`, 256 px PNG, shown at about 68 px (laptop)
and 84 px (tablet), one a screen besides the path's stops:
`s-<subject>.png` for matematika, lietuviu, anglu, gamta, pasaulis, visuomene,
daile, muzika, technologijos, fizinis, informatika, tikyba (also for etika),
klase, kita; `h-hello.png`, `h-end.png`, `h-stars.png`, `h-back.png` and the
same four for `l`; `h-rew-1.png` … `h-rew-5.png` and the same five for `l`
(the „Puiku!“ band takes the next one each time). A trainer task shows its
subject's sticker.

**Sizes**: one screen without scrolling at 768×1024 and 1280×800 (a long note
may scroll once opened); tap targets of about 2 cm; body text 18–19 px; no
control at the bottom edge; `prefers-reduced-motion` respected.

## Tracer bullet first
`?mock=1`: the day's plan → the first task → „Padariau“ → „Puiku!“ → the
day's plan with one stop done. Then the other kinds, the end, the stars
screen, the returned task, then the migration.

## Acceptance (paste in the PR)
1. `node --test tests/*.test.js` output. New tests: what a day holds (the four
   groups, `extra`, a `parent` lesson left out); the pool's order; the button
   of each kind with and without links; the due pill; the old row; a day
   object without the new keys.
2. One rolled-back transaction: the new columns and functions; a return on a
   passed day and each line of "The held bonus" above, with the `stars`
   object before and after; `"returned"` on an open, an approved and an
   auto_done step changes nothing; `"done"` beats `"returned"`; `old_week`
   and `passed_days` for a made-up week; the page's RPCs still answer as
   before for a day with none of this; the anon key cannot call
   `plan_put_day`. Made-up rows only.
3. Screenshots from `?mock=` at 768×1024 (`l`) and 1280×800 (`h`): the day's
   plan, each kind of task, the band, the end of the day, the stars screen, a
   returned task. Mock data only.
4. The count of controls on each screen, and what a parent now types into the
   address to reach the panel, the other child and another day.
5. SPEC §14 and README follow the code.

## Not in this brief
The builder, the readers, the email, the trainer pages, payouts, a hide
control for the parents. Do not start them.
