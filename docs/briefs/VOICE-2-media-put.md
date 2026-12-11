# VOICE-2-media-put — put one made lesson into private storage

Brief date: 2026-12-10 · decision #15 · Repo: **school-sync** (private),
branch `voice-2-media-put` · Executor: Opus · Size: S · Stop at PR-open.

Start by reading, in nmpp-trainer: `docs/BRIEF.md`, decision #15 and decision
#8 in `docs/decisions.md`, and `docs/briefs/VOICE-1-listen-button.md` (Part 1
is the contract this task writes to). In school-sync: `SPEC.md`,
`scripts/run-local.sh` (how the two database secrets are read from the
Keychain at run time and never printed), `sync/lib/supabase.mjs`,
`sync/plan.mjs` (how a command reads its inputs and prints its lines) and the
tests under `test/`. Then this file. This file is the whole task. If the repo
contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
Decision #15: a lesson with voice is one video file made on this Mac. The plan
page (VOICE-1) plays a file that sits in the private bucket `plan-media` and
has a row in `plan_media`. This brief is the one command that puts a finished
file there. It is run by hand for now; making the files and running this from
the evening check come later.

## Rules that do not bend
- Secrets come only from the Keychain at run time, the way `run-local.sh`
  reads them. Never print a secret or a signed address; never write either to
  a file or a log.
- No real names, lesson texts, slides or recordings in the repo, the tests or
  the commits. Test data is made up.
- Nothing changes for the scheduled runs, the launchd jobs, the installer,
  the readers, the plan builder or the mail.
- Do not run the command against the live database. Do not install anything
  on the Mac.
- Commit messages plain, no attribution trailers; the PR text too.

## The command
`scripts/media-put.sh` (reads the two database secrets as `run-local.sh` does,
then runs `sync/media-put.mjs`), with:

`--learner h|l` · `--ext-key <plan_lessons.ext_key>` · `--file <path to .mp4>`
· `--title <text>` · `--text <path to a text file: what the child hears>` ·
`--reason <text>` · `--kind narration|intro` (default `narration`) ·
`--source-hash <text>` (optional) · `--days <n>` (default 45) · `--dry-run`.

What it does, in this order:
1. Checks its arguments and that the file exists, ends in `.mp4` and is under
   50 MB. A wrong argument stops with one clear line and a non-zero exit.
2. Checks that `plan_lessons` has a row with that learner and `ext_key`. If
   not, it stops and says so (a recording for a lesson the plan does not hold
   would never show).
3. Uploads the file to the bucket `plan-media` at
   `<learner>/<kind>/<first 16 hex of the file's sha256>.mp4`, content type
   `video/mp4`, replacing an object of the same path.
4. Makes a signed address for that object, valid `--days` days.
5. Upserts the `plan_media` row on (`learner`, `ext_key`, `kind`): `title`,
   `path`, `url`, `url_expires`, `narration` (the text file's content),
   `reason`, `source_hash`, `made_at = now()`. `heard_at` is set back to null
   only when `path` changed (a new file); a re-run with the same file keeps
   it. `off` is left as it is.
6. If the row pointed at a different object before, removes that old object.
7. Prints one summary line: learner, kind, the object's path, its size, the
   day the address expires, and whether the row was new or replaced. Not the
   address.

`--dry-run` does steps 1 and 2 and prints what steps 3–6 would do; it uploads
and writes nothing.

## Shape of the code
The parts with no input or output (argument checks, the object's path, the
row, the decision about `heard_at`) live in `sync/lib/media.mjs` and are
tested directly. `sync/media-put.mjs` does the reading, the calls and the
printing, against a client passed in, so the tests run it with a fake client.

## Tests
`test/media-put.test.mjs`: each wrong argument; a missing lesson stops before
any upload; the object's path; a new row; a re-run with the same file keeps
`heard_at`; a new file clears it and removes the old object; `--dry-run`
makes no upload and no write; no output line contains the signed address or a
secret. The existing tests stay as they are (two older tests in
`test/pipeline.test.mjs` are known to be red on master; leave them).

## SPEC
One short section in `SPEC.md`: the command, its arguments, the order above,
the bucket and the table it writes, and that it is run by hand.

## Acceptance (in the PR text)
- The full test output (`TZ=Europe/Vilnius node --test test/*.test.mjs`).
- The output of a `--dry-run` with made-up arguments against the fake client.
- The list of files changed.
- What was not checked: a real upload (the bucket and the table exist only
  after VOICE-1's database file is applied).

## Out of scope
Making the recordings (slides to pictures, the narration, the voice); taking
files from Classroom; running this from the evening check; deleting old
recordings on a schedule; anything on the plan page.
