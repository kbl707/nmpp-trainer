# ORDER-1-builder — maths in lesson order (the builder)

Brief date: 2026-12-07 · decision #14 (seventh amendment) · Repo:
**school-sync** (private), branch `order-1-builder` · Executor: Opus ·
Size: M · Stop at PR-open.

Start by reading, in `nmpp-trainer`: `docs/BRIEF.md`, decision #14 with all
its amendments in `docs/decisions.md` (the seventh is this task),
`docs/briefs/PLAN-8-builder.md`. In `school-sync`: `SPEC.md` §3.3,
`sync/plan.mjs` (`loadInputs`, `describePlan`, `run`),
`sync/lib/plan-build.mjs` (`placeWeek`, the lesson cards loop, `put`,
`allDone`, `doneLane`, the order on a day), `config/plan.json`,
`test/plan.test.mjs`, `test/plan-8.test.mjs`, `test/fake-plan.mjs`. Then this
file. This file is the whole task. If a repo contradicts it, stop and report.

Work in a git worktree of your own (`git worktree add`, next to the other
worktrees of the repo, not in a temporary folder), never in the main
checkout.

## Why
The builder puts each lesson post on its timetable day. A lesson of an
earlier day that is not finished becomes old work (`later` on today), and the
page offers old work one a day, hand-ins first. So a child who missed maths
lessons 61 and 62 gets lesson 72 as the day's maths and meets 61 and 62 weeks
later, though 72 builds on them.

## Rules that do not bend
- No names of people, schools or places in code, tests, commits or the PR
  text. Children are `h` and `l`.
- The builder stays pure: same input rows, same plan. No clock, no database
  in `plan-build.mjs`.
- Writes only through `plan_put_day`, as now. No database change, no
  migration.
- Nothing changes for a subject that is not in the new list: with an empty
  list the built plan is byte for byte what it is now (a test says so).
- Do not run `scripts/install-local.sh`, do not touch the scheduled jobs, do
  not run anything that writes to the database. `scripts/run-local.sh
  --dry-run-plan` writes nothing and is allowed.
- Commit messages plain, no attribution trailers; the PR text too.

## What to build
1. **The list.** `config/plan.json` gets `"in_order": ["matematika"]`
   (subject codes, for both learners; the note line says what it is). An
   unknown code is a warning, not a failure. `sync/plan.mjs` reads it and
   hands it to `buildPlan` (`inOrder`, default `[]`).
2. **What the plan holds.** `loadInputs` also reads `lane` of every
   `plan_lessons` row; `existing` entries carry it (`lane`). A fake or a
   database without the value behaves as "not known".
3. **Today's stop of an in-order subject** (lesson cards only: `post:` cards
   of kind `lesson`; hand-ins, Eduka cards and trainer sets are untouched).
   Only **today** is ruled; days after today are built as now and are ruled
   when they become today.
   - *Candidates*: the subject's lesson cards the builder makes now whose
     timetable day is today or earlier and that are not finished (`allDone`
     false), i.e. today's own lesson(s) and the ones that are `later` on
     today under the present rule. Hidden cards are not candidates.
   - *The holder*: when the plan already holds, on today in lane `today`, a
     lesson card of the subject with at least one step that is not `open`
     (begun or finished), that card keeps today's stop, finished or not: it
     is sent on today in lane `today`. Every candidate that is not a holder
     is sent `later` on today.
   - *No holder*: if today's timetable has a slot of the subject, the
     candidate with the lowest lesson number (a card with no number counts by
     its timetable day and slot, after numbered ones of an earlier day —
     keep it simple and say in SPEC what you chose) is sent on today in lane
     `today`; every other candidate is sent `later` on today. If today has no
     slot of the subject, all candidates are `later` on today, as now.
   - A finished lesson that is not a holder is handled as now.
   - `claim()` (the Eduka names a lesson card takes) stays as it is for every
     card that is sent.
4. **Order in `later`.** Among the `later` lesson cards of one in-order
   subject, a lower lesson number always stands before a higher one, started
   or not. Where these cards stand among the other `later` cards stays as it
   is now (the page decides what it offers first; brief ORDER-2-page).
5. **The count.** Per learner and subject: how many lessons wait behind
   today's stop. In the dry run one line per learner (for example
   `h eilės tvarka: matematika — šiandien 61 pamoka, laukia 2`), in the log
   line and in `sync_runs.detail` (`in_order`). Lesson numbers only, no
   titles.
6. **One hide entry.** `config/plan.json` `hide.h` gets `post:mfea67101` (a
   revision lesson for a test that is already handed in), so the queue of `h`
   starts at the next lesson.
7. **`SPEC.md` §3.3**: a short paragraph "In-order subjects" with the rule,
   the holder and the known limit (lesson posts older than last week are not
   read, so a lesson unfinished for longer leaves the queue).

## Tests (new file `test/order-1.test.mjs`, the fakes as in the other plan tests)
- tracer: lessons 61, 62 (last week, unfinished, in the plan) and 72 (today's
  own): today holds 61 in lane `today`; 62 and 72 are `later` on today, 62
  before 72;
- the next run the same day after 61 was begun (a step `ticked`): 61 is
  still today's stop; after 61 is finished (all steps done): still 61 on
  today in lane `today`, no second maths lesson in lane `today`;
- the next day with 61 finished: today's stop is 62; and with 61 and 62
  finished: 72, then nothing waits;
- today's own lesson begun under the old rule (72 on today, lane `today`, a
  step ticked) with 61 and 62 open: 72 keeps the stop, 61 and 62 are `later`,
  61 before 62;
- a day with no maths slot: nothing in lane `today` for maths, the
  candidates `later` in lesson order;
- a hidden candidate is skipped: the next one takes the stop;
- nothing behind: a child with no unfinished earlier maths lesson gets the
  same plan as with an empty list;
- an empty list: the plan equals the present one for the fixture days of
  `plan.test.mjs` / `plan-8.test.mjs` (deep-equal);
- another subject (for example `lietuviu`) in the same fixture is untouched;
- the count in the dry run and in `sync_runs.detail`;
- `config/plan.json`: `in_order` is `["matematika"]`, the hide entry is there.

## Acceptance (put the output in the PR)
- `TZ=Europe/Vilnius node --test test/*.test.mjs`: counts before and after;
  only the two known older red tests may fail ("focus.run writes one
  school_focus row per learner…", "digest dry run builds the mail from the DB
  and sends nothing").
- `scripts/run-local.sh --dry-run-plan` from your worktree, on master and on
  the branch: per learner the cards per lane, and for maths the lesson number
  in lane `today` on today and the numbers waiting, before and after. Numbers
  and counts only, no titles, no names.
- `git diff --stat`.

## Out of scope
The page (ORDER-2-page), other subjects, reading lesson posts older than
last week, the email, the readers, the database.
