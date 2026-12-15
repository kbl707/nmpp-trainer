# UNIFY-3-old-work-bonus — today's work earns the day; old work is a bonus

Brief date: 2026-12-15 · fix A of `UNIFY-0-trainer-into-plan` · Repo:
**nmpp-trainer**, branch `unify-3-old-work-bonus`, cut from the branch
`unify-2-task-buttons` (not from master); the PR's base is that branch ·
Executor: Opus · Size: M · Stop at PR-open.

Built on the advisor's proposal at the operator's word of 2026-12-15 (build
every part to an open PR; he tests and merges). The operator decides on the
proposal by merging or not.

Start by reading `docs/BRIEF.md`, decision #8 in `docs/decisions.md`,
`docs/briefs/UNIFY-0-trainer-into-plan.md` (fix A), `SPEC.md` §14.4 and
§14.5, in `supabase/schema.sql` the functions `plan_day`, `plan_day_sync`
and `plan_day_held`, and in `planas/plan-core.js` and `planas/plan.js`:
`oldPool`, `dayTasks`, `nextOld`, `stopInfo`, `starsOf`, `starsAfter`,
`oldWeekCount`, `extraKey`, the path (the list of stops and its „+10 ⭐“
stop) and `endScreen`. The brief files are on `origin/master`; read them with
`git show origin/master:<path>` if your branch does not hold them. Then this
file. This file is the whole task. If the repo contradicts it, stop and
report.

Work in a git worktree of your own, never in the main checkout.

## Why
The page always puts one old task on the day's path, before „+10 ⭐ už visą
dieną“. The ten never waited for it, but the end screen („Šiandienos
užduotys padarytos!“) does, and an old lesson cannot be put off. To a child
the day does not end until the old task is done. The operator wants the day
to be today's tasks only, and old work to be an offer after it, for extra
stars.

## Rules that do not bend
- Do not apply the migration, do not publish the page, do not touch the live
  database. The advisor tests the migration in a rolled-back transaction.
- `plan_day_sync`, `plan_day_held` and `bonus_day` are not touched: they hold
  a day's ten for work that was handed back, and that stays.
- Work that was handed back (a returned task) stays on the path, first, as
  now.
- No change to which steps a press ticks, to the buttons of `UNIFY-2`, to
  the trainer stop, or to recordings.
- No real names or lesson texts in the repo; mock data made up.
- Never edit `docs/BRIEF.md` or `docs/decisions.md`. Never commit
  `.claude/launch.json`.
- Commit messages plain, no attribution trailers; the PR text too.

## Part 1 — the path and the end screen
- `dayTasks` hands out as many old places as „Dar vienas senas darbas“ was
  pressed for this child and day (`extra`), no longer one more than that.
  Old tasks done on this day and old tasks put off on this day stay in the
  list as now. Mind the end screen's press: it must still add the offered
  task when old tasks are already in the list.
- On the path the stop „+10 ⭐ už visą dieną“ stands after the day's own and
  the returned tasks; old tasks (taken, done today, put off) stand after it.
- The end screen then comes when the day's own tasks are done or put off,
  with no change to its rule. It offers the next old task as now; the small
  reward on the button is the task's open points **plus the old-work bonus**.
- The row „Seni darbai šią savaitę“ stays.

## Part 2 — the bonus, counted by the server
File `supabase/migrations/2026-12-15-plan-10-old-bonus.sql`, and the same in
`supabase/schema.sql`. Safe to run twice. No table change.

`plan_day` gains one constant beside the day bonus, `c_old constant int := 5`
(the only place it is set), and in its `stars` object:
- `old_bonus`: the constant;
- `week`: also `c_old` for every lesson in `old_done`;
- `today`: also `c_old` for every lesson in `old_done` whose card sits on
  `p_day`.
Nothing else in the function changes. The bonus is counted, not stored: a
step handed back takes its lesson out of `old_done` and the bonus goes with
it.

On the page: `starsAfter` adds or removes the bonus when a press makes an
old task done or not done, so the counter is right before the next re-read;
the fallback in `starsOf` and every place that shows the old task's reward
use `old_bonus` from the server, 5 when it is missing.

## Part 3 — mock and SPEC
- The mock answers with `old_bonus` and counts it the same way; its day has
  at least two old tasks to take one after the other.
- `SPEC.md` §14.4 (`plan_day`'s new key and counting) and §14.5 (the path's
  order, the end screen, the reward on the button).

## Tests
`node --test tests/*.test.js` stays green. New or changed tests: `dayTasks`
with 0, 1 and 2 presses, with a returned task, with an old task done today;
the place of the „+10 ⭐“ stop; `nextOld`; `starsAfter` for an old task done
and undone; the reward shown.

## Acceptance (put the output in the PR)
- The test run's count.
- A SQL script in the PR text, to run inside one transaction that is rolled
  back, with made-up rows: `plan_day`'s `stars` before and after an old
  (`later`) lesson's last step is ticked (week and today each gain the
  step's points plus 5; `old_week` gains 1), and after that step is opened
  again (all back). It needs a device token: say in the script where the
  advisor puts one in, do not invent one.
- With mock data in a local preview of the worktree, for H and for L: the
  path at the start of the day (no old stop), the end screen with its offer,
  the path after one old task was taken and done (text or screenshots).
- **To say in the PR:** catching up on old work is now the child's choice;
  the waiting work stays in the parents' view and the evening mail. The
  bonus also counts for old tasks done earlier in the same week.

## Out of scope
Recordings and where an old lesson with one shows (`UNIFY-4`); the number of
stars for the day; the parents' view; school-sync.
