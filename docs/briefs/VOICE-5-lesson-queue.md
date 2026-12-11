# VOICE-5-lesson-queue — the commands a nightly task needs to make lessons

Brief date: 2026-12-10 · decision #15 (third amendment) · Repo:
**school-sync** (private), branch `voice-5-lesson-queue` · Executor: Opus ·
Size: M · Stop at PR-open.

Start by reading, in nmpp-trainer: `docs/BRIEF.md`, decision #15 with its
amendments and decision #8 in `docs/decisions.md`, and the briefs
`VOICE-2-media-put` and `VOICE-3-lesson-maker`. In school-sync: `SPEC.md`
§3.4 and §3.5, `sync/media-put.mjs`, `sync/lesson-prepare.mjs`,
`sync/lesson-build.mjs`, `sync/lib/lesson.mjs`, `sync/lib/media.mjs`, their
tests, `scripts/media-put.sh`, `scripts/lesson-build.sh`,
`sync/lib/plan-build.mjs` (how subjects are named in `plan_lessons`) and
`sync/lib/dates.mjs`. Then this file. This file is the whole task. If the
repo contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
Step 3 of decision #15: lessons with voice are made without a person. A
separate nightly task (a Claude session with the family's browser, written by
the advisor, not part of this brief) will each night: ask which lessons need
a recording, take each lesson's slide file from the child's school account in
the browser, write the narration, and have the video made and put. This brief
is the four commands that task calls, so that everything that can be decided
by code is decided by code, and what was done is remembered between nights.

Only the first case of decision #15 is covered: a lesson with the teacher's
slide file. Introductions for new maths topics are step 4.

## Rules that do not bend
- Secrets only from the Keychain at run time, the way the existing shell
  scripts read them; never printed, never written to a file. Do not read or
  list the Keychain yourself and do not run the scripts that do.
- Do not run anything against the live database, the storage or the voice
  service. Do not install anything. Do not touch the scheduled tasks, the
  launchd jobs, the installer, the readers, the plan builder or the mail.
- No real names, lesson titles, texts, slides or recordings in the repo, the
  tests or the commits. Test data is made up. The readers' mask words are
  never printed.
- No signed address in any printed line.
- Commit messages plain, no attribution trailers; the PR text too.

## Where things live on the Mac
`LESSON_HOME`, by default `~/Library/Application Support/school-sync/lessons`
(env `LESSON_HOME` overrides; the tests use a temp directory):
- `state.json` — what is known about each item (below);
- `work/<item>/` — one item's files while it is being made: `source.<ext>`,
  `prepared/` (what `lesson-prepare` writes), `narration.json` (written by
  the nightly task), `out/lesson.mp4` and `out/narration.txt`.

An **item** is one lesson's slide link of one learner. Its id is the first 16
hex characters of sha256 of `learner`, `ext_key` and the link's address
joined by newlines: a teacher who replaces the file makes a new link, so a
new item.

`state.json`: `{ "items": { "<id>": { learner, ext_key, subject, lesson_no,
day, label_ext, state, reason, tries, source_hash, updated_at } } }` with
`state` one of `queued`, `taken`, `made`, `skipped`, `failed`. The link's
address and the lesson's title are not kept in it. Written through a temp
file and a rename.

## Command 1: queue
`scripts/lesson-queue.sh [--limit 3] [--days 7]` (the two database secrets
as `media-put.sh` reads them; then `sync/lesson-queue.mjs`).

Reads, with the service key, the learners' `plan_lessons` rows of kind
`lesson` whose day is from today to today + `--days`, their `plan_links`, and
the `plan_media` rows of kind `narration`. A lesson's link is a slide link
when its label ends in `.pptx`, `.ppt`, `.ppsx` or `.odp` (case ignored) or
its address is a `docs.google.com/presentation/` one. Leaves out:
- subjects decision #15 never makes: physical education, art, music,
  technology, English (take the names as `plan_lessons.subject` holds them;
  keep the list in one place in the code);
- a lesson that already has a `plan_media` row of kind `narration` for its
  learner and `ext_key`, on or off;
- an item whose state is `made` or `skipped`, or `failed` with `tries` of 2
  or more;
- all but the first slide link of a lesson.

