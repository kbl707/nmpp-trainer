# DAY-1-fixed-day — the day holds a fixed amount of study

Brief date: 2026-12-16 · decision #17 · Repo: **school-sync** (private),
branch `day-1-fixed-day` · Executor: Opus · Size: L · Stop at PR-open.

Read first, in nmpp-trainer: `docs/BRIEF.md`, decisions #14, #16, #17, #8. In
school-sync: `SPEC.md` §3.3 and the schedule part, `sync/lib/plan-build.mjs`,
`sync/plan.mjs`, `sync/run.mjs`, `sync/lib/day-state.mjs`,
`scripts/run-local.sh`, `scripts/install-local.sh`, `config/plan.json`,
`test/order-3.test.mjs`. This file is the whole task. If the repo contradicts
it, stop and report. Work in a git worktree of your own.

## Why
Today's stops follow the timetable's slots and what teachers posted, so a day
is anything from 35 to 130 minutes. Lessons older than last week vanish
unfinished. A lesson the child has finished but a parent has not approved takes
the next day's place. On 2026-12-16 the 07:00 run had no internet, nothing
retried until 12:00, and both children worked from an incomplete day.

## 1. The pool
- `loadInputs` reads every `medziaga` post whose **effective week** is
  `day.pool_from` or later. Effective week = the later of `week_start` and the
  Monday of `posted_on` (an English teacher posted November's lessons on
  12-08; today they never show). The builder uses the same rule instead of
  last / this / next week.
- A lesson stays a candidate until no step of it is `open`. A lesson whose
  steps are all `ticked`, `approved` or `auto_done` is **finished by the
  child**: it takes no place on any day. Those with a `ticked` step still go to
  `later` on today, as now, so the parents' list keeps showing them.
- A step given back by a parent is open again, so the lesson is a candidate
  again.
- Order inside a subject as now (`ord`): lesson number, then timetable place. A
  post for a future week is a candidate only when the subject has nothing
  older.

## 2. The day
New key `day` in `config/plan.json` (checked on load like the others):

```json
"day": {
  "pool_from": "2026-11-30",
  "minutes": { "h": 90, "l": 60 },
  "over": 20,
  "always": ["matematika", "lietuviu"],
  "third": ["anglu", "visuomeninis", "anglu", "gamta", "anglu"],
  "small": ["muzika", "fizinis", "daile", "technologijos", "dorinis"],
  "free_days": ["2026-12-24", "2026-12-25", "2026-12-26", "2027-01-01"]
}
```

For a study day (Monday to Friday, not in `free_days`) stops are chosen so:
1. holders: cards on today, lane `today`, with a step begun or finished;
2. hand-ins with a deadline whose do-day is this day (as `doDay` gives it now);
3. one lesson of each `always` subject;
4. the trainer sets dated this day;
5. one lesson of the `third` subject of the weekday; when it has none, the
   next subject in the order English, social studies, nature science;
6. one lesson of a `small` subject, only if the sum stays at or under
   `minutes`+10: first a lesson with a recording not yet heard (`plan_media`,
   on, not expired, `heard_at` null), else the small subject not done for the
   longest time;
7. while the sum is under `minutes`−10: one more lesson, going round
   Lithuanian, maths, English, social studies, nature science, and only if the
   sum stays at or under `minutes`+`over`.

1 to 5 always go in, whatever the sum. A subject already held by 1 counts for
its own step 3, 5 or 6. A hand-in counts its minutes but does not replace a
subject. `minutes` is the cards' own minutes, done ones included.
Saturday: only holders, dated hand-ins and the trainer. Sunday and free days:
holders and the trainer only.
Stops are shown in this order: holders keep their place, then maths,
Lithuanian, the third subject, others, trainer, small subject.

## 3. Tomorrow is stored too
After today, build the **next study day** by the same rules, as if today's
stops were finished, and store those cards on that day in lane `today`.
Everything else waits in `later` on today, maths last. Compute, without
storing, the same for the following study days up to ten in all: this is the
outlook. The dry run prints it (day, minutes, per stop subject, number,
minutes), and `sync_runs.detail` gets per day the minutes and the minutes
missing to the amount (numbers only).
A card moved from tomorrow back to today, or the other way, must keep its ticks
and points (`plan_put_day` does this for cards on other days; prove it with
the fake database, and say in the PR if it does not).

## 4. Own sets of more subjects
`task_sets.subject` will also allow `anglu`, `visuomene` and `gamta` (brief
TRAIN-1 changes the database). The trainer card takes the matching plan
subject. A set of such a subject dated that day fills that subject's place in
step 5.

## 5. A failed morning is tried again
- A scheduled run that finds no internet waits for it, asking every 30
  seconds for up to 10 minutes, then goes on as now.
- The day state remembers per learner whether today's plan was written. A day
  is done only when it was.
- The job that runs at :50 every hour also starts the scheduled sync when it is
  07:00 or later, before 21:00, Monday to Saturday, and today is not done. It
  must not repeat a login that failed for good today, must not run at the same
  time as another run (reuse or add one lock), and must not send anything
  before the mail's hour. Between 17:30 and 19:30 the evening check has the
  browser; the sync uses its own, so this is no obstacle.
- A run that could not reach the database writes one clear line to the log.

## Unchanged
The hide list, returned work, closed work, Eduka rules (EDUKA-1, FIX-EDUKA-2),
lanes, points, `in_order` (it may stay in the config, unread, with one
warning), the mail's wording. Where the mail counts today's stops it follows
the new plan by itself; its tests must stay green.

## Tests and acceptance (output in the PR)
- Tests with made-up titles for each rule above, among them: ticked but not
  approved takes no place; a post from a past week posted later is a
  candidate; third subject empty; nothing from the school at all; a holder
  above the amount; a free day; tomorrow whole while today's run fails; the
  hourly retry's every "do nothing" case.
- Old tests that state the old rule are changed, each named in the PR with the
  reason. The date-dependent failures on master stay as they are or are fixed
  by giving them a fixed clock; say which.
- A write-nothing dry run on this Mac against the real rows
  (`scripts/run-local.sh --dry-run-plan` from the worktree, with
  `SCHOOL_SYNC_LOG_DIR` in a temp directory). In the PR put only subjects,
  lesson numbers and minutes for the ten days of each child: no titles, notes,
  hidden keys or names.
- Never run the sync itself, send mail, write to the database, install, or read
  the Keychain yourself.

## Corrections after the first review (2026-12-16)
The ten-day table showed a 115-minute day for L and a pool full of autumn
lessons. These replace the wording above:
1. Step 5 is not unconditional: the third subject goes in when the sum with it
   stays at or under `minutes`+`over`, or the sum before it is under
   `minutes`−10.
2. A dated test in maths or Lithuanian fills that subject's place in step 3.
3. The pool takes a post by its own week. The "posted later" rule holds only
   for subjects named in `day.late_posted` (H: English), because one teacher
   posted a whole autumn of already learned lessons on one day.
4. The hourly catch-up logs in to the school sites at most 4 times a day.
