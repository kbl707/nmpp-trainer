# PROGRESS-3 — „Liko iš šios savaitės“ on the parents' overview

**For:** an Opus builder. **Repo:** nmpp-trainer. **Branch:** `progress-3-week-left`.
One PR, stop at PR-open. Decision #18. Builds on `PROGRESS-1-overview`.

## Why
The overview says how many school jobs are left in all, and what the next days
hold. The parents also want to see what is still not done of THIS week's school
work, so the family can catch up by Sunday.

## Database: migration `supabase/migrations/2026-12-17-plan-12-week-left.sql`
`create or replace function plan_overview_build(...)`, the same signature and
body as in plan-11, with one more key in the answer, `week_left`: an array, one
element per card with at least one open step that belongs to the week of `p_day`
(`v_mon` … `v_mon + 6`):

`{subject, lesson_no, title, kind: 'lesson' | 'hand_in', minutes, due, later}`

- Only cards with source `classroom` or `eduka`, and `day >= v_cut` (older open
  rows are leftovers, as in `school`). `subject` is the card's own code (not
  folded into `kiti`).
- Which week a card belongs to:
  - `post:<external_id>` → `school_classroom_posts` (same learner):
    `week_start`; without one, the Monday of `posted_on`. `kind` = `lesson`.
  - `eduka:<external_id>` → `school_topics` (same learner, source `eduka`):
    the week of `first_seen`. `kind` = `lesson`.
  - `assign:<external_id>` → `school_classroom` (same learner): with a `due_on`
    inside the week it belongs; with no `due_on` or a later one it belongs when
    `coalesce(posted_on, first_seen)` is inside the week; a `due_on` before the
    week never belongs. `kind` = `hand_in`.
- `minutes`: the rounded sum of the OPEN steps' minutes (the same weights as
  now: the `st` part), so a half-done lesson shows only what is left.
- `due`: `due_on` of a hand-in or null. `later`: true when `due` is after the
  week's Sunday, else false.
- Order: `later` last; then maths, Lithuanian, English, the others by code; then
  by the lesson number as a number (first digits), then title.
- Guard every join so no card comes twice. Grants stay exactly as they are
  (repeat the revoke/grant lines). `plan_overview` does not change. The same
  text in `schema.sql`.

## Page
A card between the subjects' table and „Artimiausios dienos“:

- Title `Liko iš šios savaitės: 3 val. 20 min` (`hoursText` of the minutes of
  the elements with `later` false).
- One line per subject for the lessons: name and lesson numbers joined by
  `lessonNumbers` on the left („Lietuvių 48–51“; only the name when there is no
  number), minutes on the right („90 min“). Cards of one subject always make one
  line.
- Then a line per hand-in with `later` false: „Matematika: <title>, iki gruodžio
  18 d.“ (no date: no „iki“), minutes on the right. A `due` before today:
  „vėluoja, buvo iki …“. Long titles wrap on the left; the minutes stay right.
- Then, quieter and under a small heading „Galima ir vėliau“, the hand-ins with
  `later` true: title and „iki sausio 8 d.“; no minutes; not in the total.
- Nothing left (no element with `later` false): title `Liko iš šios savaitės`,
  line „Šios savaitės mokyklos darbai padaryti.“ (and „Galima ir vėliau“ if any).
- An answer without the key `week_left` (the old function): no card at all.
- Same quiet style as the other cards; fits 360 px with no sideways scroll; no
  inline styles in HTML (the page's CSP); text goes in as text.
- Every rule in `plan-core.js` (`weekLeft(ov, todayIso)`), tests beside the
  others; the mock gets `week_left` (made-up), `mock=empty` an empty array.

## Done when
- `node --test tests/*.test.js` green, CI green.
- The migration tried in ONE rolled-back transaction through the Supabase
  connector (`begin; … ; rollback;`) with made-up rows on 2099 days: each rule
  of "which week", a half-done lesson, a leftover, `later`; result in the PR.
  Nothing applied. No real titles or names in the PR, the tests or the mock.
- Screenshots (mock) at 375 and 1280 for H and L, not committed.
- SPEC updated. No attribution lines in commits or the PR. Never touch
  BRIEF.md, decisions.md or `.claude/launch.json`; no merge, no deploy.
