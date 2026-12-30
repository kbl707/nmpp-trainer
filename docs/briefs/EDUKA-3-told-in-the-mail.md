# EDUKA-3-told-in-the-mail — the daily mail says what Eduka holds: new marks, graded with no mark yet, not started

Repo: the sibling repo (`school-sync`), one branch
(`eduka-3-told-in-the-mail`), one PR, from master at 96a8f3e or later.
Found 2026-12-29 on the operator's question: H's Eduka held many graded
tasks and many not started, and nothing told him. Rewritten 2026-12-30,
after `FIX-eduka-graded-page` went live (the reader now opens a graded
task's own page and stores its mark and per-task points).

## What is wrong

**The mail has no line for Eduka's state.** `sync/lib/digest-render.mjs`
names Eduka only when a read failed or when a ticked step is not yet seen
by Eduka. A new mark, a graded task whose mark could not be read, and a
task not started are told to nobody. Seen 2026-12-29 (H, newest Eduka read,
44 tasks): 13 graded, 7 not started, none of it in the mail.

## What to build

### 1. A pure builder: `sync/lib/eduka-mail.mjs`

`buildEdukaLines({ topics, itemResults, since, told })` →
`{ marks, recent, noMark, open }`. Rows in, lines out; no database, no
clock.

- `topics`: one learner's `school_topics` rows. Use only the rows of the
  newest Eduka read (`newestEdukaRead` of `sync/lib/eduka-rows.mjs`),
  source `eduka`, kind not `material`.
- `recent`: the tokens `"<topic id>:<score_pct>"` of every row with status
  `įvertinta` or `peržiūrėta`, `score_pct` not null and `changed_at` later
  than `since` (an instant; `sync/digest.mjs` passes seven days before the
  mail's `now`).
- `marks` (new marks): the `recent` rows whose token is not in `told`. Each
  `{ topic_id, title, subject, score_pct, score_points, score_max, wrong }`,
  `wrong` the `task_no` list of that topic's `itemResults` rows with
  `points` below `max_points`, ascending. Lowest mark first.
- `told`: the tokens a mail of an earlier day already knew (see 3). A token
  holds the mark, so a mark the teacher changes is told again, and a row
  whose status alone changes (`įvertinta` → `peržiūrėta`) is not.
- AMENDED 2026-12-30 (advisor, after the builder's report on pull request
  34): the first version compared `changed_at` with the previous mail, so a
  mark read on a day whose mail had no block (a failed Eduka read) was
  never told. The seven-day window with the `told` tokens replaces it;
  `prevMailAt` is no longer given to this builder.
- `noMark`: status `įvertinta` or `peržiūrėta` and `score_pct` null. Each
  `{ title, subject, since }`, `since` the date of `changed_at`; oldest
  first.
- `open`: status `nepradėta` or `pradėta`. Each `{ title, subject, since,
  due_on }`, `since` = `first_seen`, `due_on` the Vilnius date of `due_at`
  or null; oldest `since` first.

### 2. The mail: a block „Eduka“ per child

In `sectionHtml`, after „Laukia jūsų“ and before „Nauja iš mokyklos“, one
block with the label „Eduka“. Lines, in this order, each only when it has
rows:

- `Nauji pažymiai:` then one line per task: `„title“, subject — 70 % (7 iš
  10)`; with `wrong` not empty add `; klaidos: 2, 5 užd.`; with no points
  stored show the per cent alone. At most fifteen task lines.
- `Įvertinta, pažymio dar nėra: N.` then one line per task: `„title“,
  subject — nuo MM-DD`. At most five task lines.
- `Nepradėta: N.` then one line per task: `„title“, subject — nuo MM-DD`,
  and ` — iki MM-DD` when it has a due date. At most five task lines.

When a heading has more tasks than its limit, a last line `ir dar K —
sistemoje` linking to the plan page as „Senesni darbai“ does (`planLink`).
Subject names through the file's own `subj()`, dates through `ltDate`,
every text through `esc`.

An Eduka task with no due date is never called late (the operator's rule,
2026-12-29, decision #27): the „Nepradėta“ lines say since when, and a due
date only when Eduka gives one.

When this run's Eduka read of the child failed, the block is left out: the
failure line at the end already says so.

### 3. Loading the rows and remembering what was told: `sync/digest.mjs`

- Per learner, load the `school_topics` rows (source `eduka`) and the
  `school_item_results` rows of the topics that go into `marks`, and put
  the result on the section as `section.edukaLines`.
- The digest record that `rememberDigest` writes (`{ sent_at, key }` today)
  also gets `marks`: every token of `recent` of that mail (told before or
  new, shown or past the fifteen lines). When the block was not built (this
  run's Eduka read failed, or the rows could not be loaded), `marks` is the
  `told` list carried forward unchanged, so nothing counts as told that was
  not, and nothing told is forgotten.
- `loadLastDigest` also returns, per learner, `told`: the union of `marks`
  over the digest records of an EARLIER day (the same `isEarlierDay` that
  picks `prev`) among the rows it already loads. A second mail on the same
  day therefore lists the same new marks as the first.
- A record without `marks` counts as an empty list.
- The key that decides a second mail on the same day (`keyOf`) is not
  changed.

## Not in this brief

- The reader (`sync/eduka.mjs`): not changed here.
- The plan page (decision #27, one undated task a study day): its own
  brief.
- How the next sets use the marks: the advisor's set writing, no code.
- One task found on the way, to be looked at separately: an Eduka task a
  lesson card names gets no card of its own (`plan-build.mjs`, the loop
  „Eduka tasks no lesson card names“); when that lesson's step was
  approved by a parent before `EDUKA-1` went live, the task stays not
  started in Eduka and is shown nowhere on the plan (H, one maths task,
  not started since 2026-12-14). The mail block of this brief lists it.

## Proof for the PR

- `npm test`: all tests pass (412 of 412 on master today, plus the new
  ones); paste the totals.
- New tests by name, at least: a graded row with no mark is in `noMark`
  and not in `marks`; a row whose mark arrived inside the seven days is in
  `marks` with its wrong task numbers; a mark older than seven days is
  not; a mark a mail of an earlier day told is not told again when only
  its status changed, and a second mail of the same day lists it again; a
  told mark the teacher changed is told again; a mark read on a day whose
  mail had no block (failed Eduka read) is told by the next day's mail; a
  `material` row and a row of an older read are in none; six rows under
  „Nepradėta“ give five lines and `ir dar 1`; a failed Eduka run leaves
  the block out; a child with nothing gets no block; the digest record
  holds the tokens of every mark of the last seven days; an old record without `marks` is
  read as none told.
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
