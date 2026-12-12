# FIX-EDUKA-2-rows-of-the-newest-read — an Eduka step answers to this lesson's task, as Eduka lists it now

Brief date: 2026-12-12 · decision #14 (eleventh amendment) · Repo:
**school-sync** (private), branch `fix-eduka-2-newest-read` · Executor: Opus ·
Size: S · Stop at PR-open.

Start by reading, in nmpp-trainer: `docs/BRIEF.md`, decision #14's eleventh
amendment and decision #8 in `docs/decisions.md`, and the brief
`EDUKA-1-own-word`. In school-sync: `SPEC.md` (the plan builder's part),
`sync/lib/supabase.mjs` (how `school_topics` rows are written; `last_seen`
is the day of the read that listed the row), `sync/plan.mjs`,
`sync/lib/plan-build.mjs` (`parseSteps`, its `eduka` helper, and the cards
for Eduka tasks no lesson names), `sync/focus.mjs`, `sync/lib/focus-build.mjs`,
`sync/digest.mjs`, and their tests. Then this file. This file is the whole
task. If the repo contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
The week's review (2026-12-12) found two wrong signals in the live plan, both
confirmed in the data by the advisor:

1. **A row Eduka no longer lists keeps a step waiting.** H's maths lesson 72
   names an Eduka task. `school_topics` holds three rows of that name: one
   with status `nepradėta` that was last seen on 2026-12-07, and two seen in
   every read since, finished. The builder asks that *every* row of the name
   be finished, so the step stays `ticked` (waiting) although the textbook and
   workbook steps are approved and Eduka shows the task done. The lesson will
   stay the child's maths stop. The same dead row is counted as an open Eduka
   task in the mail.
2. **A lesson is shown done on an old task of the same name.** L's maths
   lesson 54–55 (posted in December) names an Eduka task whose only row of
   that name is a material first seen on 2026-10-17, due 2026-10-28, viewed in
   October. The step is `auto_done` on it. The December task is not in Eduka's
   list yet; the card should say so (EDUKA-1's line) and have no Eduka step.

## Part 1 — only rows of the newest read count
A `school_topics` row of source `eduka` that the learner's newest good Eduka
read did not list is not in "Eduka's own list" (decision #14, eleventh
amendment). The newest read is the greatest `last_seen` among that learner's
Eduka rows. Rows with an older `last_seen` are left out:

- in the plan builder: when matching a lesson's Eduka name, when deciding
  whether the step is done, and when making a card for an Eduka task no
  lesson names;
- in the focus builder and the mail's counts of open and overdue Eduka tasks.

Do it once, where the rows are loaded or in one shared helper, not at each
use. Nothing is deleted from the table and the reader is not changed. A
learner with no Eduka row at all behaves as today. If `last_seen` turns out
not to work as described (for example a failed read stamps it), stop and
report.

## Part 2 — a lesson's Eduka task is one of its own time
When a lesson card's Eduka name is matched, a row counts only if it was first
seen no earlier than 21 days before the day the lesson's post was posted
(`posted_on`; when a post has none, its `week_start`). Rows older than that
are another task with the same name. If no row is left, the name is treated
exactly as a name Eduka does not list (EDUKA-1): no step, the card's note
says the task is not there yet, and the task is not claimed.

Put the 21 in one named constant. The cards for Eduka tasks no lesson names
are not changed by this part.

## Not in this brief
- Whether a viewed material (`peržiūrėta`) is enough to call a step done.
- English lessons missing from H's plan (posts with old week labels).
- Past days' cards whose Eduka step no longer changes.
- Any change to the page, the database, the reader or the mail's wording.

## Rules that always hold
- The children are H and L only. No name of a person, teacher or school in
  code, tests, fixtures, commits or the PR. Test fixtures use made-up titles.
- Secrets only from the Keychain at run time, by the existing scripts; never
  print or read them yourself.
- No write to the live database and no mail: for a look at real data use only
  `scripts/run-local.sh --dry-run-plan`, which writes nothing.
- Never edit `docs/BRIEF.md` or `docs/decisions.md`. No attribution trailers
  in commits or the PR.

## Acceptance (in the PR body)
- Unit tests for both parts: a dead row beside live finished rows → step
  done; a dead open row alone → no step and no card; a row first seen 22 days
  before the post → no step and the missing line; 21 days → a step; the mail
  and focus counts leave dead rows out.
- The whole test run, with the count; the two tests known red in
  `test/pipeline.test.mjs` may stay red, nothing else.
- From a `--dry-run-plan` run on real data, in words and counts only (no
  titles of real tasks, no names): H's maths lesson 72 has its Eduka step
  done; L's maths lesson 54–55 has no Eduka step and carries the missing
  line; how many Eduka steps and Eduka cards each child had before and after,
  and which other lessons changed, by subject and lesson number.
- SPEC updated where it describes these rules.
