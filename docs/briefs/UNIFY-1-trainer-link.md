# UNIFY-1-trainer-link — a finished set marks its plan stop done at once

Brief date: 2026-12-15 · step 1 of `UNIFY-0-trainer-into-plan` · Repo:
**nmpp-trainer**, branch `unify-1-trainer-link` · Executor: Opus · Size: S ·
Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #8 in `docs/decisions.md`,
`docs/briefs/UNIFY-0-trainer-into-plan.md` (only "What happened" and step 1),
`SPEC.md` §14.2, §14.4 and §14.5, in `supabase/schema.sql` the functions
`plan_tick`, `plan_day_sync`, `plan_day_held` and `plan_put_day` and the
tables `results`, `task_sets`, `plan_lessons`, `plan_steps`, and in
`planas/plan-core.js` and `planas/plan.js`: `taskKind`, `taskView`,
`stepsToTick`, `actButton`, `taskScreen`, `onDone`, `onReturn`. Then this
file. This file is the whole task. If the repo contradicts it, stop and
report.

Work in a git worktree of your own, never in the main checkout.

## Why
A child finishes a trainer set and the day's plan still shows the trainer
stop as open: the plan learns about a result only when school-sync rebuilds
it, a few times a day. Meanwhile the stop's screen offers „Padariau“ after
the trainer link was opened, so a child can mark the stop done without doing
the set, and nothing ever checks that tick. A trainer result is exact proof;
the stop should follow it and nothing else.

## Rules that do not bend
- Do not apply the migration, do not publish the page, do not touch the live
  database. The advisor tests the migration in a rolled-back transaction.
- No change to the trainer (`app.js`, `index.html`, `/h/`, `/l/`): it keeps
  saving results exactly as now.
- No change to `plan_tick`, `plan_day_sync`, `plan_put_day`, `plan_day`, the
  stars, the sign-in or the setup. Hand-in and Eduka tasks keep „Įkėliau“ /
  „Padariau“ and the child's tick on their automatic steps: that is how a
  reader later confirms them or hands them back.
- No real names, set titles or lesson texts in the repo; mock data made up.
- Never edit `docs/BRIEF.md` or `docs/decisions.md`. Never commit
  `.claude/launch.json`.
- Commit messages plain, no attribution trailers; the PR text too.

## Part 1 — database
File `supabase/migrations/2026-12-15-plan-9-trainer-done.sql`, and the same
in `supabase/schema.sql`. Safe to run twice. No table change.

A trigger function `plan_trainer_done()` (`security definer`,
`set search_path = public, pg_temp`, execute revoked from `public`, `anon`
and `authenticated`) and a trigger on `results`, after insert, for each row:

- It acts only when the new row has `interrupted = false`.
- It finds the learner from `task_sets` by the row's `task_set_id` (not from
  the row's own `learner`, which the client writes), then the card
  `plan_lessons` with that learner, `kind = 'trainer'` and
  `ext_key = 'trainer:' || <set id>`, and on it the steps of kind `trainer`
  whose state is `open` or `ticked`. Those become `auto_done`; `ticked_at`
  and every other column stay as they are. Steps that are `approved` or
  `auto_done` are not touched. No card, or no such step: nothing happens.
- For each step it changed it runs `plan_day_sync(learner, the card's day)`,
  so the day's ten are granted when this was the day's last open step.
- A result is never lost because of the plan: everything above sits in a
  block that catches any error and lets the insert go through (a `warning`
  is enough). The trigger returns the new row unchanged.

## Part 2 — the trainer stop on the page
- `stepsToTick` leaves out steps of kind `trainer`. Nothing else changes in
  it: every other open step, `auto` ones included, is ticked as now.
- A trainer task's screen (`taskKind` = `trainer`) never shows „Padariau“.
  Its main button stays „Pradėti“ and opens the trainer link, before and
  after it was opened. Once it was opened on this visit and the step is
  still open, one quiet line shows under the button: „Kai baigsi užduotis,
  sustojimas pasižymės pats.“ A trainer card with no link shows the title
  and that line, and no button.
- When the child comes back to the tab the page already re-reads the day
  (`onReturn`). Check that after such a re-read a trainer step that is now
  `auto_done` shows its stop as done on the path, moves the child on as any
  finished task does, and counts its points; fix only what does not. No new
  polling, no timers.
- A trainer step that is already `ticked` (from before this change) shows as
  it does today.

## Part 3 — mock and SPEC
- Mock: after the trainer link of a mock trainer stop was opened, the mock's
  next re-read of the day returns that step as `auto_done`, so the whole flow
  can be seen in a preview without a database.
- `SPEC.md`: §14.4 gains the trigger (what it reads, what it changes, that it
  never fails the insert); §14.5's line for the trainer task now says the
  button only opens the trainer and the stop follows the result; the Eduka
  task keeps „Pradėti“, then „Padariau“.

## Tests
`node --test tests/*.test.js` stays green. New tests for the pure parts:
`stepsToTick` with a trainer step alone, with a trainer step beside other
steps, and with `auto` hand-in and Eduka steps (still ticked); `taskView`
for a trainer task opened and not opened (never a `done` act), and unchanged
for a lesson, a hand-in and an Eduka task; the mock's re-read.

## Acceptance (put the output in the PR)
- The test run's count.
- A SQL script in the PR text, written to run inside one transaction that is
  rolled back, with made-up rows, showing each case's before and after:
  1. an open trainer step, a result with `interrupted = false` → `auto_done`,
     and the day is passed when it was the day's last open step;
  2. the same with `interrupted = true` → nothing changes;
  3. a `ticked` trainer step → `auto_done`, `ticked_at` kept;
  4. a second result for the same set → nothing changes, no error;
  5. a result for a set that has no card → the insert succeeds, nothing else;
  6. an `approved` trainer step, and another learner's card → untouched;
  7. a card whose other step is of another kind → that step untouched.
  The advisor runs it on the real database, rolled back.
- With mock data in a local preview of the worktree: the trainer stop's
  screen before and after the link was opened, and the path after the
  re-read (text of the page or screenshots).

## Known limits (say them in the PR, do not solve them)
- `results` is writable with the public key, so a written result marks the
  stop done. The rebuild trusts results the same way today.
- A result that could not be saved (the device was offline) leaves the stop
  open until the trainer saves it on a later visit. There is no way for a
  parent to mark a trainer stop done by hand.

## Out of scope
The trainer's look, its address or its sign-in; one tab instead of two; the
other fixes of `UNIFY-0` (the way back, the buttons of other tasks, old
work, recordings); school-sync (its rebuild already keeps `auto_done`).
