# WEEK-2 — the home sync's timetable generator reads the data files

Decision #24 with its amendment (2026-12-24). Repo: the sibling repo
(`school-sync`), one branch, one PR. Only after `WEEK-1-timetable-pages-off`
is merged in this repo.

## Why

`scripts/timetable-from-trainer.mjs` makes `config/timetable.json` from the
`DAYS` / `DATA` constants inside this repo's `h/index.html` and `l/index.html`.
Those pages are redirects now; the same data lives in `timetable/h.json` and
`timetable/l.json` as `{ "note", "days", "slots" }` (H seven days, L six: a
missing day is an empty day).

## What to build

1. The script reads `<trainer root>/timetable/h.json` and `l.json` and applies
   the same rule as before: per weekday the names of the slots that have a
   start time and are not trainer slots, in order, trimmed; seven weekdays in
   the output, missing days empty.
2. Keep the pure function testable (rename it if `lessonsFromPage` no longer
   fits) and change its test in `test/plan.test.mjs` to the new input.
3. Run the script against the trainer repo: the output must equal the
   `config/timetable.json` that is committed today, byte for byte apart from
   the `note` text. Commit the regenerated file only if the note changed.
4. `README.md` and `SPEC.md`: the lines that name the HTML pages as the source.

## Not in this brief

No change to the plan builder, the sync or the installed copy; nothing to
install. No database change.

## Proof for the PR

The test output, and the diff (or its absence) of `config/timetable.json`
after the run.

## Rules

Children are H and L only; no names of people, schools or places. Stop at
PR-open. Stop and report if the repo contradicts this brief.
