# ORDER-3-day-by-timetable — the day follows the school timetable

Brief date: 2026-12-15 · decision #14 (in-order rule of `ORDER-1-builder`),
decision #16 · Repo: **school-sync** (private), branch
`order-3-day-by-timetable`, cut from master · Executor: Opus · Size: M ·
Stop at PR-open.

This brief lives in the nmpp-trainer repo
(`docs/briefs/ORDER-3-day-by-timetable.md` on `origin/master`); the work is in
school-sync. Start by reading this file and
`docs/briefs/ORDER-1-builder.md`; then in school-sync `SPEC.md` §3.3,
`sync/lib/plan-build.mjs` (the header's ORDER-1 note, `subjectSlots`,
`placeWeek`, `lessonNumber`, the lesson cards loop with `queues`, holders and
candidates, the block "ORDER-1: today's stop of each in-order subject", the
order on a day), `sync/plan.mjs` (`loadConfig`, `inOrderLine`,
`inOrderDetail`, `describePlan`), `config/plan.json`,
`config/timetable.json`, `test/order-1.test.mjs` and its fixture. This file
is the whole task. If the repo contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
The plan is built from the teachers' Classroom posts. A week's posts are put
on the subject's timetable slots of that week; a lesson not done by the end of
its day becomes old work (lane `later`). Only maths is "in order"
(`in_order` in `config/plan.json`): on a day with a maths slot the lowest
unfinished maths lesson is today's stop.

Since decision #16 the page puts no old work on the day's path. On
2026-12-15 this showed its weak side: the timetable of L's day has two
Lithuanian lessons, maths, nature, PE and music; the teacher had not posted
the new week yet; five unfinished Lithuanian lessons and one nature lesson of
last week sat in `later`; the path showed one maths lesson and the trainer
set.

The operator's word (2026-12-15): the day follows the school timetable. For
each subject on that weekday the child sees the next open lesson of that
subject, oldest first, as maths already works.

## What to change

### 1. One stop per timetable slot, not one per subject
Today an in-order subject has one stop on a day that has a slot of it. New
rule, for every in-order subject, on today only (days after today are built
as before):

- `n` = the number of the subject's timetable slots on today's weekday.
- The stops are, in lesson order (`ord`, as now): every holder (as now: a
  card the plan holds on today in lane `today` with a step begun or
  finished), then the lowest unfinished candidates, added one at a time while
  the lessons counted so far are fewer than `n`.
- A card counts as many lessons as its post covers (`lessonNumber(title)
  .count`; a card with no number counts 1). So a "34–35" post fills two
  slots, and on a one-slot day it is still that day's stop when it is the
  lowest.
- `n` = 0: no stop of that subject unless a holder exists (as now).
- Every other candidate waits in `later` on today, lower numbers first (as
  now).

What must stay true (it is true today for maths; keep it and test it):
- A stop finished during the day is a holder at the next rebuild and keeps
  its place; finishing a lesson never pulls another lesson onto the same day.
- A stop the child has not touched is picked again at the next rebuild (same
  input, same plan).
- Yesterday's unfinished stop is today the lowest candidate again.
- `hide`, tests matched to a Classroom assignment, Eduka claiming, links,
  minutes, `returned`, the closed-card rules: untouched.

### 2. Which subjects are in order
`config/plan.json` `in_order` becomes every subject code that has a timetable
slot for either child: `matematika`, `lietuviu`, `anglu`, `gamta`,
`visuomeninis`, `daile`, `muzika`, `technologijos`, `fizinis`, `dorinis`.
The list stays one list for both learners; the unknown-code warning stays.
(This is the advisor's proposal; the operator confirms the list before the
merge. Keep it a pure config value so that it can be shortened without a code
change.)

### 3. The report
`inOrderReport` keeps its shape for its readers (`inOrderLine`,
`inOrderDetail`, `sync_runs.detail.in_order`): `today` stays the first
stop's lesson number (or `''` / `null` as now). Add `todayNo`: the lesson
numbers of all of today's stops in order (`today_no` in the detail), and let
the dry run's line print all of them. Lesson numbers only, never titles, as
now.

### 4. Words
Update the header note of `sync/lib/plan-build.mjs` and `SPEC.md` §3.3 (and
any other place that says an in-order subject has one stop a day).

## What must not change
- No database change, no page change, no change to what the readers store.
- A subject not in `in_order` is built exactly as today.
- With `in_order: ["matematika"]` and a timetable with at most one maths slot
  a day, the plan is byte-for-byte what it is today. Where a day has two
  maths slots the plan now has up to two maths stops: say in the PR which
  weekdays of which learner this changes.
- Pure builder: no database, no clock, no model call in
  `sync/lib/plan-build.mjs`.

## Tests
New `test/order-3.test.mjs` (keep `test/order-1.test.mjs` green; change one of
its expectations only where the two-slot rule changes it, and say which):
- two slots, three unfinished lessons: the two lowest are today's stops, the
  third waits in `later`;
- a post covering two lessons on a two-slot day is the only stop; on a
  one-slot day it is still the stop;
- one holder finished plus one untouched candidate on a two-slot day: both
  are stops, no third is pulled;
- two holders finished on a two-slot day: no third;
- no slot today: no stop, everything waits; a holder keeps its place;
- lessons with no number (weekly posts) go in the order of their week and
  slot, after the numbered ones;
- this week's lesson whose own day is today waits when older lessons fill
  the slots;
- a subject outside `in_order` is unchanged;
- the report's `today` and `todayNo`.
`npm test` before and after, with the counts in the PR. Six tests of the
daily mail and of focus fail on master for a reason outside this brief
(date-dependent): do not touch them; say that the same six fail after.

## Acceptance (in the PR text)
- The test counts.
- For a made-up fixture of one learner's week: the stops of each weekday
  before and after, lesson numbers only.
- "To say": catching up now happens on the path again, at the school's own
  pace of one lesson per slot; a child far behind in a subject sees old
  lessons first and this week's later; on a day whose teacher has not posted
  yet the path is filled from the lessons that wait.
- Do NOT run the builder against the real database, a sync or the installed
  copy. The advisor does the dry run on real data after the PR is open.

## Rules
- The repo is private, but the brief and the PR text follow the public
  rules: the children are "H" and "L"; no names of people, schools or
  teachers; no real lesson titles in tests or PR text (made-up ones only);
  no email addresses, places or time zones.
- Never print or read secrets; do not touch the Keychain; do not open the
  readers' mask file.
- One branch, one PR, stop at PR-open. Commit messages and PR text are plain
  sentences with no attribution lines.