Order: the soonest day first, then learner `l` before `h`, then the lesson's
sort. Takes the first `--limit` (1 to 10), marks each `queued` in the state
(keeping `tries`), and prints one JSON document on stdout:
`{ "items": [ { "item", "learner", "ext_key", "subject", "lesson_no",
"title", "day", "link": { "label", "url" }, "tries" } ], "left": <how many
more would qualify> }`. An empty list is a normal answer. Nothing else on
stdout; a one-line count on stderr.

## Command 2: take
`node sync/lesson-take.mjs --item <id> --from <downloaded file>` (no secret).

The nightly task has downloaded the file in the browser. This checks the
item is `queued` or `failed`, that the file exists, is a `.pptx`, `.ppt`,
`.ppsx`, `.odp` or `.pdf`, is under 100 MB and was changed in the last 15
minutes (so an old download of the same name is not taken by mistake);
empties `work/<item>/`, moves the file there as `source.<ext>`, runs
`lesson-prepare` (its `run`) into `work/<item>/prepared`, records
`source_hash` and state `taken`, and prints one JSON line:
`{ "item", "dir": "<work/<item>>", "prepared": "<…/prepared>", "pages" }`.
`lesson-prepare` must learn `.ppsx` as one more kind LibreOffice converts.
A failure of the prepare step is state `failed` with a short reason and
`tries` + 1.

## Command 3: state
`node sync/lesson-state.mjs --item <id> --set skipped|failed --reason "…"`
(no secret): the nightly task's own verdict — the slides are not theory, the
file could not be downloaded, and so on. `failed` adds 1 to `tries`. The
reason: 1 to 200 characters, refused when it holds one of the readers' mask
words (the check `lesson-build` already has). Removes `work/<item>/`. Prints
one line. `--list` instead prints the state file's items as a short table
(state, tries, learner, subject, day, reason) for a person.

## Command 4: finish
`scripts/lesson-finish.sh --item <id> --title "…" --reason "…" [--dry-run]`
(the two database secrets and `GEMINI_API_KEY`; then `sync/lesson-finish.mjs`).

The item must be `taken` and `work/<item>/narration.json` must exist. In
order, each through the existing module's `run` with the same injected
pieces, not through a child process:
1. `lesson-build` with `--dir prepared --narration narration.json --out
   out/lesson.mp4` (its own checks, mask check included, apply);
2. the title and the reason pass the same mask check; title 1 to 120
   characters, reason 1 to 200;
3. `media-put` with the item's learner and `ext_key`, the video, the title,
   `out/narration.txt`, the reason, `--source-hash` from the manifest;
4. state `made`, the reason kept; `work/<item>/` removed.

A failure in 1–3 is state `failed` with a short reason, `tries` + 1, the work
directory kept for the next night, and a non-zero exit. `--dry-run` runs the
two dry runs and changes nothing. One summary line on success (learner,
subject, day, length, size, voice calls), no address.

## SPEC and tests
- `SPEC.md`: the four commands, the state file, the item id, what the nightly
  task is expected to do between them (download, look, write
  `narration.json`), and that nothing here schedules anything.
- Tests with everything outside injected (the database client, the file
  system root, the clock, `lesson-prepare`'s exec, the voice call, `ffmpeg`,
  the storage): the queue's filter with each leaving-out rule, the order, the
  limit and `left`; the item id; state transitions and `tries`; take's
  refusals (old file, wrong kind, wrong state); the state command's refusals;
  finish's order, its failure at each step, its dry run; that no printed line
  holds a secret or a signed address.

## Acceptance (put the output in the PR)
- The test run: the count, and that the two old red tests in
  `test/pipeline.test.mjs` are the only failures.
- One real run on this Mac with made-up material and no database: `take` on
  a three-page deck you make yourself (as in VOICE-3's acceptance) with a
  made-up state file holding one queued item, then `lesson-state --list`,
  then `lesson-state --set skipped`. Show the printed lines and the state
  file before and after, `LESSON_HOME` in a temp directory, deleted
  afterwards.

## Out of scope
The nightly task itself and its instructions; downloading anything; writing a
narration; any change of the evening check; an install on the Mac; deleting
or re-signing old recordings; introductions for maths (step 4); the plan
page.
