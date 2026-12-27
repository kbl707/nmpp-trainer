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

---

# Amendment 1 — an unsolved set is carried forward

Added 2026-12-27 on the operator's word („carry unsolved sets forward too“).
Same branch, same PR. Everything above stays as written.

## What is wrong

`loadInputs` reads trainer sets from today onward only. A set of an earlier
day that was not solved is unknown to the builder: its card stays on its old
day and never comes back onto a day the child sees. It had to be moved by hand
on 2026-12-26 and again on 2026-12-27.

## What to build

1. **Reading.** `sync/plan.mjs` `loadInputs` reads the learner's sets from
   `today − CARRY_BACK_DAYS` (a new exported constant, 14) to the last day it
   reads now. `doneSets` covers them all, by the rule it has now (a result
   that was not interrupted).
2. **A carried set** is a set of the learner with a date before today and not
   older than `CARRY_BACK_DAYS`, not in `doneSets`, and not hidden.
3. **Where it goes.** Only on today, never on the next study day or an ahead
   day. The oldest carried set goes in lane `today`, after today's own trainer
   cards. Every other carried set goes in lane `later` on today, oldest first.
   So a day gets one carried set at most, and a backlog clears one a day.
4. **The card** is the trainer card the builder makes now: the same `ext_key`
   (so `plan_put_day` moves the card from its old day, never makes a second
   one), the step „Atlikti treniruotę“, the link to the trainer on the set's
   own date, the minutes by the rule there is. Its `note` is the fixed text
   „Liko iš ankstesnės dienos.“
5. **The day's amount.** The carried set in lane `today` counts in the day's
   amount the way today's own trainer sets do, so the top-up lessons shrink by
   it; nothing else of the day's filling changes. A carried set does not fill
   a subject's place of step 5 (`setFills` is for a day's own sets).
6. **Solved or too old.** Once a carried set is solved, the next run sends its
   card done, as for any set of today. A set older than `CARRY_BACK_DAYS` is
   no longer sent; `plan_put_day` then removes its open card from today.
7. **The outlook** does not show carried sets (each day there is computed as
   if the days before it were finished). The mail is not changed; if its text
   is built from the plan's cards, the carried card appears there like any
   other card of today, and the PR says so.
8. **The dry-run listing and the log line** say how many sets were carried.

## Tests written first, added to the list above

9. A set of yesterday without a result: on today in lane `today`, after
   today's own set, with the note; its link ends in yesterday's date.
10. The same set with a result that was not interrupted: not carried. With
    only an interrupted result: carried.
11. Three unsolved earlier sets: the oldest in `today`, the two others in
    `later`, oldest first; the next study day and any ahead day hold none.
12. A set 15 days old: not sent. A hidden one: not sent.
13. The day's amount: with a carried set the top-up shrinks by its minutes;
    the cards before the top-up are the same as without it.
14. No earlier unsolved set: the result equals the result without this
    amendment.
15. `loadInputs`: the query starts `CARRY_BACK_DAYS` before today.

## Not in this amendment

No change to the database, the plan page, the trainer or the schedule. No
limit on how often a set is carried other than the 14 days.
