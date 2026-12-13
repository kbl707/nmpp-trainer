# FIX-DEPLOY-1-whole-publish — a publish never leaves the site half empty

Brief date: 2026-12-13 · Repo: **nmpp-trainer**, branch
`fix-deploy-1-whole-publish` · Executor: Opus · Size: S · Stop at PR-open.

Start by reading `docs/BRIEF.md`, the ops-log lines of 2026-12-13 in
`docs/ops-log.md`, `.github/workflows/deploy.yml` and
`scripts/stamp-version.py`. Then this file. This file is the whole task. If
the repo contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
On 2026-12-13 two ledger commits were pushed ten seconds apart. The first
deploy run was cancelled midway by the second (`cancel-in-progress: true`),
the second reported success, and for about four and a half hours the live
site served empty files: 10 of 20 checked, among them `index.html`, `app.js`,
`config.js` and `planas/plan.css`. The build artifact was whole. Nobody was
told; the operator found it on a phone. A second run of the same deploy
repaired it. The cause is likely the cancelled deployment, not proven.

## What to build
1. **No cancelling of a publish in flight.** In
   `.github/workflows/deploy.yml` a run on `master` is never cancelled once
   started; a newer push waits for it. Runs for pull requests may still
   cancel their older run. Keep one concurrency group per ref.
2. **A check of the live site after each publish.** A new script
   `scripts/verify-live.py` (Python standard library only), run as the last
   step of the `deploy` job, after the deployment step:
   - it walks the same files that were published (the working tree as
     stamped, without `.git`, `.github` and what the Pages artifact leaves
     out), asks the live site for each one with a cache-defeating query, and
     compares the bytes with the local file;
   - a file that comes back empty, different or not at all is a failure; it
     tries again a few times over about two minutes before giving up, because
     the site needs a moment after a deployment;
   - it prints one line per failed file (path and what was wrong: empty,
     different size, different content, HTTP status) and a one-line total;
     it never prints a file's content — `config.js` holds the site's keys;
   - it exits non-zero on any failure, so the run goes red;
   - the base address comes from the deployment step's output, with a
     command-line argument for it and one for the root folder, and an
     `--ignore` argument for paths to leave out.
3. **One automatic second try.** If the check fails, the job deploys the
   same artifact once more and checks again; only then it fails. If this
   cannot be done cleanly with the Pages actions, leave it out and say so in
   the PR; points 1 and 2 are the task.
4. **Tests.** The pure parts of the script (which files are checked, how a
   reply is judged) have unit tests that run in the `check` job, with a fake
   fetcher: whole file passes; empty reply fails; shorter reply fails; same
   length with other bytes fails; a 404 fails; a reply that is right on the
   third try passes; an ignored path is not asked for.

## Not in this task
- Any change to the pages, the database or the stamping.
- Alerts by mail or chat. A red run is the signal for now.

## Rules that always hold
- Decision #8: the children are H and L only; no names of people, schools or
  teachers anywhere.
- No secret is printed, stored or sent anywhere new.
- Never commit `.claude/launch.json`. Never edit `docs/BRIEF.md` or
  `docs/decisions.md`. Commits and the PR: plain messages, no attribution
  trailers.
- Do not run, re-run or cancel any workflow by hand, and do not push to
  `master`. The PR's own `check` job is the only run this task starts.

## Acceptance (in the PR body)
- The test counts (`node --test tests/*.test.js` and the new Python tests),
  CI green.
- The script run by hand against the live site, read only: copy the
  worktree to a temporary folder, stamp it with the live site's commit (the
  short sha in the live page's `?v=`), run the script with `--ignore
  config.js`, and paste its total line. Expected: no failure.
- The same run with one local file changed by a byte in the temporary
  copy: paste the failure line. Expected: that file reported as different,
  exit code not zero.
- The lines of `deploy.yml` that changed, and one sentence on how a second
  push on `master` now behaves.
- Say plainly what you could not check. The deploy job does not run on a
  pull request, so the new step's first real run is after the merge.
