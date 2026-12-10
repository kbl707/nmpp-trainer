# EDUKA-1-own-word — an Eduka step only on Eduka's own word (the builder)

Brief date: 2026-12-10 · decision #14 (eleventh amendment) · Repo:
**school-sync** (private), branch `eduka-1-own-word` · Executor: Opus ·
Size: S–M · Stop at PR-open.

Start by reading, in `nmpp-trainer`: `docs/BRIEF.md`, decision #14 with its
eleventh amendment in `docs/decisions.md`, `docs/briefs/PLAN-8-builder.md`,
and (read only, to see how a card's note is shown) `planas/plan-core.js`
(`taskView`, the note) and `planas/plan.js` (where the note is drawn). In
`school-sync`: `SPEC.md` §3.3, `sync/lib/plan-build.mjs` (`edukaNames`,
`parseSteps` with its `eduka` helper and `claims`, the lesson cards loop with
`lessonEduka`, the loop that makes Eduka's own cards, `allDone`, `noteText`,
`LIVE_NOTE`), `sync/plan.mjs`, `test/plan.test.mjs`, `test/plan-8.test.mjs`,
`test/fake-plan.mjs`. Then this file. This file is the whole task. If a repo
contradicts it, stop and report.

Work in a git worktree of your own (`git worktree add`, next to the other
worktrees of the repo, not in a temporary folder), never in the main
checkout. Change nothing in `nmpp-trainer`.

## Why
A lesson post often says „Eduka“ užduotys „<name>“. The builder looks the
name up in Eduka's own list (`school_topics`). Found: the step is confirmed
by Eduka's state (`confirm: 'auto'`). Not found, or no name given: the step
is still made, as one the child marks and a parent approves
(`confirm: 'parent'`), with the same look. A child marked such a step for a
task Eduka does not list, and a parent approved another one whose task in
Eduka is not started. On 2026-12-10 the plan held ten such steps for the two
learners. The operator: Eduka is checked in Eduka, not in Classroom, and not
by a child's mark and a parent's approval.

## Rules that do not bend
- No names of people, schools or places in code, tests, commits or the PR
  text. Children are `h` and `l`.
- The builder stays pure: same input rows, same plan. No clock, no database
  in `plan-build.mjs`.
- Writes only through `plan_put_day`, as now. No database change, no
  migration, no direct delete or update of plan rows.
- Nothing changes for a lesson whose Eduka task is found by name today, for
  Eduka's own cards of tasks no lesson names, for hand-ins, for the order of
  maths, for the stars.
- Do not run `scripts/install-local.sh`, do not touch the scheduled jobs, do
  not run anything that writes to the database or sends mail.
  `scripts/run-local.sh --dry-run-plan` writes nothing and is allowed.
- Commit messages plain, no attribution trailers; the PR text too.

## What to build (thinnest path first)
1. **No step without Eduka's word.** In `parseSteps`, the `eduka` helper
   makes a step only when the name is found in `topicsByName` (the exact
   normalised name, or the existing rule for a name the teacher cut with
   „…“). Found: exactly as now. Not found, or no name: no step.
   `parseSteps` never returns a step of kind `eduka` with `confirm` other
   than `auto`.
2. **What was named and not found.** `parseSteps` reports every Eduka
   mention it made no step for through a new optional out-parameter, the way
   `claims` works: the name as the teacher wrote it (empty when none) and
   whether it was cut. `claims` receives only the names that were found, so
   a name Eduka does not list no longer keeps one of Eduka's own cards out
   of the plan (the `lessonEduka` check in the loop of Eduka's own cards).
3. **One line on the lesson's screen.** A lesson card with such a mention
   gets a line in its `note`, in the child's language, plain and calm:
   - with a name: „„Eduka“ užduoties „<name>“ dar nėra. Kai atsiras,
     pamatysi ją plane.“
   - with no name: „„Eduka“ užduotys atsiras plane, kai „Eduka“ jas
     parodys.“
   One line per mention, the same mention once. A card that already has a
   note (a live subject's note) keeps it first; the new line follows it in
   the way the page shows best (read how the page draws a note and say in
   the PR what you chose). The whole note stays within `MAX_NOTE`.
4. **A card left with no steps.** A lesson whose only step was such an
   Eduka step now has none. Find out what the builder and the page do today
   with a lesson card that has no steps and keep exactly that; say in the PR
   what it is. If such a card would count as unfinished for ever or hold the
   maths order, stop and report instead of choosing.
5. **Rows already in the plan.** Nothing special: a step the builder no
   longer sends is removed by `plan_put_day` when it is `open` and kept when
   it is `ticked` or `approved`. Do not work around that. `test/fake-plan.mjs`
   must behave the same way; if it does not, fix the fake, with a test.
6. `SPEC.md` §3.3: the rule, the note line, the tenth-to-eleventh amendment
   named, and the known limit (a name that differs by a word is not matched;
   the task shows as Eduka's own card).

## Tests
In `test/plan.test.mjs` (or a new `test/eduka-1.test.mjs`): a named task
found (step `auto`, as now, both not finished and finished); named and not
found (no step, the note line, not in `claims`, reported as missing); no
name (no step, the other note line); a cut name found by its start (as
now); a lesson with a live note and a missing mention (both lines, in
order); the same mention twice (one line); a task of Eduka's list whose name
starts with a name a lesson mentions but does not match exactly: it gets its
own card now; `existing` rows of the old kind in the three states and what
the fake plan holds after a put. Keep the existing tests passing; a test
that asserted a `parent` Eduka step is changed and named in the PR.

## Acceptance (put the output in the PR)
- `TZ=Europe/Vilnius node --test test/*.test.mjs`: counts before and after;
  name any test that was red before you started.
- `scripts/run-local.sh --dry-run-plan` from your worktree, on master and on
  the branch: per learner the cards per lane, the number of Eduka steps by
  `confirm`, the number of lesson cards carrying the new line, the number of
  Eduka's own cards, and for maths the lesson number in lane `today` on
  today. Numbers and counts only, no titles, no names. After: no Eduka step
  with `confirm` other than `auto`.
- `git diff --stat`.

## Out of scope
Matching names that differ by a word; the page; the readers; the email;
removing kept steps from the database; the parents' rows.
