# PLAN-2-builder — fill the plan page from what the database already holds

Brief date: 2026-12-04 · decision #14 · Repo: **school-sync** (private),
branch `plan-2-builder` · Executor: Opus, effort high · Size: L · Stop at
PR-open.

Start by reading, in `nmpp-trainer`: `docs/BRIEF.md`, decision #14 with its
amendments in `docs/decisions.md`, SPEC §14, the comment above `plan_put_day`
in `supabase/migrations/2026-12-04-plan.sql`, and the `DAYS` / `DATA` constants
inside `h/index.html` and `l/index.html` (the weekly lesson timetable). In
`school-sync`: `README.md`, `SPEC.md`, `sync/run.mjs`, `sync/digest.mjs`,
`sync/lib/dates.mjs`, `supabase/classroom.sql`. Then this file. This file is the
whole task. If a repo contradicts it, stop and report.

## Why
The plan page (`/planas/`) is live and empty except for one day seeded by hand.
The database already holds what a plan needs: the teachers' lesson posts of the
week with what they ask for (`school_classroom_posts`), the open Classroom
assignments (`school_classroom`), the Eduka tasks (`school_topics`) and the
trainer's sets (`task_sets`, `results`). This brief turns those rows into day
plans and writes them through `plan_put_day`, on every run of the sync. No new
reading from any website is in this brief.

## Rules that do not bend
- school-sync is private, but the plan tables are read by a public page:
  learners are `h` and `l`; never write a person's or a school's name into a
  plan row. Titles and texts come only from rows the readers already cleaned.
- Write the plan only through `plan_put_day` (service role). Never touch
  `plan_steps.state` or any other `plan_*` table directly. Never write a code,
  a hash or a device row.
- The builder is plain code: same input rows → same plan. No model call.
- Do not change the readers, the scheduled task, the mail layout, the launchd
  files or `install-local.sh`. Do not install anything on the Mac. Do not merge.
- Live writes during development: none. Use a dry run (below) and tests with a
  fake client; `plan_put_day` may be called live only inside
  `begin; … rollback;` through the SQL tool.

## What to build
`sync/plan.mjs` (entry) and `sync/lib/plan-build.mjs` (pure functions), called
from `sync/run.mjs` after the Eduka sync and before the mail, for each learner,
whenever a run does a sync or sends the mail. A failure in the plan step is
logged and reported in `sync_runs` (source `plan`) and never blocks the mail.

**Days.** "Today" is the date on the Mac's own clock at the start of the run
(the same rule as the mail's subject, `clockAt(now, clockZone)`). Build today
and the remaining days of the current week through Sunday; from Friday on, also
next week once its posts exist.

**Lessons → days.** A week's lesson posts of one subject, ordered by lesson
number, fill that subject's slots in the weekly timetable in order. A post that
covers two lessons („58–59 pamokos“) takes two slots and sits on the day of its
first. A post with no lesson number sits on the subject's first slot of the
week. Read the timetable from a file in school-sync
(`config/timetable.json`, generated once by a small script from the two
`DATA` constants; trainer slots in `DATA` are not lessons). Map the readers'
subject codes to the timetable's names in one table, and fail the plan step
loudly for an unknown code rather than guess.

**A lesson card** (`kind: "lesson"`, `source: "classroom"`,
`ext_key: "post:" + external_id`): title without the „NN pamoka.“ prefix,
`lesson_no`, and steps parsed from `todo`:
| Found in the text | Step | confirm | points |
|---|---|---|---|
| textbook pages („Vad. … psl.“, „Vadovėlis … psl.“) | `textbook` | `child` | 2 |
| workbook or notebook pages („prat.“, „pratybos“, „užrašai“) | `workbook` / `notebook` | `parent` | 5 |
| an Eduka task name | `eduka` | `auto` when a `school_topics` row of that learner has the same title (done when its status is a finished one), otherwise `parent` | 5 |
| anything else the text asks for (read, write, learn, make) | `read` / `other` | `child` | 2 |
| nothing parseable | one step „Peržiūrėk pamokos medžiagą“ | `child` | 2 |
Step keys must be stable across runs (kind + a short hash of the label), so a
tick survives a refresh.

**Lithuanian** is attended live: its lesson cards get the note „Gyva pamoka“ and
keep their steps.

**Hand-ins.** Every open, not closed row of `school_classroom` becomes a card
(`kind: "test"` when the title names a check test, test or dictation, else
`"homework"`; `ext_key: "assign:" + external_id`) with `hand_in` =
`{where: "Classroom → <subject in Lithuanian>", due, state}` and one `auto`
step of 15 points, done when the row is handed in. It sits on **today** every
day until it is handed in (so it cannot be missed), ordered by due date, overdue
first. Closed rows are left out.

**Eduka tasks** with a due date and no lesson card of their own: a `homework`
card on the due day, or today when overdue; one `auto` step, 5 points.

**Trainer sets**: one `trainer` card per `task_sets` row of the day with one
`auto` step (5 points; 10 for the weekly test and the long session), done when a
non-interrupted `results` row exists, and a link to the trainer page for that
date (`https://kbl707.github.io/nmpp-trainer/?date=…` for `h`,
`…/l/uzduotys/?date=…` for `l`).

**Roll-over.** A lesson card of an earlier day this week or last week that still
has an open step moves to today (same `ext_key`, new day). Cards whose steps are
all done stay on their day.

**Order on a day**: hand-ins due within two days, then lessons in timetable
order, then trainer, then other hand-ins and Eduka homework.

**Dry run.** `scripts/run-local.sh --dry-run-plan` builds the plans and prints,
per learner and day, the card titles with step counts, and writes nothing.

## Tracer bullet first
One subject, one learner, one day, from real rows to `plan_put_day` inside a
rolled-back transaction: `h`, maths, the current week. Show the input rows and
the resulting `plan_day`-shaped JSON in the PR. Then widen.

## Acceptance (paste in the PR)
1. `node --test` output; new tests cover: lesson → day mapping (single, double
   and unnumbered posts; a week with fewer posts than slots and with more),
   each row of the step table, stable step keys, roll-over, hand-in cards,
   unknown subject code, a failing `plan_put_day` not blocking the mail.
2. `--dry-run-plan` output for both learners for the current week.
3. The tracer transaction output, plus a second `plan_put_day` with the same
   input (nothing changes) and one after a step was ticked (the tick stays).
4. The list of every text field the builder copies into a plan row, and from
   which column.
5. The two red tests that predate this branch (`focus.run` and the digest dry
   run with October fixtures) may stay red; say so and touch nothing in them.

## Not in this brief
Material links inside posts, Tamo, results and marks, points on screen, the
email's shorter layout, anything on the Mac. Do not start them.
