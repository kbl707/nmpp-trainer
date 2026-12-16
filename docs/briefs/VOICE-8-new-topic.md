# VOICE-8-new-topic — the commands for an explanation of a new topic with voice

Brief date: 2026-12-16 · decisions #15 (case 2, step 4) and #17 · Repo:
**school-sync** (private), branch `voice-8-new-topic` · Executor: Opus ·
Size: M · Stop at PR-open.

Read first, in nmpp-trainer: `docs/BRIEF.md`, decisions #8, #15, #17, briefs
`VOICE-3-lesson-maker`, `VOICE-5-lesson-queue`, `VOICE-6-whole-content`. In
school-sync: `SPEC.md` on lessons with voice, `sync/lesson-*.mjs`,
`sync/lib/lesson.mjs`, `sync/lib/lesson-queue.mjs`, `sync/media-put.mjs` and
their tests. This file is the whole task; if the repo contradicts it, stop and
report. Work in a git worktree of your own.

## Why
Every recording so far retells a teacher's slides, in practice religion. New
maths topics come with textbook and workbook pages only, and nobody explains
them. The nightly Claude session will write a short explanation (our own
content for the topic); these commands find the lesson, draw its picture cards
and make and put the video. The session's instructions are the advisor's work.

## 1. The queue gives introductions too
`lesson-queue` gets `--kind narration|intro`, default `narration` (today's
behaviour). With `intro` a lesson qualifies when
- its subject is maths or Lithuanian, its lane is `today` or `later`, it has an
  open step, its day is in the same range as now;
- no link of it looks like an explanation: no link of kind `video`, no slide
  link, and no link of kind `doc`;
- its title is not practice or a check: none of „ar jau moku“, „aš jau moku“,
  „ką patyriau“, „pasitikrinam“, „sprendžiame uždavinius“, „kontrolin“,
  „diktant“ (case ignored; one list in one place);
- no `plan_media` row of kind `intro` for it, and no state `made`, `skipped`
  or twice `failed` for its intro.
Order: lane `today` before `later`, the soonest day, lesson order. One a child.
**Held**: an unheard recording holds back only its own kind. This changes
VOICE-6's rule as decision #17 proposes. The item's state key must tell an
intro from a narration of the same lesson; old state files keep working.
The printed item also carries the lesson's links of kind `pdf` (label and
address) so the session can look at which exercises follow.

## 2. Cards instead of slides
`node sync/lesson-cards.mjs --item <id> --from <cards.json>` (no secret): draws
3 to 10 cards, 1280×720 JPEG, into `work/<item>/prepared` with a
`manifest.json` as `lesson-prepare` makes, state `taken`. A card:
`{ "title", "lines": [1..5 short texts], "big": "one large expression",
"svg": "optional drawing" }`. Drawn with the browser engine the repo already
has (Playwright), no network, scripts off, its own local font stack that has
Lithuanian letters, large type (a child of seven reads it on a tablet), text
dark on light. A line that does not fit is an error that names the card. The
SVG passes a strict allow list (shapes, path, text, g; no script, no link, no
style, no outside address), 8 KB at most.

## 3. Build and finish
`lesson-build` and `lesson-finish` take an intro: every card has at least one
part; `left_out` must be empty; whole-content checks of slides do not apply;
1 to 5 minutes in all, 25 parts at most. `lesson-finish --kind intro` puts the
row with kind `intro`. Dry run as now. Mask words are checked on the cards'
text as well as on the narration, title and reason.

## SPEC, tests, acceptance (output in the PR)
SPEC describes the new kind and that it is our content, not the teacher's.
Tests with everything outside injected, as in VOICE-5: each queue rule, held
per kind, old state files, the card limits, the SVG allow list, finish with
kind `intro`. One real drawing on this Mac with five made-up cards (one with a
drawing): attach nothing to the PR that is not made up, describe what you saw,
and check all Lithuanian letters (ą č ę ė į š ų ū ž „“) by eye. Use the
stand-in voice. Make no real voice call, read no Keychain, write nothing to
the database or storage, install nothing.
