# PROGRESS-2-outlook — the builder stores the coming days

Brief date: 2026-12-17 · decision #18 · Repo: **school-sync**, branch
`progress-2-outlook` · Executor: Opus · Size: S · Stop at PR-open.

Read first: this file, school-sync `SPEC.md` (the plan section),
`sync/plan.mjs`, `sync/lib/plan-build.mjs` (`outlook`), `test/day-1.test.mjs`.
This file is the whole task; if the repo contradicts it, stop and report. Work
in a git worktree of your own.

The plan run works out ten days ahead and keeps only minutes in
`sync_runs.detail`. The parents' overview needs the days themselves.

1. After a learner's days are written, `run` upserts one row of
   `plan_outlook` (`learner` primary key, `days` jsonb, `updated_at`): `days` =
   `[{day, kind, minutes, missing, stops: [{subject, lesson_no, kind,
   minutes}]}]` from `plan.outlook`, all its days, today first. No titles, no
   notes, no links, no other key.
2. It never breaks a plan run: a failed write (the table may not exist yet) is
   one warning; the run stays ok, `sync_runs` and the mail as before. A dry run
   writes nothing.
3. Tests: the row's shape and that no title can be in it; a failing write; the
   dry run. SPEC follows the code.

Do not run the sync, install anything, or touch the live database. No real
names, titles or numbers in tests or the PR; no attribution lines in commits
or the PR. Acceptance in the PR: the test output (one known date-dependent
failure in `focus.run` is not yours).
