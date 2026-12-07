# PATH-lesson-number — the lesson number in the day's path

Brief date: 2026-12-07 · decision #14 (eighth amendment) · Repo:
**nmpp-trainer**, branch `path-lesson-number` · Executor: Opus · Size: XS ·
Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #14 with all its amendments in
`docs/decisions.md` (the eighth is this task), `SPEC.md` §14,
`planas/plan-core.js` (`lessonHeading`, `taskName`, `mockDay`),
`planas/plan.js` (`planScreen`), the `.dlab` rules in the page's stylesheet
and `tests/plan.test.js`. Then this file. This file is the whole task. If
the repo contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
The day's path names each stop by subject (bold line) and lesson title
(second line). After maths went into lesson order (seventh amendment) a
parent could not tell lesson 61 from lesson 72 on the path; the number is
shown only on the task screen („Matematika · 61 pamoka · apie 30 min“).

## Rules that do not bend
- The site and the repo are public. Children are `h` and `l` only. No names
  of people, schools or places anywhere.
- No server change, nothing under `supabase/`, no new request, nothing in
  the parents' view, no change of the task screen or the end screen.
- Only `planas/plan-core.js`, `planas/plan.js`, the page's stylesheet (only
  if the fit check below needs it), `SPEC.md` and `tests/plan.test.js` may
  change.
- Never commit `.claude/launch.json`.
- Commit messages plain, no attribution trailers; the PR text too.

## What to build
1. `planas/plan-core.js`: a function `pathName(lesson)`, exported with the
   others: `taskName(lesson)` and, when `lessonHeading(lesson).number` is not
   empty, ` · ` and that number. So „Matematika · 61 pamoka“, „KBL treniruotė
   · Matematika“ (no number), „Šachmatai · 3 skyrius“ (a number given as
   text stays as given).
2. `planas/plan.js`, `planScreen`: the bold line of a stop uses `pathName`
   in place of `taskName`. The second line („Iš anksčiau · “ and the title,
   „ne šiandien“) stays as it is. The end screen's list keeps `taskName`.
3. Fit: the number is never cut off and a stop never runs into the next
   one. Check both children (`?who=h`, `?who=l`, the larger type) at 375 px
   wide, on a tablet and on a desktop width, with the longest subject name
   the page knows and a three-digit number. If the bold line does not fit
   at 375 px, change only what is needed in the `.dlab` rules (for example
   let the bold line shrink a step on narrow screens); say in the PR what
   was changed and why. If it fits as it is, change no CSS.
4. `SPEC.md` §14: the sentence on the path's stops names the number.
5. Tests in `tests/plan.test.js` for `pathName`: a lesson with a number, a
   lesson without, a number given as text, a trainer card, an unknown
   subject („Kita“), `null`/missing lesson.

## Acceptance (put the output in the PR)
- `node --test tests/*.test.js`: all pass; the count before and after.
- `git diff --stat`: only the allowed files.
- Screenshots or a plain description of the path from a local preview with
  `?mock=` data: `who=h` and `who=l` at 375 px and at desktop width, a stop
  with a number and one without.

## Out of scope
The builder, the task screen, the end screen, the parents' view, the order
of the stops, any other text.
