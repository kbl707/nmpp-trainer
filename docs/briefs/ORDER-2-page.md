# ORDER-2-page — missed maths lessons lead the old work (the page)

Brief date: 2026-12-07 · decision #14 (seventh amendment) · Repo:
**nmpp-trainer**, branch `order-2-page` · Executor: Opus · Size: S · Stop at
PR-open.

Start by reading `docs/BRIEF.md`, decision #14 with all its amendments in
`docs/decisions.md` (the seventh is this task), `docs/briefs/ORDER-1-builder.md`
(what the builder sends), `SPEC.md` §14 (the old-work order),
`planas/plan-core.js` (`MAIN_SUBJECTS`, `oldRank`, `oldPool`, `dayTasks`,
`nextOld`) and `tests/plan.test.js`. Then this file. This file is the whole
task. If the repo contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
The old work is offered by a fixed order: hand-ins with a date, other
hand-ins and Eduka tasks, lessons of the main subjects, the rest. A missed
maths lesson is in the third group, behind every hand-in, so a child who is
behind in maths meets the missed lessons weeks later. The builder (ORDER-1)
now makes the day's maths stop the oldest unfinished lesson and sends the
other waiting maths lessons as `later` cards in lesson order. The page must
offer those first.

## Rules that do not bend
- The site and the repo are public. Children are `h` and `l` only. No names
  of people, schools or places anywhere.
- No server change, nothing under `supabase/`, no new request, no change of
  texts or looks, nothing in the parents' view.
- Only `planas/plan-core.js`, `SPEC.md` and `tests/plan.test.js` may change.
- Never commit `.claude/launch.json`.
- Commit messages plain, no attribution trailers; the PR text too.

## What to build
1. `planas/plan-core.js`: a list `IN_ORDER_SUBJECTS = ["matematika"]`. In
   `oldRank` a `later` card that is a lesson (not a hand-in, not an Eduka
   card) of such a subject gets a rank before every other, and inside that
   rank the server's order stays (the builder sends them in lesson order).
   Everything else in the order stays as it is.
2. Nothing else changes: one old task a day, the button, the put-off rule
   (sixth amendment) work on the new order as they are.
3. `SPEC.md` §14: the sentence on the old-work order names the new first
   rank.
4. Tests in `tests/plan.test.js`:
   - a pool with a dated hand-in, an undated hand-in, an Eduka card, two
     `later` maths lessons (server order 62 then 72) and a lesson of another
     main subject: the pool starts with the two maths lessons in server
     order, the rest in the present order;
   - a maths hand-in and a maths Eduka card keep their present ranks;
   - `dayTasks` with `extra` 0 gives the first maths lesson as the day's old
     task; one press of the button (`nextOld`) gives the second;
   - a put-off maths lesson (sixth amendment) keeps its place and the button
     gives the next one;
   - a pool with no `later` maths lesson is ordered exactly as before.

## Acceptance (put the output in the PR)
- `node --test tests/*.test.js`: all pass; the count before and after.
- `git diff --stat`: only the three files.

## Out of scope
The builder, other subjects, a label that tells a child why a lesson is
offered, the parents' view.
