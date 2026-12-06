# PLAN-8-builder — the whole old-work pool, hand-in text, returned work

Brief date: 2026-12-06 · decision #14 (fourth amendment, 2026-12-06) ·
Repo: **school-sync** (private), branch `plan-8-builder` · Executor: Opus ·
Size: M · Stop at PR-open.

Start by reading, in `nmpp-trainer`: `docs/BRIEF.md`, decision #14 with all its
amendments in `docs/decisions.md`, `docs/briefs/PLAN-4-builder.md`,
`docs/briefs/PLAN-6-page.md` ("The contract with the builder" and "Database")
and `docs/briefs/PLAN-7-handin-text.md` ("This contract is fixed"). In
`school-sync`: `SPEC.md` §3.3, `sync/plan.mjs`, `sync/lib/plan-build.mjs`,
`sync/digest.mjs`, `sync/lib/digest-render.mjs`, `sync/lib/classroom.mjs`,
`config/plan.json`, `test/plan.test.mjs`, `test/fake-plan.mjs`. Then this
file. This file is the whole task. If a repo contradicts it, stop and report.

Work in a git worktree of your own (`git worktree add`), never in the main
checkout: another session builds `PLAN-7-handin-text` in the same repo, in
`classroom/` and `supabase/classroom.sql`. Do not touch those.

## Why
The new children's page (PLAN-6) offers old work one task at a time and never
shows the pile, so the plan must hold all of it; today some of it is left out.
The operator also agreed how trust works: stars at once on the child's word,
and the same stars back to waiting when the evening check does not find the
upload. The builder is the one who knows that.

## Rules that do not bend
- Learners are `h` and `l`; no name of a person, a school or a class, no
  place and no time zone in the repo, the tests or the PR text (the tests'
  `TZ` setting that is already there stays). Rows read from the live database
  are never pasted into the PR: counts only.
- The plan is written only through `plan_put_day`. You do **not** write to the
  live project: use `--dry-run`, the fakes in `test/`, and rolled-back
  transactions. You install nothing and change no scheduled job.
- Both new inputs may be missing on the day this is installed (the columns of
  PLAN-7, the functions of PLAN-6): the builder must then build exactly what
  it builds today, without an error.

## What to build
1. **Hand-in cards carry the task.** `note` = the assignment's `todo` (PLAN-7),
   or, without it, the note the card gets today; at most 600 characters, cut
   at a word. `links` = the assignment's `links` through the same rule as a
   post's (https only, one per address, the limit), the own page included.
2. **Every open hand-in Classroom still accepts is in the plan for the
   child.** The 30-day rule no longer sends one to the parents: an assignment
   that is not handed in and not closed is `today` on its do day, or `later`
   on today when its date has passed or it has none, however old. One due
   later than the days built stays `parent`, as now. `old_after_days` is no
   longer read (a value in the config is ignored with one warning line).
3. **Work Classroom no longer accepts goes to the parents.** A closed
   assignment that is not handed in gets a `parent` card with the note
   „Classroom šio darbo nebepriima. Parašykite mokytojui ir paprašykite
   leidimo atsiųsti darbą el. paštu.“ and one step, kind `hand_in`, confirm
   `parent`, 15 points, label „Išsiųsti mokytojui“. It is never `today` or
   `later`.
4. **Every open Eduka task is in the plan.** A task with no date that is not
   finished and that no lesson card names gets a `later` card on today, after
   the dated ones, the oldest first (by when it was first seen).
5. **Returned work.** A hand-in step that the plan holds as `ticked`, whose
   assignment is still not handed in, is sent with `"returned": true` when the
   learner's last good Classroom read was recorded at least 30 minutes after
   the tick. `loadInputs` therefore reads the steps' `ticked_at` and the time
   of that read. A read that failed, or none since the tick, returns nothing.
   Only Classroom hand-in steps; never Eduka, trainer or lesson steps. The
   run's output counts the returns.
6. **The evening email** gets, per child and only when there is one, a short
   block „Pažymėjo „įkėliau“, bet Classroom darbo dar nemato“ with subject and
   title of each returned hand-in that is still open. No block otherwise.
7. `SPEC.md` §3.3 and the comments at the top of the files follow the code.

The order inside the `later` lane stays the builder's own; the page ranks the
pool itself (PLAN-6).

## Tracer bullet first
One assignment with `todo` and `links` in the fake → the card's `note` and
`links` in the `plan_put_day` input. Then points 2–4, then the returned rule,
then the email block.

## Acceptance (paste in the PR)
1. `node --test` output (the two older red tests may stay red). New tests: a
   card with text and links, and one without the columns; an assignment 60
   days late and still accepted; a closed one; an Eduka task with no date,
   one a lesson card names, a finished one; the returned rule at 29 and 31
   minutes, with a failed read, with a handed-in assignment, with an Eduka
   step; the email block present and absent.
2. `node sync/plan.mjs --dry-run` against the live database, counts only, per
   learner: cards by lane before (master) and after (this branch), how many
   hand-in cards against Classroom's open count, how many Eduka cards against
   Eduka's open count, how many returns. Explain every difference left.
3. One rolled-back transaction with the PLAN-6 migration from its branch (if
   it is there by then; say so if not): a ticked hand-in step, a
   `plan_put_day` with `"returned": true`, the step open again.

## Not in this brief
The page, the readers, the database functions, the scheduled task, Tamo. Do
not start them.
