# EDUKA-4-one-a-day — one Eduka task with no due date is on each working day's plan, oldest first

Repo: the sibling repo (`school-sync`), one branch (`eduka-4-one-a-day`),
one PR, from master at 6ac95b0 or later. Builds decision #27 (2026-12-29):
the children's calendar is the day plan page; an Eduka task with no due date
is never late, but it is to do; one such task per child per working day,
oldest first, on the next working day again when it was not done.

AMENDED 2026-12-30 on the operator's word („when there is work not done, we
do it on Saturdays too; Sundays are off“): a Saturday is a working day for
this rule. Below, a **working day** is a day whose `dayKind` is `study` or
`saturday`; a Sunday and a free day are not.

Line numbers below are of `sync/lib/plan-build.mjs` (PB) at 6ac95b0, from a
read of the code on 2026-12-30.

## How it is today

- The Eduka loop (PB:868-901) gives every Eduka task that is not finished and
  that no lesson card names a card of its own, `ext_key`
  `eduka:<external_id>`, one step `eduka` with confirm `auto`.
- A task with no due date always goes to lane `later` on today (PB:887, group
  `eduka-nodue`, ordered by `first_seen`, then `ext_key`). The children see
  it only behind the small link of older work, and it grows: H has seven.
- A card is stored once per learner and `ext_key`, so a task is on one day
  only; sending it for another day moves it. Step states survive a rebuild.
- One build writes today and the next study day. `dayKind` (PB:454) says
  what a day is: `study` (Monday to Friday, not a free day), `saturday`,
  `rest`.
- The closest existing rule is the carried trainer set (PB:938-963): one a
  day, and the one solved today keeps the day's place.

## What to build

**The day's Eduka stop.** Per learner, a working day (kind `study` or
`saturday`) holds at most one card of an Eduka task with no due date in lane `today`. Every other such
card stays in lane `later` on today, as now.

1. **Who can be the stop.** A row of the newest Eduka read with no due date,
   kind not `material`, status `nepradėta` or `pradėta`, not hidden, not
   named by a lesson card (the existing skip, PB:870, unchanged), and whose
   stored step is `open` or not stored yet. A task whose step is ticked but
   that Eduka does not see as done, or whose step is already `auto_done` or
   `approved`, is not chosen: it stays in `later` and does not hold up the
   queue.
2. **Today, a working day.**
   - If a card of an undated Eduka task is already stored on today in lane
     `today`, it keeps the place for the whole day, also once it is ticked or
     finished in Eduka. A finished one stays in lane `today` on today (a stop
     done), not in `later`. So a rebuild in the afternoon neither drops a
     done stop nor puts a new open one on the day.
   - Otherwise the oldest task of rule 1 (`first_seen`, then `ext_key`) goes
     to lane `today` on today. A task that was yesterday's stop and is still
     not done is the oldest again, so it moves on by itself.
3. **The next day the build writes, when it is a working day.** Only when
   today has no open stop of this rule (today's stop is ticked or finished,
   or today is not a working day, or there was none): the oldest task of rule
   1 that is not today's stop goes to lane `today` on that day. When today's
   stop is still open, that day gets none yet; the first build of that day
   moves the open one there by rule 2.
4. **Sunday, a free day:** no stop; all undated tasks stay in `later`. A
   Saturday gets its stop like a study day; when the build on Friday does
   not write Saturday, the first build of Saturday places it by rule 2.
5. **Minutes.** The stop is on top of the day, like the carried trainer set:
   its 10 minutes must not count when lessons are picked (PB:1015 `base`,
   step 7 at PB:1061), so it never pushes a lesson out, also on a light day.
6. **Order on the day:** where an Eduka card sorts today, last inside its
   subject (PB:1093-1105). No change.
7. **Never late.** No label, text or mark says late for a task with no due
   date.
8. Tasks with a due date, tasks named by a lesson card, materials and the
   card itself (title, step, points) are not changed.

Nothing changes in the mail's code. By itself the day's stops grow by one
(„Liko šiandien“, the subject line), „Senesni darbai“ shrinks by one, and the
mail's Eduka part still lists the task under „Nepradėta“: accepted.

## Stop and report if

- the stored card's day and lane are not available to the builder where the
  Eduka loop runs (plan.mjs:178-184 loads `existing`);
- putting the card in lane `today` cannot be kept out of the lesson minutes
  without touching how lessons are picked;
- anything else in the repo contradicts the above.

## Not in this brief

- **A task shown on no card.** A task that a lesson card names is skipped
  (PB:761, 870) also when that lesson is finished on a past day or hidden, so
  a task still open in Eduka can be on no card at all (H, one maths task). Its
  own FIX brief; this rule does not bring it back.
- Google Calendar events (decision #27, still open with the operator).
- The plan page and its database functions in `nmpp-trainer`. Known effects
  there, accepted: the stop's open step counts for the day's stars like any
  other stop of the day, and „Ne šiandien“ is refused for maths, Lithuanian
  and English.
- The mail, the Eduka reader, `calendar-eduka-done`.

## Proof for the PR

- `npm test`: all tests pass (434 of 434 on master today, plus the new
  ones); paste the totals. Tests known to change: test/plan-8.test.mjs („Eduka
  with no date…“, the `later` list), and re-check test/plan.test.mjs:427 and
  test/fix-rest-day-sets.test.mjs.
- New tests by name, at least: on a study day the oldest undated task is in
  lane `today` and the others in `later`; a Saturday gets its stop the same
  way; a rebuild the same day keeps the
  same stop; a stop finished in Eduka stays a done stop of today and no
  second one is put on today; with today's stop done the next oldest is on
  the next working day the build writes; with today's stop open that day has none,
  and the first build of that day moves it there; a ticked task Eduka does
  not see as done is not chosen and the next one is; a hidden task and a
  `material` row are never the stop; a Sunday and a free day get
  none; the stop does not change which lessons are picked, on a light day
  too; a task with a due date is placed as before; two children each get
  their own.
- From a test with made-up rows: the lanes of three builds in a row (a day's
  morning, the same day's evening with the stop done, the next working day's
  morning) for a child with three undated tasks.
- SPEC.md (the lines on Eduka cards with no date, 292-305) and the README
  line on which days are written say what the code does.
