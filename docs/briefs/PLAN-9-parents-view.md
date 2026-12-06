# PLAN-9-parents-view — the parents' panel as a view of its own

Brief date: 2026-12-06 · decision #14 (fifth amendment, 2026-12-06) ·
Repo: **nmpp-trainer**, branch `plan-9-parents-view` · Executor: Opus ·
Size: S · Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #14 with all its amendments in
`docs/decisions.md` (the fifth is this task), `docs/briefs/PLAN-6-page.md`,
SPEC §14, `planas/` (`index.html`, `plan.js`: "the parents' panel",
`plan-core.js`: `approvable`, `approvalGroups`, `uploadsOf`, `uploadRows`,
`plan.css`), `tests/plan.test.js`, `supabase/schema.sql` (`plan_day`), then
this file. This file is the whole task. If the repo contradicts it, stop and
report.

## Why
The operator, after the first look at the page that went live on 2026-12-06:
"for parents view I'd need: a filter button between L and H; color label for
missed tasks with deadline; I do not need to see the part 'Šiandienos
planas'". The same day two hand-ins that a parent's step had confirmed still
stood under „Įkelti į Classroom“.

## Rules that do not bend
- Public repo and site: learners are `h` and `l`; no names of people, schools
  or teachers, no places, no time zones, in code, SQL, tests, fixtures,
  screenshots or the PR text. On the page the children are „H“ and „L“.
- Nothing in a `plan_*` table is readable or writable with the anon key. Keep
  the Content-Security-Policy as it is: no inline script or style, no file
  from another host.
- You do **not** apply the migration to the live project: test it inside one
  rolled-back transaction on project `loccjeqdokzazmjgsyxj` (decision #5:
  never commit test rows, never change a live row). You type no code into the
  live site; look at the page with `?mock=`.
- The child's screens do not change: no new control, word or colour there.
  Do not edit `app.js`, `games.js`, `h/`, `l/`, `docs/BRIEF.md`,
  `docs/decisions.md`, `.claude/launch.json`, or anything in school-sync. The
  family-code form, the setup form, the parent code and `plan_approve` /
  `plan_reopen` stay as they are.

## What to build
1. **A view of its own.** While the panel is open (`#patvirtinti`) the page
   shows the panel and nothing of the child's screens: no header dots, no
   star counter, no „Šiandienos planas“, no task, no end or stars screen.
   „Uždaryti“ (and leaving the hash) brings the child's page back as it was.
   The family-code gate and the stale-data notice still work in both.
2. **The switch between the children.** At the top of the panel, next to the
   title: two buttons, „H“ and „L“, the shown child marked (`aria-pressed`).
   Pressing the other one loads that child's panel for the same day and stays
   in the parents' view (`?who=` changes, `?date=` and the other parameters
   and `#patvirtinti` stay; a reload of the page is fine). The title says
   whose panel it is and, when the day is not today, the date. Nothing typed
   into the parent-code field survives the switch.
3. **A coloured label for work whose date has passed.** In the panel, every
   row that belongs to a lesson with a due date:
   - past: a label „vėluoja nuo lapkričio 23 d.“ in a warning colour (red
     tones are allowed here and only here);
   - today: „iki šiandien“ in an amber tone;
   - later: „iki gruodžio 9 d.“ plain; no date: „be termino“ plain.
   This is the `when` text of `uploadRows` today, now a label in front of the
   place („Classroom → …“), and the same label on a row of „Laukia
   patvirtinimo“ whose lesson is a hand-in with a date. Colour is never the
   only sign (the words stay), contrast at least 4.5:1, and the late rows of
   a list come first, the oldest date first.
4. **Confirmed work leaves „Įkelti į Classroom“.** `plan_day.uploads` lists a
   lesson only while its hand-in is open **and** at least one of its steps is
   `open` or `ticked` (a lesson with no step at all stays listed, as now).
   Migration `supabase/migrations/2026-12-06-plan-4-uploads.sql`, mirrored in
   `supabase/schema.sql`; `plan_day` changes in nothing else (its other keys
   and the grants as they are). `uploadsOf`'s fallback for a server without
   `uploads` follows the same rule.

SPEC §14 and README follow the code.

## Tracer bullet first
`?mock=1#patvirtinti`: only the panel on the screen, „L“ pressed → the
other child's panel. Then the labels, then the migration.

## Acceptance (paste in the PR)
1. `node --test tests/*.test.js` output. New tests: the label of a row (past,
   today, later, none) and the order of a list with late rows; an upload
   whose steps are all approved or auto_done left out by the fallback, one
   with a ticked step kept; the address the switch goes to (who, date and
   hash kept, another parameter kept).
2. One rolled-back transaction with made-up rows: `uploads` before and after
   the migration for a hand-in with an open step, a ticked one, all approved,
   all auto_done, and no step; every other key of `plan_day` equal before and
   after; the function's md5 before; the anon grant unchanged.
3. Screenshots from `?mock=` at 768×1024 and 1280×800: the parents' view of
   each child with a late row, a row due today and a later one; the child's
   page after „Uždaryti“. Mock data only.
4. The count of controls in the parents' view.

## Not in this brief
The builder (a closed hand-in the parents confirmed is still built every day
in school-sync; that is its own brief if it matters after this), the email,
the child's screens, payouts, a hide control. Do not start them.
