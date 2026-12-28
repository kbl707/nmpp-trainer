# FIX-evening-plan — the plan is written again every evening, Sundays too

Repo: the sibling repo (`school-sync`), one branch, one PR. Asked for by the
operator on 2026-12-28 (the next day's plan should be ready the evening
before, not after the morning's first run).

## What is wrong

The plan step runs only inside a run that syncs or sends the mail, or while
today's plan is still owed (`sync/run.mjs`, stage 2b). In practice the plan is
written twice a day: by the morning's first run, and by the run the evening
Classroom check ends with (about 18:20 on the Mac's own clock). After that the
day is done and every scheduled run leaves („today is already done —
skipping“). No run happens on a Sunday.

So a trainer set or a lesson card that reaches the database after the evening
run is on the plan page only when the next morning's first run has finished
(07:01 on 2026-12-28), and anything written on a Sunday waits until Monday
morning. Someone who opens the page at about 07:00 sees the day as it was
written the evening before, or two evenings before on a Monday.

`node sync/plan.mjs` already builds and writes the plan on its own (both
learners, no sync, no mail, no day state). Nothing starts it that way.

## What to build

1. **`scripts/run-local.sh --plan`** — a write run of the plan step alone.
   - Logging as every run: the day's log file, the `=== school-sync …` header,
     the `=== finished with exit code …` line.
   - Keychain: only the two database items, as the two dry runs get.
   - The run lock: it takes the lock every writing run takes. When another run
     holds it, it waits the way the `--mail` run waits (up to
     `SCHOOL_SYNC_LOCK_WAIT`), then leaves with the line there is and exit 75.
   - Then `node sync/plan.mjs` for `$LEARNERS`: build and write. Its exit code
     is the run's.
   - It does not start `sync/run.mjs`. No Eduka sync, no focus, no mail. It
     neither reads nor writes the day state (`today.json`).
2. **`scripts/run-local.sh --plan-evening`** — the same run, for launchd. It
   leaves quietly (no log line, no Keychain read: the hourly job's quiet way
   out) unless the hour on the Mac's own clock is the plan hour,
   `SCHOOL_SYNC_PLAN_HOUR`, default 21. Every day, Sunday included.
3. **A third launchd job, `lt.school-sync.plan`**: `--plan-evening`, every
   hour at minute 20, every day, with no Hour and no Weekday key (as the mail
   job, and for the reason written there). So the plan is written once a day,
   at 21:20 on the Mac's own clock.
4. **`scripts/install-local.sh`** writes, lints, boots and enables three
   plists; `--plist-only` writes three and says so; it does not kickstart the
   plan job. **`scripts/uninstall-local.sh`** removes three.
5. **The CLI path of `sync/plan.mjs`.** Read what `sync/run.mjs` passes to
   `plan.run` and what the CLI passes. If the write through the CLI would
   differ from the write inside a full run (config, timetable, clock), make
   the CLI pass the same and say so in the PR. If it cannot without a larger
   change, stop and report.
6. **Comments and docs.** The schedule block of `scripts/run-local.sh`, the
   header of `sync/plan.mjs` („on every run that syncs or sends the mail“),
   and the schedule lines of `README.md` and `SPEC.md` say that the plan is
   also written by the evening plan run.

Nothing else changes: not `sync/run.mjs`'s stages, not `plan-build`, not the
four sync slots, not the mail job, not the database, not the trainer repo.

## Tests written first

In `test/run-local.test.mjs`, with the stubs that file already uses (a stub
node, a fake `date`):

1. `--plan` starts `sync/plan.mjs` without `--dry-run`, never `sync/run.mjs`;
   its environment holds the two database items and none of the others.
2. `--plan` does not create the day-state file, and leaves an existing one
   byte for byte as it was.
3. `--plan` while a live process holds the run lock: it waits, then leaves
   with exit 75 and `sync/plan.mjs` was not started (with
   `SCHOOL_SYNC_LOCK_WAIT=0`: at once).
4. `--plan-evening` at hour 20 and at hour 22: leaves, no log file written.
   At hour 21: runs as `--plan`. On a Sunday at hour 21: runs.
5. `SCHOOL_SYNC_PLAN_HOUR=22` moves it: hour 21 leaves, hour 22 runs.
6. `install-local.sh --plist-only DIR`: three plists, each lints; the plan one
   holds `--plan-evening` and one `StartCalendarInterval` entry with Minute 20
   and neither Hour nor Weekday.
7. If `test/schedule-sim.mjs` plays a week: with the plan job in it, a week
   shows seven plan writes, one a day, and the count of mails and syncs is
   what it was.
8. In the plan tests: with today a Sunday, the written days hold the Monday
   with its lessons and its own trainer sets, and the Sunday's own trainer
   card keeps its `ext_key` and a done step stays done. If a test of
   FIX-rest-day-sets already shows this, name it in the PR and add nothing.

## Proof for the PR

- The whole `npm test` output line (count, pass, fail).
- `scripts/install-local.sh --plist-only <a temp dir>`: the file list and the
  three lint lines.
- The three plists' `StartCalendarInterval` blocks, pasted.
- No write run against the live database: do not run `--plan`, `--plan-evening`
  at the plan hour, or any other writing run. The advisor checks the live side.

## Not in this brief

- No Sunday morning run, and no change to when the morning's first run starts.
- A carried set still comes onto a day with that day's own first run (it is
  placed on today only); the evening run does not place it on the next day.
- A set written after 21:20 still waits for the next morning's run.
- The plan page's own line about a plan not refreshed today is not changed.
- Nothing is installed: the install is a separate step on the operator's yes.

---

# Amendment 1 (2026-12-28, before the build) — the open pull request 11

Found when the build was about to start: the sibling repo has an open pull
request 11 (branch `run-plan-only`, one commit `c7005a8`, brief
`docs/briefs/RUN-plan-only.md`, 2026-12-07). It already holds
`scripts/run-local.sh --plan` with its tests and README lines, was never
merged, and now conflicts with master.

- Start from it: bring `c7005a8` onto today's master on this brief's branch
  (resolve the conflicts by hand), keep its tests, its README lines and its
  refused pairs (`--plan` with `--mail`, `--mail-fallback`, `--scheduled`,
  `--dry-run-plan` or `--dry-run-digest`: exit 64 before the log, the Keychain
  and node). `--plan-evening` is refused with the same partners.
- Where the two differ, this brief wins. The one known difference: meeting a
  live run, `--plan` waits as the `--mail` run waits and only then leaves with
  exit 75 (pull request 11 left at once). Change its test to match.
- The new pull request says in its text that it replaces pull request 11. Do
  not close, merge or push to pull request 11 or its branch.
