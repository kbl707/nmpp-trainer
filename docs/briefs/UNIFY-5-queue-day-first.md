# UNIFY-5-queue-day-first — the nightly queue takes the day's own lessons first

Brief date: 2026-12-15 · part of fix B of `UNIFY-0-trainer-into-plan`,
decision #15 · Repo: **school-sync**, branch `unify-5-queue-day-first`, cut
from master · Executor: Opus · Size: S · Stop at PR-open.

This brief lives in the nmpp-trainer repo
(`docs/briefs/UNIFY-5-queue-day-first.md` on `origin/master`); the work is in
school-sync. Start by reading this file, then in school-sync
`sync/lesson-queue.mjs`, `sync/lib/lesson-queue.mjs` (`qualifyingItems`,
`heldLearners`, the function that builds the queue) and their tests in
`test/`. This file is the whole task. If the repo contradicts it, stop and
report.

Work in a git worktree of your own, never in the main checkout.

## Why
The queue orders the lessons that qualify by day, soonest first. The plan
builder re-dates every old (`later`) lesson to today at each rebuild, so old
lessons come before tomorrow's new lesson. A child can have one unheard
recording at a time, so a recording made for an old lesson holds back the
one for the lesson the child is about to do.

## What to change
- `sync/lesson-queue.mjs` also reads each lesson's `lane` from
  `plan_lessons`.
- `qualifyingItems` orders by: lessons whose lane is `today` first, any other
  lane after them; inside each group the order it has now (day, L before H,
  the lesson's sort, the key). A lesson with no lane counts as `today`.
- Nothing else changes: the same lessons qualify, the same limits and holds
  apply, the state file and the printed lines keep their shape. The lane is
  not written to the state file or to stdout.

## Rules that do not bend
- Do not run the queue or any other script against the real database, do not
  read the Keychain, do not start a sync, do not install anything. Unit
  tests only; the advisor does the real read.
- Do not open or print anything under `~/.claude/scheduled-tasks/`.
- No names of people, schools or teachers in code, tests or the PR text; the
  children are H and L; test data made up.
- Commit messages plain, no attribution trailers; the PR text too.

## Tests
`npm test` (`node --test test/*.test.mjs`) keeps its count of passing tests
plus the new ones; two tests were already red before this work and may stay
so: name them in the PR. New tests: an old lesson dated today and a `today`
lesson dated tomorrow, same child (the `today` one first); two children;
a lesson with no lane; the held and limit rules unchanged.

## Acceptance (put the output in the PR)
The test run's count before and after, and the new tests' names.

## Out of scope
Which lessons qualify; the page; the nightly task's instructions.
