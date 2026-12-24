# FIX-focus-test-date — the focus test no longer depends on today's date

Repo: the sibling repo (`school-sync`), one branch, one PR. Found 2026-12-24
during the review of WEEK-2: one test of the suite fails on master.

## What is wrong

`test/pipeline.test.mjs`, test "focus.run writes one school_focus row per
learner, never mixes them, and logs no sync_runs row": expects L's weak topic
`Laikas`, gets an empty list.

The test's made-up rows are dated October 2026 and the file has a fixed
`NOW` (2026-10-13). `focus.run({ sb, learners })` takes no date: it calls
`buildFocusForLearner(sb, learner)`, which falls back to the real clock. Once
the real date moved past the window for weak topics, the row dropped out. The
test passed only while the calendar was close to its data.

## What to build

1. `sync/focus.mjs`: `run` takes an optional `now` and hands it to
   `buildFocusForLearner`. Without it the behaviour is as today (the real
   clock). `sync/run.mjs` is not changed.
2. `test/pipeline.test.mjs`: all three `focus.run(...)` calls pass the file's
   `NOW`, so no test in the file reads the real clock for the focus.
3. In the same file one assertion message names the children by first names.
   Change it to H and L. No first name of a person stays anywhere in the file.
4. Check the rest of the suite for the same pattern (a stage called without
   the test's fixed date while the data is dated). Fix only what fails or
   would fail on another date for the same reason; list anything else in the
   PR, do not change it.

## Not in this brief

No change to what the focus stage computes, to the sync, the mail or the
installed copy. Nothing to install. No database change.

## Proof for the PR

`npm test`: all tests pass (370 of 370 today). And the same run with the
clock moved, to show the test no longer depends on the date: for example a
second run of `test/pipeline.test.mjs` under a faked date a year ahead, if
the repo has a simple way to do that; if not, say so and explain why the
change is enough.

## Rules

Children are H and L only; no names of people, schools or places. Stop at
PR-open. Stop and report if the repo contradicts this brief.
