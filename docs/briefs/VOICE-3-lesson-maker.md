# VOICE-3-lesson-maker — make one lesson with voice on the Mac

Brief date: 2026-12-10 · decision #15 (second amendment) · Repo:
**school-sync** (private), branch `voice-3-lesson-maker` · Executor: Opus ·
Size: M · Stop at PR-open.

Start by reading, in nmpp-trainer: `docs/BRIEF.md`, decision #15 with both
amendments and decision #8 in `docs/decisions.md`, and
`docs/briefs/VOICE-2-media-put.md`. In school-sync: `SPEC.md`,
`scripts/media-put.sh`, `sync/media-put.mjs`, `sync/lib/media.mjs` and their
test (the style to follow: a thin shell script that reads Keychain items, a
`run({argv, …})` with everything outside injected, one summary line, a
scrubber on every printed line), `scripts/keychain-set.sh`,
`scripts/keychain-check.sh`, and where the readers take their mask words from.
Then this file. This file is the whole task. If the repo contradicts it, stop
and report.

Work in a git worktree of your own, never in the main checkout.

## Why
Step 2 of decision #15's build order. Step 1 plays a finished video from
private storage. This brief is the maker: two commands that turn a teacher's
slide file and a written narration into that one video. The narration itself
is written between the two commands by a Claude session (the family's model
rule puts children's content there), by hand for now. Taking files from
Classroom and running all of this from the evening check is step 3, not here.

## Rules that do not bend
- The voice key comes only from the Keychain at run time (service as in
  `run-local.sh`, item `GEMINI_API_KEY`). Never print it, never write it to a
  file or a log. It is not in the Keychain yet: do not ask for it, do not
  create one, do not make a real voice call. Acceptance with the real voice is
  the advisor's step after the operator has put the key there.
- The only thing that leaves the Mac is the narration text of one part and the
  style note, to the voice service. No pictures, no file names, no learner
  ids, no lesson keys.
- No real names, lesson texts, slides, pictures or recordings in the repo, the
  tests or the commits. Test data is made up.
- Nothing changes for the scheduled runs, the launchd jobs, the installer, the
  readers, the plan builder, the mail or `media-put`.
- Do not install anything on the Mac. Do not run anything against the live
  database.
- Commit messages plain, no attribution trailers; the PR text too.

## What is on the Mac (checked 2026-12-10)
- LibreOffice 26.8.3 at `/Applications/LibreOffice.app/Contents/MacOS/soffice`.
  Headless with a throwaway profile
  (`-env:UserInstallation=file://<temp dir> --headless --convert-to pdf --outdir …`)
  it turned a 20-slide `.pptx` into a PDF in about 3 s.
- `/usr/bin/swift` with PDFKit: a short script drew the 20 PDF pages as
  1280×720 JPEGs in about 2 s. No poppler, no Ghostscript: do not depend on
  them.
- `ffmpeg` and `ffprobe` from Homebrew, Node 23.
- Known limit: a slide whose items are animated onto the same place is drawn
  with them on top of each other. Nothing to fix here; the narration's writer
  picks another slide.

## Command 1: prepare
`node sync/lesson-prepare.mjs --file <deck.pptx|.ppt|.odp|.pdf> --out <dir>`
(no secret needed, so no shell wrapper).

1. Check the file (exists, one of those kinds, under 100 MB) and that `<dir>`
   is empty or absent.
2. Not a PDF: convert to PDF with LibreOffice as above. The path comes from
   env `SOFFICE` or the default above; the profile is a fresh temp directory,
   removed afterwards; give up after 120 s with a plain message. A missing
   LibreOffice is exit 78 with one line saying what to install.
3. PDF to `slide01.jpg`, `slide02.jpg`, … 1280 px wide, and each page's text,
   with one small Swift file kept in the repo (PDFKit: draw the page on white,
   `page.string` for the text) run through `/usr/bin/swift`. At most 60 pages.
4. Write `<dir>/manifest.json`:
   `{ "source_hash": "<sha256 of the given file>", "kind": "pptx", "pages": 20,
   "slides": [ { "no": 1, "image": "slide01.jpg", "text": "…" } ] }`.
   No file name of the source in it.
5. One summary line: pages, the directory.

## Command 2: build
`scripts/lesson-build.sh` (reads `GEMINI_API_KEY` from the Keychain the way
`media-put.sh` reads its two, exit 78 with the `keychain-set.sh` hint when it
is missing, then runs `sync/lesson-build.mjs`), with:

`--dir <prepared dir>` · `--narration <file.json>` · `--out <lesson.mp4>` ·
`[--voice Sola]` · `[--dry-run]`

The narration file:
`{ "parts": [ { "slide": 1, "text": "…", "pause": 0.8 } ] }` — `slide` is a
slide number from the manifest (a slide may be used more than once, slides may
be skipped), `pause` is the silence after the part in seconds (default 0.8, at
most 10; this is how the child gets time to answer aloud).

In order:
1. Check the arguments, the manifest and the narration: 1 to 24 parts, each
   text 1 to 900 characters, 8000 in all, every slide number known. Refuse a
   text that holds one of the readers' mask words (never print the word, say
   only which part). The list is the one in the evening check's local reader
   copy that `classroom/make-local.mjs` writes; match as the readers do
   (stem, case ignored, any letters after it). Env `LESSON_MASK_FILE` points
   the tests at a made-up file. A missing file or an empty list stops the
   run: the check must not pass silently.
