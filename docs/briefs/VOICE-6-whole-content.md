# VOICE-6-whole-content — the teacher's content whole; one unheard recording at a time

Brief date: 2026-12-11 · decision #15 (fourth amendment) · Repo:
**school-sync** (private), branch `voice-6-whole-content` · Executor: Opus ·
Size: S–M · Stop at PR-open.

Start by reading, in nmpp-trainer: `docs/BRIEF.md`, decision #15 with its
four amendments and decision #8 in `docs/decisions.md`, and the briefs
`VOICE-3-lesson-maker` and `VOICE-5-lesson-queue`. In school-sync: `SPEC.md`
§3.5 and what VOICE-5 added to it, `sync/lib/lesson.mjs`,
`sync/lesson-build.mjs`, `sync/lib/lesson-queue.mjs`, `sync/lesson-queue.mjs`,
`sync/lesson-finish.mjs`, `sync/media-put.mjs`, `sync/lib/media.mjs`,
`test/lesson.test.mjs`, `test/lesson-queue.test.mjs`. Then this file. This
file is the whole task. If the repo contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
After the first run of the chain by hand the operator set two rules
(decision #15, fourth amendment):

1. **The teacher's content stays whole.** A narration adds nothing to the
   teacher's slides and takes nothing away from them. In the first run the
   advisor used 23 of a 48-slide lesson and left out slides it judged too
   heavy for the child. That is not allowed again. Wording may be made
   simpler for the child's age; the content may not be chosen.
2. **One unheard recording at a time.** No new recording is made for a child
   who still has one they have not heard. In the first run three were made
   at once before anyone had heard the first.

Both rules are also written into the nightly task's instructions (the
advisor's job, not this brief). This brief makes the code hold them, so they
do not depend on the writer remembering.

## Part 1 — room for a whole lesson (`sync/lib/lesson.mjs`)
- `MAX_PARTS` 24 → 80. `MAX_ALL_CHARS` 8000 → 24000. `MAX_PART_CHARS` stays
  900. Update every text, usage line, SPEC line and test that names the old
  numbers.
- Nothing else in `lesson-build` changes. If a made video is at or over
  `media-put`'s 50 MB limit, `lesson-finish` already fails in the put step
  with that reason; keep that, and make sure a test covers it (the item
  becomes `failed` with a reason starting `put:`).

## Part 2 — every slide accounted for (`lesson-finish`)
`narration.json` gains one more top-level key beside `parts`:

```json
{ "parts": [ … ],
  "left_out": [ { "slide": 27, "why": "task" }, { "slide": 47, "why": "blank" } ] }
```

- `why` is one of exactly: `task` (a slide that only sets or shows a workbook
  or other exercise, its answers included), `sources` (a list of sources or
  links, a QR code), `blank` (no text and no picture that carries content),
  `repeat` (says again, word for word or nearly, what a narrated slide
  already says — for example the closing copy of the opening outline),
  `misdrawn` (the picture came out unreadable; the slide's text is still
  narrated on a neighbouring slide's part, so no content is lost).
  There is no value for "too hard", "too long" or "not suitable": a slide
  with content is narrated.
- `lesson-build` ignores `left_out` (it must not fail on the new key; add a
  test) and treats the file otherwise as today.
- `lesson-finish`, before step 1 (so before any voice call), reads
  `prepared/manifest.json` and `narration.json` and checks:
  - every slide number 1…`pages` of the manifest is either the `slide` of at
    least one part or listed once in `left_out`;
  - no slide is in both; no number outside 1…`pages`; no duplicate in
    `left_out`; every `why` is one of the five;
  - `left_out` missing counts as an empty list.
  A failure is a refusal like the other refusals before any step: exit 2,
  nothing changed, the state stays `taken`, the message names the slide
  numbers and what is wrong with each (for example
  `slides 16, 17, 18 are neither narrated nor in left_out`). It is not a
  failed try: the task corrects the file and runs again.
- `--dry-run` runs the same check first.
- On success the summary line gains the count, for example
  `… · voice calls 23 · slides 40 of 48, left out 8 (task 5, sources 2, blank 1)`.
- The check is plain code in `sync/lib/lesson-queue.mjs` (or a small module
  beside it), tested directly: all covered; one missing; one in both; a
  number out of range; a duplicate; an unknown `why`; `left_out` absent.

The check cannot know whether a slide marked `task` really is one. That
stays with the writer and the parents' view; the reason text the task passes
to `--reason` will say which slides were left out and why. Do not try to
guess it from the slide's text.

## Part 3 — one unheard recording at a time (`lesson-queue`)
- The queue reads from `plan_media`, beside what it reads today, `heard_at`,
  `off` and `url_expires` of the rows of kind `narration`.
- A learner **is held** when they have at least one row of kind `narration`
  with `heard_at` null, `off` false and `url_expires` in the future (against
  the injected `now`). A held learner gets no item, whatever else qualifies.
  A recording the parents switched off does not hold; an expired one does
  not hold.
- A learner who is not held gets **at most one** item per run: their first
  in today's order. (After it is made they are held until it is heard.)
- `--limit` keeps its meaning as the cap on the whole list; its default
  becomes 2 (one for each learner) and its range stays as it is.
- `left` counts the lessons that qualify by the old rules but were not
  given: because of the limit, because the learner is held, or because the
  learner already has their one item.
- The stdout document gains `"held": ["h"]` — the learners held, in the
  order l, h; an empty list when none. The stderr count line says it too,
  for example `lesson-queue: 1 queued, 3 more would qualify, held: h (…)`.
- Items already `taken` or `queued` for a held learner are not given again
  while the learner is held; their state is left as it is.
- `selectQueue` stays plain code: same rows, same `now` → same queue. Tests:
  one learner held and the other not; a switched-off unheard row does not
  hold; an expired one does not hold; a heard one does not hold; two
  qualifying lessons of one free learner give one item and `left` 1; limit 1
  with two free learners; the document's `held`.

## Not in this brief
- The nightly task and its instructions.
- Any change to the plan page, the database, `media-put`, `lesson-prepare`
  or `lesson-take`.
- Looking at whether the lesson's steps are already done.
- Remaking the recordings of the first run.

## Rules that always hold
- Decision #8: no names of people, schools or teachers and no surname in the
  repo, in tests, in commit messages or in the PR. Made-up material in tests.
- The readers' mask words are never printed or committed. The Keychain is
  never read by you; no secret in any output.
- No real database, storage or voice call in tests or in your acceptance
  run. `LESSON_HOME` in a temp folder.
- The two red tests in `test/pipeline.test.mjs` are known and not yours.
- Commits and the PR: plain messages, no attribution trailers. Do not edit
  nmpp-trainer's `docs/BRIEF.md` or `docs/decisions.md`.

## Acceptance (in the PR body)
1. `TZ=Europe/Vilnius node --test test/*.test.mjs`: the counts, and that the
   only failures are the two known ones.
2. With made-up material in a temp `LESSON_HOME`: a taken item whose
   `narration.json` leaves two slides unaccounted for — the refusal line and
   the unchanged state; the same after adding them to `left_out` — a dry run
   that passes and prints the coverage.
3. The queue against a fake database: two learners with qualifying lessons,
   one of them holding an unheard recording — the stdout document and the
   stderr line.
4. A list of every existing file changed and why.

PR title: `VOICE-6: the teacher's content whole; one unheard recording at a time`.
Stop at PR-open. Do not merge.
