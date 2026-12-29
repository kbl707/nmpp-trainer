# EDUKA-3-told-in-the-mail — the daily mail says what Eduka holds: graded and not opened, new marks, not started

Repo: the sibling repo (`school-sync`), one branch
(`eduka-3-told-in-the-mail`), one PR. Found 2026-12-29 on the operator's
question: H's Eduka holds many graded tasks and many not started, and
nothing told him.

## What is wrong

Seen 2026-12-29 in the database (H, newest Eduka read, 44 tasks): 13 tasks
are `įvertinta` with no mark stored, 7 are `nepradėta`, and the day's mail
says nothing about either.

1. **A mark is read only after the child has opened the graded task.**
   Eduka's own list (`recipient-assignment-meta-data/...`) gives a task's
   points only once the child has opened the teacher's evaluation: its
   status is then `ACKNOWLEDGED` (our `peržiūrėta`). For a task that is
   graded and not opened (`EVALUATED`, our `įvertinta`) the list's three
   point fields are empty, and the reader found no mark for them on the
   graded page either. Both children, all time: 0 of 13 `įvertinta` rows
   have a mark, 58 of 59 `peržiūrėta` exercise rows have one.
2. **Per-task results follow the mark.** `sync/eduka.mjs` line 398 opens a
   task's page only when its mark is known and below 100 %. No mark, no
   page, no row in `school_item_results`.
3. **The mail has no line for it.** `sync/lib/digest-render.mjs` names
   Eduka only when a read failed or when a ticked step is not yet seen
   by Eduka. Tasks not started sit in the plan page's waiting list; a
   graded task waiting to be opened is shown nowhere; `weak_topics` of
   `school_focus` needs a mark, so it is empty (0 for both children in the
   last three weeks).

NOTE 2026-12-29: brief `FIX-eduka-graded-page` has the reader open a graded
task's own page and store its mark. With it live, a graded task without a
mark is the rare case of a page that could not be read; the first heading
line below then reads „Įvertinta, pažymio dar nėra: N.“ with no second
sentence. Build this brief after that one.

This brief is the thinnest end-to-end path: the parents are told every
day. Once the child opens a graded task, the reader as it is today stores
the mark and the per-task points on the next run, and the mail of the next
day shows them. The reader itself is not changed here.

## What to build

### 1. A pure builder: `sync/lib/eduka-mail.mjs`

`buildEdukaLines({ topics, itemResults, prevMailAt })` → `{ unopened,
marks, open }`. Rows in, lines out; no database, no clock.

- `topics`: one learner's `school_topics` rows. Use only the rows of the
  newest Eduka read (`newestEdukaRead` of `sync/lib/eduka-rows.mjs`),
  source `eduka`, kind not `material`.
- `unopened`: status `įvertinta`. Each `{ title, subject, since }`, `since`
  the date of `changed_at`; oldest first.
- `marks`: status `įvertinta` or `peržiūrėta`, `score_pct` not null, and
  `changed_at` later than `prevMailAt` (the same "since the previous day's
  mail" the Classroom part uses; with no previous mail, none). Each
  `{ title, subject, score_pct, score_points, score_max, wrong }`, `wrong`
  the `task_no` list of that topic's `itemResults` rows with `points` below
  `max_points`, ascending; lowest mark first.
- `open`: status `nepradėta` or `pradėta`. Each `{ title, subject, since,
  due_on }`, `since` = `first_seen`, `due_on` the Vilnius date of `due_at`
  or null; oldest `since` first.

### 2. The mail: a block „Eduka“ per child

In `sectionHtml`, after „Laukia jūsų“ and before „Nauja iš mokyklos“, one
block with the label „Eduka“. Lines, in this order, each only when it has
rows:

- `Įvertinta, bet dar neatidaryta: N. Pažymį matysime, kai vaikas atidarys
  įvertinimą „Eduka“.` then one line per task: `„title“, subject — nuo
  MM-DD`.
- `Nauji pažymiai:` then one line per task: `„title“, subject — 70 % (7 iš
  10)`; with `wrong` not empty add `; klaidos: 2, 5 užd.`; with no points
  stored show the per cent alone.
- `Nepradėta: N.` then one line per task: `„title“, subject — nuo MM-DD`,
  and ` — iki MM-DD` when it has a due date.

At most five task lines under each heading line; when there are more, a
last line `ir dar K — sistemoje` linking to the plan page as „Senesni
darbai“ does (`planLink`). Subject names through the file's own `subj()`,
dates through `ltDate`, every text through `esc`.

An Eduka task with no due date is never called late (the operator's rule,
2026-12-29): the „Nepradėta“ lines say since when, and a due date only when
Eduka gives one.

When this run's Eduka read of the child failed, the block is left out: the
failure line at the end already says so.

### 3. Loading the rows: `sync/digest.mjs`

Per learner, load the `school_topics` rows (source `eduka`) and the
`school_item_results` rows of the topics that go into `marks`, and put the
result on the section as `section.edukaLines`. The key that decides a
second mail on the same day (`keyOf`) is not changed.

## Not in this brief

- The reader opening a graded task by itself. Opening it would show the
  teacher that the child has looked at the evaluation when the child has
  not. The operator decides that separately.
- A step on the plan page for the child („Atidaryk įvertinimą“). A second
  brief, after this one is live.
- How the next sets use the marks: the advisor's set writing, no code.
- One task found on the way, to be looked at separately: an Eduka task a
  lesson card names gets no card of its own (`plan-build.mjs`, the loop
  „Eduka tasks no lesson card names“); when that lesson's step was
  approved by a parent before `EDUKA-1` went live, the task stays not
  started in Eduka and is shown nowhere on the plan (H, one maths task,
  not started since 2026-12-14). The mail block of this brief lists it.

## Proof for the PR

- `npm test`: all tests pass (403 of 403 on master today, plus the new
  ones); paste the totals.
- New tests by name, at least: a graded row with no mark is in `unopened`
  and not in `marks`; a row whose mark arrived after `prevMailAt` is in
  `marks` with its wrong task numbers; a mark older than `prevMailAt` is
  not; a `material` row and a row of an older read are in none; six rows
  under one heading give five lines and `ir dar 1`; a failed Eduka run
  leaves the block out; a child with nothing gets no block.
- The block's HTML for one made-up child with all three kinds of line,
  pasted into the PR text.

## Rules

Children are H and L only; no names of people, schools, teachers or places
in code, tests, commit or PR text; the tests use made-up titles as the
files already do. Do not run `scripts/run-local.sh` or `sync/run.mjs`, do
not read or write the database, do not read the Keychain, do not open
Eduka, do not touch anything under the Mac's application-support or
scheduled-task folders. No attribution lines in commits or in the PR. Stop
at PR-open. Stop and report if the repo contradicts this brief.
