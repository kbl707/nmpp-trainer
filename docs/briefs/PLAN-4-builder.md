# PLAN-4-builder — the plan builder for the redesigned page

Brief date: 2026-12-04 · decision #14 (third amendment of 2026-12-04) ·
Repo: **school-sync** (private), branch `plan-4-builder` · Executor: Opus,
effort high · Size: M · Stop at PR-open.

Start by reading, in `nmpp-trainer`: `docs/BRIEF.md`, decision #14 with all its
amendments in `docs/decisions.md`, `docs/briefs/PLAN-3-page.md` (the section
"The contract with the builder" binds you; the rest is another session's
task), `supabase/migrations/2026-12-04-plan.sql` (`plan_put_day`). In
`school-sync`: `README.md`, `SPEC.md` §3.3, `sync/plan.mjs`,
`sync/lib/plan-build.mjs`, `config/plan.json`, `config/timetable.json`,
`test/plan.test.mjs`. Then this file. This file is the whole task. If a repo
contradicts it, stop and report.

## Why
The operator looked at the first real days. One child had 13 cards on a
Friday: one lesson of that day, three Lithuanian leftovers, eight uploads and
the trainer, in an order that was not the day's timetable. One step read
„Puslapiai: 10 p., 11 puslapio, 11 p., 10 - 11“. An assignment from September
that can never be handed in sat on top. The page is being rebuilt
(`PLAN-3-page`) to show the day's own work first and the postponed work after
it; this brief makes the builder say which is which.

## Rules that do not bend
- The plan tables are read by a public page: learners are `h` and `l`; never
  write a person's or a school's name into a plan row. Texts come only from
  rows the readers already cleaned.
- Write the plan only through `plan_put_day`. Never touch a `plan_*` table
  directly. Never write a code, a hash or a device row.
- Plain code: same input rows → same plan. No model call.
- Do not change the readers, `classroom/`, the SQL files, the scheduled task,
  the mail, the launchd files or `install-local.sh`. Do not install anything on
  the Mac. Do not merge.
- Live writes during development: none. Use `--dry-run-plan` and tests with a
  fake client; `plan_put_day` may be called live only inside a rolled-back
  transaction through the SQL tool.
- **No step that exists today may get a second copy.** A step's key is made
  from its kind and label, so a reworded label must keep its old key. Ticks
  and approvals already in the plan must survive this change.

## What changes
`today` below is the Mac's date at the start of the run, as now.

**1. Lanes.** Every card gets `lane`:
| Card | Lane and day |
|---|---|
| lesson whose timetable day is today or later | `today`, on that day (as now) |
| lesson of an earlier day that is not finished (the cases the catch-up takes now) | `later`, on today |
| assignment, open, due more than 30 days ago | `parent`, on today |
| assignment, open, due before today | `later`, on today |
| assignment, open, due today or later | `today`, on its **do day**: the last day before the due date on which its subject has a timetable slot, not earlier than today; if there is no such day from today on, today |
| assignment, open, whose do day is beyond the days being built | `parent`, on today, until its do day is built |
| assignment, open, no due date | `later`, on today |
| Eduka task with a due date and no lesson card: overdue | `later`, on today |
| Eduka task with a due date and no lesson card: due today or later | `today`, on its due day |
| trainer set | `today`, on its day |
Finished cards stay where the plan has them, as now. The catch-up caps and the
spreading of the backlog over the coming days go away, with
`catch_up_per_day` in `config/plan.json`, `DEFAULT_CATCH_UP` and
`CATCH_UP_DAYS`. Every open assignment must be on today or on a later built
day: the page builds the parents' upload list from those cards.

**2. Order** (the `sort` number, one sequence per day):
- `today` cards first, by the place of their subject's first slot in that
  day's timetable; inside a subject: lesson cards by lesson number, then
  assignments by due date, then Eduka tasks. Cards of one subject are always
  next to each other. Subjects with no slot that day follow, by code. Trainer
  cards last, maths first.
- then `later` cards: overdue assignments, the oldest due date first; then
  lesson cards, started ones first, then the oldest timetable day first; then
  overdue Eduka tasks; then assignments with no due date, the oldest posting
  first.
- then `parent` cards, by due date.

**3. Minutes.** Each card gets `minutes`, the sum over its steps: textbook 10,
workbook 10, notebook 10, Eduka 10, read 5, video 5, other 10; a hand-in step
30 on a `test` card and 20 on a `homework` card; a trainer step the number in
a „(N min)“ of the set's title, else 15 for the weekly test, 40 for the long
session, else 10. The numbers live in `config/plan.json` (`minutes`).

**4. Step texts.**
- The step „Puslapiai: …“ (pages with no book named) is no longer made.
- A card with no step gets „Peržiūrėk pamokos medžiagą ir atlik užduotis“.
- The hand-in step reads „Atlik ir įkelk į Classroom“.
- A step label is at most 70 characters, cut at a word with „…“.
All four under the rule about keys above.

**5. Hide list and old work.** `config/plan.json` gets
`"hide": {"h": ["assign:c38d1c360"], "l": []}` and `"old_after_days": 30`. A
card whose `ext_key` is on its learner's hide list is not made. A hide entry
that matches no input row is a warning in the run's output.

**6. Links.** Read the posts with every column. When a post row has a `links`
array (`[{"url", "label", "kind"}]`; the column arrives with `PLAN-5-links`
and may not exist yet), the lesson card carries those links in that order,
https only, at most 12. A row without the column or with an empty array gives
no links, as now. Test both.

**7. The dry run** prints, per learner and day: the `today` cards in order with
lane, minutes and step counts, then the `later` and the `parent` cards.

SPEC §3.3 and README follow the code.

## Tracer bullet first
`h`, today, from real rows: the dry run's day in the new shape, then that day's
`plan_put_day` inside a rolled-back transaction (the live function ignores the
keys it does not know yet; show that it accepts the input). Then widen.

## Acceptance (paste in the PR)
1. `node --test` output. This Mac's clock makes four older tests in
   `test/classroom.test.mjs` fail; run with `TZ=Europe/Vilnius` and say so. The
   two red tests that predate this work (`focus.run` and the digest dry run
   with October fixtures) may stay red; touch nothing in them. New tests cover
   every row of the lane table, the do day (a slot day before the due date, no
   slot day left, due today, beyond the built days), the three order blocks,
   minutes, each step-text change with its key, the hide list and its warning,
   links with and without the column.
2. `--dry-run-plan` for both learners, as it is on the day you finish.
3. Against the live plan, read-only, per learner: the cards of today by lane
   before and after; every step that would be added or removed, with the
   reason. Expected: no step with a mark on it is removed, none is doubled, and
   the only steps that go are open „Puslapiai: …“ ones.
4. The tracer transaction output.
5. Every text field the builder copies into a plan row, and from which column.

## Not in this brief
The page, the SQL of the plan tables, reading links from Classroom, Tamo,
results, payouts, the email, anything on the Mac. Do not start them.
