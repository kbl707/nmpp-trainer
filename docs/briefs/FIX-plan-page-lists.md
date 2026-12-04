# FIX-plan-page-lists — the parents' approval list and the names of the stops

Brief date: 2026-12-04 · decision #14 (third amendment of 2026-12-04) ·
Repo: **nmpp-trainer**, branch `fix-plan-page-lists` · Executor: Opus, effort
high · Size: S · Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #14 with its amendments in
`docs/decisions.md`, `docs/briefs/PLAN-3-page.md` (the page as it was ordered),
SPEC §14, `planas/` (all four files), `tests/plan.test.js`, then this file.
This file is the whole task. If the repo contradicts it, stop and report.

## Why
The redesigned page went live on 2026-12-04. Looked at with the first real day,
two things are wrong for the people who use it. The operator's answer:
"Yes, fix both".
1. **The parents' list „Laukia patvirtinimo“ is as long as the old page.** For
   one child it showed every open workbook and Eduka step of all 21 cards of
   the day, 17 of them postponed work the child has not been offered yet.
2. **Stops cannot be told apart.** One child had two stops both named
   „Treniruotė“ (one is maths, 5 minutes; the other reading, 10 minutes). A
   closed stop shows only the subject and the minutes, so two stops of one
   subject, or a lesson and a hand-in, look the same.

## Rules that do not bend
- Public repo and site: learners are `h` and `l`; no names of people, schools,
  teachers or places, no time zones, in code, tests, fixtures, screenshots or
  the PR text.
- Page files and tests only: `planas/`, `tests/plan.test.js`, SPEC §14. No SQL,
  no migration, no change to what the page sends or reads. Do not touch
  `app.js`, `games.js`, `h/`, `l/`, `docs/BRIEF.md`, `docs/decisions.md`,
  `.claude/launch.json`, or anything in school-sync.
- Codes and tokens: nothing new is held or sent; the parent code field behaves
  as now. The Content-Security-Policy stays as it is.
- No merge. Do not use the live database; the mock modes are enough.

## What changes
**1. „Laukia patvirtinimo“ in the „Tėvams“ panel.** Three groups, in this
order; a group with no row is left out:
- every `ticked` step whose `confirm` is `child` or `parent`, from any lesson
  of the day, whatever its lane: selected, as now. These are what the child
  says is done;
- the open `parent` steps of the `today` lane lessons: not selected, as now;
- the open `parent` steps of the `later` and `parent` lane lessons: folded
  under one line „Iš ankstesnių dienų (n)“ (a `details` element, closed when
  the panel opens), not selected, each still selectable when unfolded.
The code field, „Patvirtinti pažymėtus“, the messages and what is sent to
`plan_approve` do not change. A row selected inside the folded group stays
selected when the group is folded again, and the count on the button's side
(if any is shown) counts it. When nothing at all waits, the text that is shown
now stays.

**2. Names.**
- A trainer stop is named „Treniruotė · {subject's name}“ („Treniruotė ·
  Matematika“), in the open stop, in the closed line and in the path marker's
  label for screen readers.
- A closed stop's line shows, after the stop's name, what is in it: the lesson
  number and the title of its first lesson („12 pamoka · Nykštuko kepurė“), and
  „+ n“ when the stop holds more lessons; for a card without a lesson number
  its title alone. One line, cut with „…“ in CSS when it does not fit; the
  minutes stay at the right edge. At 360 px the line must not grow beyond one
  line or push the minutes out.
- The postponed cards of the second screen already show a title; a trainer
  card there gets the same name as its stop.

`&mock=1` must show both: the made-up day gets a second trainer card of another
subject, and at least one `later` lesson with an open `parent` step.

SPEC §14 follows the code.

## Tracer bullet first
The pure part in `plan-core.js` (the three groups from the lessons; a stop's
name and its closed line) with tests, before any page change.

## Acceptance (paste in the PR)
1. `node --test tests/*.test.js` output. New tests: the three groups (a ticked
   step of a `later` lesson is in the first; an open `parent` step of a `later`
   lesson is only in the folded one; an `auto` step is in none); a trainer
   stop's name; the closed line for one lesson, several lessons, a card with
   no number.
2. Screenshots from the mock, for `h` at 1280 × 800 and `l` at 768 × 1024: the
   day at its start with closed stops; the parents' panel with the group
   folded and unfolded. Plus `h` at 360 wide: the closed stops.
3. Every Lithuanian string that is new or changed.
4. That nothing a code or a token touches changed (one line, with how you
   checked).

## Not in this brief
The order of the stops on the page, the builder, lesson links, the SQL, sizes
of the header controls, anything else noticed on the way: list it in the PR,
change nothing.
