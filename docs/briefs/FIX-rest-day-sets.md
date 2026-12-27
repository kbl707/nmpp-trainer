# FIX-rest-day-sets — a day with a trainer set is written ahead, Saturdays, Sundays and free days too

Repo: the sibling repo (`school-sync`), one branch, one PR. Asked for by the
operator on 2026-12-27 („write a fix to include sundays“).

## What is wrong

The plan builder writes two days: today and the next study day (decision #17,
`sync/lib/plan-build.mjs`: `stored = [today, outlook[1]]`). A study day is
Monday to Friday. So:

- a Saturday is written only by the runs of that Saturday itself;
- a Sunday or a free day is written only if a run happens on that day, and the
  schedule has no Sunday runs.

A trainer set scheduled on such a day has no card on the plan page until then,
and the page says „Šios dienos planas dar neparuoštas.“ Seen twice:
2026-12-26 (a Saturday: the morning run failed, the card came with the hourly
catch-up) and 2026-12-27 (a Sunday: no card at all; added by hand).

## What to build

1. **Ahead days.** In `buildPlan`, besides today and the next study day, every
   day strictly between them that holds at least one trainer set of the
   learner that is not hidden is written too. Call these the ahead days.
2. **What an ahead day holds.** Only its trainer cards, in lane `today`, in
   the builder's own trainer order (maths first), each the same card the
   builder makes for a set on today: the step „Atlikti treniruotę“ (done when
   the set is in `doneSets`), the link to the trainer on the set's own date,
   the minutes. No lesson, hand-in, Eduka task, holder or top-up goes on an
   ahead day, and nothing is taken from the pool for it.
3. **Today and the next study day do not change.** With the same input, the
   cards, lanes, order and minutes of today and of the next study day are
   exactly what they are now, whether or not an in-between day holds a set.
4. **The result.** `stored` lists the ahead days too, in date order; `days`
   has an entry for each. The outlook is unchanged (today and the study days
   after it, ten in all).
5. **When an ahead day becomes today** (a Saturday's own runs, or any run on a
   Sunday or a free day) nothing changes from now: the day is built as today.
   The trainer card keeps its `ext_key`, so `plan_put_day` updates it and a
   done step stays done.
6. **A set that left an ahead day** (removed, moved or hidden after the day
   was written): the next run must not leave its card there. `putCalls` skips
   a day with no cards today. For a day between today and the next study day
   on which the plan already holds a trainer card (`existing`) and the build
   has none, the day is put with an empty list, so `plan_put_day` removes the
   card unless it holds a tick or an approval. Read `plan_put_day` in the
   trainer repo's `supabase/schema.sql` first; if it does not accept an empty
   list, do not change the database: leave this point out and say so in the PR.
7. **`sync/plan.mjs`.** The dry-run listing marks the ahead days as written,
   and the run's log line counts them. The range of trainer sets read already
   covers the in-between days; a test shows it.
8. **Comments.** The header comments of `sync/lib/plan-build.mjs` and
   `sync/plan.mjs` say which days are written. The trainer repo is not edited.

## Not in this brief

No Sunday runs in the schedule. No carrying of an unsolved set to a later day.
No change to the mail, the outlook, the plan page or the database. Nothing is
installed: the install is a separate step on the operator's yes.

## Tests written first

Made-up rows only; the children are H and L, no name of a person anywhere.

1. Today a Friday, a set on the Saturday: the Saturday is in `stored` and
   holds exactly that card; today and the Monday equal the result of the same
   input without the set.
2. Today a Saturday, a set on the Sunday: the Sunday is written; the card's
   link ends in the Sunday's date.
3. Today a Friday, sets on the Saturday and the Sunday: both days written.
4. A free day (`day.free_days`) with a set, between today and the next study
   day: written.
5. No set on any in-between day: `stored` is today and the next study day, and
   the whole result equals today's builder's (the existing suite passes
   unchanged).
6. A hidden set: its day is not written. A done set: its step is sent done.
7. Two sets on one ahead day: maths first, `sort` 1 and 2.
8. `putCalls`: an ahead day's call comes before today's; point 6's empty call
   is made only for a day that holds a trainer card and gets none.

## Proof for the PR

`npm test` with the count before and after. The builder is pure: no run
against the real database, no secret read. List anything found that the brief
did not foresee; do not change it.