2. Voice, one call per part: model `gemini-3.8-flash-tts`, the voice from
   `--voice`, and one fixed style note in the code: a warm primary-school
   teacher telling a lesson to a seven-year-old in Lithuanian, calm pace,
   lively intonation. Write the call from the service's current
   documentation, not from memory (`https://aistudio.google.com/docs/speech-generation`
   and `/docs/voice-design`; read 2026-12-10: one request returns a whole WAV,
   the style goes with the text as speech metadata, the key in a header).
   The voice: `--voice` takes a documented prebuilt name, a voice id
   (`voice_…`), or a display name from the service's voice library. A value
   that is neither a prebuilt name nor an id is looked up once in the
   service's voice listing by display name, case ignored: exactly one match
   is used and its id kept in `<dir>/voice/voice.json` for the next runs; no
   match or several stops the run and says so (several: with their ids).
   The default is the display name `Sola`, the voice the operator chose in
   the service's own studio; whether the listing gives it to a key is settled
   by the advisor's real-voice check, not here. `--dry-run` and the stand-in
   voice make no listing call. Up to 3 tries with a growing wait on 429 and
   5xx; any other refusal stops the run with the part number and the status.
   Keep each part's audio in
   `<dir>/voice/<sha256 of model+voice+style+text>.wav`, and use the kept
   file when it is there, so a second run asks only for what changed.
3. Put it together with `ffmpeg`: for each part its slide for the length of
   its audio plus its pause; one file, H.264 `yuv420p` 1280×720 25 fps, AAC
   mono 44.1 kHz, the index at the front (`+faststart`). Cut and pad inside
   the filter graph, not with input seeking (input seeking with a delay filter
   gave silent parts in the trial). The result must be under 50 MB or the run
   fails and says so.
4. Write `narration.txt` beside the video: the parts' texts, one blank line
   between. This is `media-put`'s `--text`.
5. One summary line: parts, length, size, how many voice calls were made and
   how many came from the kept files. The line a person needs next
   (`media-put`'s `--source-hash` value from the manifest) on a second line.

`--dry-run` does step 1 and prints what 2–4 would do (calls, characters).

For tests and for the acceptance run only: env `LESSON_VOICE_FAKE=1` makes
step 2 produce a plain tone of about one second per 15 characters instead of
calling out, and needs no key (the shell script then skips the Keychain).

## Keychain helpers
`GEMINI_API_KEY` joins `keychain-set.sh` and `keychain-check.sh` as an item
that is asked for and shown but never required by `run-local.sh`.

## SPEC and tests
- `SPEC.md`: the two commands, the two file shapes, what leaves the Mac.
- Tests with everything outside injected (the converter, the Swift step,
  `ffmpeg`, the voice call): arguments, the manifest, the narration checks
  with each refusal, the mask refusal, the voice request built as the
  documentation says, the voice looked up by display name (one match, none,
  several, the kept id), the kept files, the tries, the `ffmpeg` arguments, the
  summary lines, that the key and nothing but the part's text and the style
  note are in the outgoing request, and that the key is in no printed line.

## Acceptance (put the output in the PR)
- The test run: the count, and that the two old red tests in
  `test/pipeline.test.mjs` are the only failures.
- One real run on this Mac with made-up material: a three-page deck you make
  yourself (any way that needs no install), `lesson-prepare` on it, a made-up
  narration of four parts with one 4 s pause, `lesson-build` with
  `LESSON_VOICE_FAKE=1`. Show the two summary lines, the manifest without the
  texts, and from `ffprobe`: the length, the two streams, and that the index
  is at the front. Delete the made-up files afterwards.
- `--dry-run` output for the same narration.

## Out of scope
Writing the narration; taking files from Classroom; calling any of this from
the evening check or from launchd; calling `media-put`; H's introductions with
questions; switching a recording off; deleting old recordings; an install on
the Mac; a real voice call.
