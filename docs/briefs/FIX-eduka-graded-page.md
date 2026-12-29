# FIX-eduka-graded-page — the reader opens a graded Eduka task's own page and stores its mark and per-task points

Repo: the sibling repo (`school-sync`), one branch
(`fix-eduka-graded-page`), one PR. Found 2026-12-29 on the operator's
question about H's Eduka; he pointed at a graded task's own page, where the
points of every task are shown.

## What is wrong

Seen 2026-12-29 in the database: H has 13 Eduka tasks with status
`įvertinta`, no mark and no per-task result.

- The reader takes a task's mark from Eduka's list
  (`recipient-assignment-meta-data/...`, fields `assignmentPoints`,
  `assignmentTotalPoints`, `assignmentPointsPercentage`) or from a row of
  the graded page. For a graded task the child has not opened yet
  (`EVALUATED`) the list's fields are empty and no mark is found. Both
  children, all time: 0 of 13 `įvertinta` rows have a mark, 58 of 59
  `peržiūrėta` exercise rows have one.
- The task's own page (`/fe/student/recipient-assignment/uuid/<uuid>`)
  shows the points of every task. The reader opens that page only for a
  task whose mark is already known and below 100 % (`sync/eduka.mjs`, the
  `todo` filter, line 398). So for these 13 it never opens the one page
  that holds the answer.

## What to build

### 1. Which pages are opened (`sync/eduka.mjs`)

A task goes into `todo` when it is kind `exercise` or `test`, has an `href`
with a uuid, its status is `įvertinta` or `peržiūrėta`, and either

- it has no mark (`score_pct` null or undefined) — new; or
- its mark is below 100 and it has no per-task rows yet — as today.

Tasks with no mark come first, the earliest `first_seen` first. The cap
`MAX_DETAIL_PAGES` stays; what is left waits for the next run, as today.

A task with no mark whose page gave nothing is tried again on a later run,
at most once a day: skip it when a run of the same day (the read's own
date, as `last_seen` is stamped) already tried it. Keep that in memory of
the run only if nothing simpler fits; do not add a table or a column.

### 2. What is read from the page

- Per-task points as today: `questionBlocks(page)`, then the plain-text
  fallback `parseDetail`, then `attachLabels` with the `view` answer.
- The total, by a new pure function in `sync/lib/eduka-parse.mjs`,
  `scoreFromPage(viewJson, items)`:
  1. from the `view` answer the page itself loads
     (`recipientAssignmentProgress.assignmentPoints`,
     `.assignmentTotalPoints`, `.assignmentPointsPercentage`), when points
     and total are numbers and the total is above 0;
  2. else the sum of the per-task points, when there is at least one block
     and every block has both numbers;
  3. else nothing.
  Returns `{ score_pct, score_points, score_max }` (rounded as
  `parseMetaList` rounds) or null.
- The page is only opened and read, exactly as today. Nothing is clicked,
  nothing is typed, no request is made that the page does not make itself.

### 3. What is stored

- A task whose total was found: its `school_topics` row gets the three
  score fields through `upsertTopics` (one more call after the pages, with
  only those tasks). Its status stays what the list gave.
- Per-task rows through `upsertItemResults` as today, when the total is
  below 100 %.
- A page with no total and no blocks stores nothing and stops nothing.
- The run's log line and the `detail` of `sync_runs` say how it went:
  `detailPages` as today, plus `marksFound` and `marksMissing`.

## Known effect (the operator's call, see the open item)

Opening a graded task's page may turn its state in Eduka from graded to
seen by the child (`peržiūrėta`), as if the child had opened it. The next
list then carries the mark too.

## Not in this brief

- The mail's Eduka block (`EDUKA-3-told-in-the-mail`).
- How the sets use the marks: the advisor's set writing, no code.
- The plan page (decision #27).

## Proof for the PR

- `npm test`: all tests pass (403 of 403 on master today, plus the new
  ones); paste the totals.
- New tests by name, at least, in `test/eduka-flow.test.mjs` with the fake
  site and in `test/eduka-parse.test.mjs`: a graded task with no points in
  the list is opened, and its mark and per-task rows are stored; the total
  comes from the `view` answer when it has one, else from the sum of the
  blocks; a page with neither stores nothing and the run still ends well; a
  task at 100 % with a mark is not opened; tasks with no mark go before the
  others and the cap holds; `marksFound` and `marksMissing` are in the
  run's detail.

## Rules

Children are H and L only; no names of people, schools, teachers or places
in code, tests, commit or PR text; the tests use made-up titles as the
files already do. Do not run `scripts/run-local.sh` or `sync/run.mjs`, do
not read or write the database, do not read the Keychain, do not open
Eduka, do not touch anything under the Mac's application-support or
scheduled-task folders. No attribution lines in commits or in the PR. Stop
at PR-open. Stop and report if the repo contradicts this brief.
