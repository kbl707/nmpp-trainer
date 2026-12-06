# FIX-closed-confirmed — a closed hand-in the parents confirmed stays done

Brief date: 2026-12-06 · decision #14 (fourth and fifth amendments) ·
Repo: **school-sync** (private), branch `fix-closed-confirmed` · Executor:
Opus · Size: S · Stop at PR-open.

Start by reading, in `nmpp-trainer`: `docs/BRIEF.md`, decision #14 with all
its amendments in `docs/decisions.md`, `docs/briefs/PLAN-8-builder.md`
(points 3 and 5), and in `supabase/schema.sql` the functions `plan_put_day`
and `plan_day` (how a lesson moves to another day, and that stars are counted
by the lesson's day). In `school-sync`: `SPEC.md` §3.3, `sync/plan.mjs`,
`sync/lib/plan-build.mjs` (the assignments loop, `put`, `allDone`, `HELD`,
the hide list), `config/plan.json`, `test/plan.test.mjs`,
`test/plan-8.test.mjs`. Then this file. This file is the whole task. If a
repo contradicts it, stop and report.

Work in a git worktree of your own (`git worktree add`, next to the other
worktrees of the repo, not in a temporary folder), never in the main
checkout.

## Why
Work that Classroom no longer accepts goes to the parents as a card with one
step, „Išsiųsti mokytojui“. Classroom keeps showing that work as not handed
in for ever, so the builder puts the card on every new day, also after a
parent approved the step. The lesson then moves to each new day with its
approved step, and its 15 stars move with it, because `plan_day` counts stars
by the lesson's day: they would count again in every new week. On 2026-12-06
two such cards were approved and had to be put on the hide list by hand.

## Rules that do not bend
- Learners are `h` and `l`; no name of a person, a school or a class, no
  place and no time zone in the repo, the tests or the PR text (the tests'
  `TZ` setting that is already there stays). Rows read from the live database
  are never pasted into the PR: counts only.
- The plan is written only through `plan_put_day`. You do **not** write to
  the live project: use `scripts/run-local.sh --dry-run-plan`, the fakes in
  `test/`, and rolled-back transactions. You install nothing and change no
  scheduled job.
- Do not touch `classroom/`, `supabase/`, the readers or the email.

## What to build
1. **A confirmed closed card is left where it is.** For an assignment that is
   closed and not handed in: when the plan already holds its card, that card
   has at least one step, and none of its steps is `open` or `ticked` (all
   are `approved` or `auto_done`), the builder does not send the card again.
   It stays on the day it was confirmed on (`plan_put_day` does not delete a
   card that holds an approval) and its stars stay on that day.
2. **Everything else as now:** a closed card with an open parents' step is
   sent to today's parents' lane each run; a returned tick of the child's old
   step is still sent back (PLAN-8 point 5), also on a card whose parents'
   step is approved; an assignment that later becomes handed in follows the
   handed-in rule as it does today.
3. The run's output counts such cards (one number per learner, next to
   `hidden` and `returned`), and `SPEC.md` §3.3 and the comments at the top
   of the files follow the code.
4. `config/plan.json`: take `assign:c7424bc22` (h) and `assign:cc7b1fc7a` (l)
   out of `hide` — they are exactly this case, and the rule now covers them.
   The older entry of `h` stays.

## Tracer bullet first
One closed assignment with its parents' step `approved` in the fake's
existing plan → no card for it in the `plan_put_day` input. Then the other
cases, then the count, then the config.

## Acceptance (paste in the PR)
1. `node --test` output (the two older red tests may stay red). New tests: a
   closed card whose parents' step is approved is not sent, on the same day
   and on a later day; one whose step is open is sent; one approved with a
   returned child's step is sent; one approved that becomes handed in; the
   count in the run's output.
2. `scripts/run-local.sh --dry-run-plan` against the live database, counts
   only, per learner: cards by lane on master and on this branch, the number
   of confirmed closed cards left alone (2 are expected today: one each), and
   no `hide:` warning for the two entries taken out.
3. One rolled-back transaction: a lesson with an approved step on day D, a
   `plan_put_day` for day D+1 that does not name it → the lesson is still on
   day D with its step approved. Made-up rows.

## Not in this brief
The email (it still lists the assignment the way Classroom shows it), the
page, the database functions, the readers, a general hide control for the
parents. Do not start them.
