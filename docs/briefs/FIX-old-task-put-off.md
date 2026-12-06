# FIX-old-task-put-off — „Dar vienas senas darbas“ opens the next old task

Brief date: 2026-12-06 · decision #14 (sixth amendment) · Repo:
**nmpp-trainer**, branch `fix-old-task-put-off` · Executor: Opus · Size: S ·
Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #14 with all its amendments in
`docs/decisions.md` (the fourth and the sixth matter here), `SPEC.md` §14
(the part on the child's page: the day list, the task screen, the end of the
day), `planas/plan-core.js` (`oldPool`, `dayTasks`, `nextOld`, `currentTask`,
`taskStates`, `extraKey`, `readExtra`), `planas/plan.js` (`S.skipped`,
`S.extra`, `tasks`, `findTask`, `endScreen`, the „Ne šiandien“ button in
`actButton`) and `tests/plan.test.js`. Then this file. This file is the whole
task. If the repo contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
Seen on the first day the children used the page: a child gets an old task,
presses „Ne šiandien“, presses „Dar vienas senas darbas“ on the end screen,
and the same old task is offered again and again.

The cause, reproduced on `master` with the page's own logic and the `?mock=1`
day of `h` (pool order `h9 h8 h10 h7 h6`):

    the day's own old task: h9 -> „Ne šiandien“
    press 1: opens h8 | in the day list: false | open old tasks in the list: h9
    press 2: opens h8 | in the day list: false | open old tasks in the list: h9
    press 3: opens h8 | in the day list: false | open old tasks in the list: h9

`dayTasks` adds at most **one** open old task, always the top of the pool,
however many times the button was pressed. So after a put-off the list still
holds only the first task; the button's task (`nextOld`) is never in the list,
is shown only through the fallback in `findTask`, and since it never enters
the list `nextOld` returns it again on every press. A second fault next to
it: what was put off is kept in memory only, while the count of presses is
stored, so after the page is opened again the put-off task stands in the day
as the next thing to do.

## Rules that do not bend
- The site and the repo are public. Children are `h` and `l` only. No names
  of people, schools or places anywhere: code, tests, commit, PR text.
- Nothing is written to the server for this. No database change, no change
  to `supabase/`, no new request.
- What the device stores holds task ids only, under a key built like
  `plan:extra:<who>:<day>`. No titles, no text.
- Do not touch the parents' view, the stars, the order of the pool
  (`oldPool`, `oldRank`) or the texts of the page.
- Never commit `.claude/launch.json`.
- Commit messages plain, no attribution trailers; the PR text too.

## What to build
1. **The day list** (`dayTasks` in `planas/plan-core.js`). It takes a fourth
   argument: the ids of old tasks put off on this day (a map `id -> true`, or
   nothing). After the returned tasks, the day's own tasks and the old tasks
   done on this day, it adds:
   - every pool task that is put off, in pool order;
   - then pool tasks not yet in the list, in pool order, one at a time, while
     fewer than `1 + extra` old tasks are in the list.
   So each press of the button gives one more place for an old task, and a
   place taken by a put-off task is not handed out again. With no put-off
   task and `extra` 0 the list is what it is now.
2. **The button** (`nextOld`) keeps its meaning: the first pool task not in
   the list. Check that with the new list it is the task the next press
   adds, so `go("task", id)` always opens a task that **is** in the list. The
   button is not shown when no such task is left (as now).
3. **Put off for the day** (`planas/plan.js`). When „Ne šiandien“ is pressed
   on a task that is old (`task.old`), its id is also stored on the device
   for this learner and day, key `plan:skip:<who>:<day>`, a JSON array of
   ids; the key and a forgiving reader live in `plan-core.js` beside
   `extraKey` / `readExtra` (anything unreadable is an empty list). On load
   the stored ids are read, go to `dayTasks`, and count as skipped, so such a
   task is never the current task and stands on the end screen with „Daryti
   dabar“. „Daryti dabar“ removes the id from the store too. A failed write
   to storage must not break the page (as with `extra`).
   The day's own tasks stay as they are: „Ne šiandien“ holds for the visit
   only and is not stored.
4. **`SPEC.md` §14**: the sentence „Ne šiandien“ moves on without a tick, for
   this visit only" gets the old-task rule; the end-of-day paragraph and the
   comment above `dayTasks` say how the list is filled. Keep it short.
5. **Tests** in `tests/plan.test.js`, on the mock day of `h`:
   - put off the day's old task, press once: the task opened is the second
     of the pool and is in the list;
   - three put-offs and presses in a row open three different tasks, in pool
     order, each in the list;
   - an old task done today, then a press: the next pool task, in the list;
   - put off, then the page opened again (same `extra`, the stored ids): the
     put-off task is in the list, is not the current task, and the button's
     task is the next of the pool;
   - a day list built with no put-off ids for another day starts with the
     top of the pool again;
   - every pool task put off: `nextOld` gives nothing;
   - the reader of the stored ids: a good array, an empty value, rubbish;
   - with no put-off ids and `extra` 0 and 1 the list equals today's
     behaviour for a child who does every task (no change for that child).

## Acceptance (put the output in the PR)
- `node --test tests/*.test.js`: all pass; the count before and after.
- The four lines above, printed again by the same small script with the new
  code (mirror `tasks()`, the button and „Ne šiandien“ as `plan.js` does
  them): each press opens a different task and "in the day list" is true.
- `git diff --stat`: only `planas/plan-core.js`, `planas/plan.js`, `SPEC.md`,
  `tests/plan.test.js`.

## Out of scope
The parents' view; the order of old work; a server-side memory of what was
put off; the same rule for the day's own tasks; any change of texts or looks.
