# RUN-plan-only — rebuild the plan by hand without a sync and without mail

Brief date: 2026-12-07 · decision #14 · Repo: **school-sync** (private),
branch `run-plan-only` · Executor: Opus · Size: S · Stop at PR-open.

Start by reading, in `nmpp-trainer`: `docs/BRIEF.md` and the ops-log lines of
2026-12-07 in `docs/ops-log.md`. In `school-sync`: `scripts/run-local.sh`
(the options, the Keychain part, how `--dry-run-plan` is done), `sync/plan.mjs`
(its own command line), `sync/run.mjs` (what a full run does),
`test/run-local.test.mjs`, `README.md` (the part on running by hand). Then
this file. This file is the whole task. If the repo contradicts it, stop and
report.

Work in a git worktree of your own (`git worktree add`, next to the other
worktrees of the repo), never in the main checkout.

## Why
After a change of the builder the day's plan has to be rebuilt by hand. The
only ways today: a plain `scripts/run-local.sh`, which also signs in to Eduka
and **sends the day's email**, or `--dry-run-digest`, which still signs in to
Eduka. On 2026-12-07 a rebuild sent an email nobody wanted.

## Rules that do not bend
- No names of people, schools or places in code, tests, commits or the PR
  text. Secrets come only from the Keychain inside `run-local.sh`; never
  print them.
- Do not run the new option, a plain run or `--mail` against the live
  database; `--dry-run-plan` and `--check` are allowed. Do not run
  `scripts/install-local.sh`, do not touch the scheduled jobs.
- The scheduled jobs and every existing option behave exactly as now.
- Commit messages plain, no attribution trailers; the PR text too.

## What to build
1. `scripts/run-local.sh --plan`: builds and **writes** the plan page's days
   and nothing else — `node sync/plan.mjs` for the learners given
   (`--learners` works with it). No Eduka sign-in, no focus build, no mail,
   no read or write of `today.json`. It asks the Keychain only for the
   database items, as `--dry-run-plan` does. Its output goes to the day's log
   like every run; its exit code is the plan run's.
2. `--plan` together with `--mail`, `--mail-fallback`, `--scheduled`,
   `--dry-run-plan` or `--dry-run-digest` is refused with a clear line and
   exit code 64, before any Keychain read.
3. The header comment of `run-local.sh` and `README.md` (running by hand)
   name the three ways: `--plan` (plan only, writes), `--dry-run-plan`
   (prints, writes nothing), `--dry-run-digest` (sync and plan, mail only
   built), and say that a plain run sends the day's mail.
4. Tests in `test/run-local.test.mjs`, in the way that file already tests the
   script (no live database, no Keychain): `--plan` starts the plan run only
   and asks for the database items only; the refused pairs; the existing
   options unchanged.

## Acceptance (put the output in the PR)
- `TZ=Europe/Vilnius node --test test/*.test.mjs`: counts before and after;
  only the two known older red tests may fail.
- `scripts/run-local.sh --plan --mail` prints the refusal and exits 64.
- `git diff --stat`.

## Out of scope
The builder's rules, the mail, the readers, the scheduled jobs.
