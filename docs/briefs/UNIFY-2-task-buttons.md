# UNIFY-2-task-buttons — a way back to the day, and „Padariau“ always there

Brief date: 2026-12-15 · fixes D and C of `UNIFY-0-trainer-into-plan` · Repo:
**nmpp-trainer**, branch `unify-2-task-buttons`, cut from the branch
`unify-1-trainer-link` (not from master); the PR's base is that branch ·
Executor: Opus · Size: S · Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #8 in `docs/decisions.md`,
`docs/briefs/UNIFY-0-trainer-into-plan.md` (fixes C and D),
`docs/briefs/UNIFY-1-trainer-link.md`, `SPEC.md` §14.5, and in
`planas/plan-core.js` and `planas/plan.js`: `taskView`, `markOpened`,
`actButton`, `taskScreen`, `go`, the `#dots` row and the stars screen. The
brief files are on `origin/master`; read them with
`git show origin/master:<path>` if your branch does not hold them. Then this
file. This file is the whole task. If the repo contradicts it, stop and
report.

Work in a git worktree of your own, never in the main checkout.

## Why
Two things the operator saw on H's screens:
- On a task's screen there is no visible way back to the day. The row of dots
  at the top goes back, but it does not read as a button.
- „Padariau“ / „Įkėliau“ appears only after the main button or the title was
  pressed on this visit. The children often open the lesson's other links
  instead, so the button never shows; they open Classroom only to get it.

## Rules that do not bend
- The page only. No database change, no change to the trainer, to the stars
  or to which steps a press ticks (`stepsToTick` stays as `UNIFY-1` left it).
- A trainer stop stays exactly as `UNIFY-1` made it: no „Padariau“.
- No real names or lesson texts in the repo; mock data made up.
- Never edit `docs/BRIEF.md` or `docs/decisions.md`. Never commit
  `.claude/launch.json`. Do not publish, do not touch any database.
- Commit messages plain, no attribution trailers; the PR text too.

## Part 1 — the way back (fix D)
- Every task screen and the stars screen show a link „← Šiandienos planas“
  at the top left, above the task's first line. It goes to the day's path
  (what a press on the dots does today). A real control: reachable by
  keyboard, a touch target of at least 44 px in height, visible in both
  children's themes.
- The dots stay as the progress row and keep working.
- The recordings list screen is left as it is; `UNIFY-4` removes it.

## Part 2 — the buttons (fix C)
For a lesson, a hand-in and an Eduka task (never a trainer task):
- Before any of the task's links was opened on this visit: the main button
  is the one that opens the main link, as now („Atidaryti pamoką“,
  „Atidaryti Classroom“, „Pradėti“); the second button, in the quiet style,
  is „Padariau“ (hand-in: „Įkėliau“).
- Opening **any** link of the task counts as opened: the main button, the
  title, or one of the small link buttons.
- After that: the main button is „Padariau“ / „Įkėliau“, and „Atidaryti dar
  kartą“ stays as the quiet link it is today.
- A task with no link: „Padariau“ at once, as now.
- „Ne šiandien“ (hand-ins only, as now) is no longer a button beside the
  main one: it is a small text link under the buttons, in the style of
  „Atidaryti dar kartą“. It does what it does today.
- The guard against a second tap landing on a new button (`S.holdUntil`)
  keeps covering the new second button.

## Part 3 — mock and SPEC
- The mock needs nothing new if its tasks already cover a lesson with two
  links, a hand-in, an Eduka task and a task with no link; add what is
  missing.
- `SPEC.md` §14.5: the way back; the buttons of each task kind before and
  after a link was opened; „Ne šiandien“ as a link.

## Tests
`node --test tests/*.test.js` stays green. New or changed tests for
`taskView`: each task kind opened and not opened, with and without links;
the trainer task unchanged; a hand-in's „Ne šiandien“.

## Acceptance (put the output in the PR)
- The test run's count.
- With mock data in a local preview of the worktree, for H and for L: a
  lesson's screen before and after one of its small links was opened; a
  hand-in's screen; the way back pressed from a task and from the stars
  screen (text of the page or screenshots).
- **Trade-off, said in the PR:** a child can now press „Padariau“ without
  opening anything. A parent confirms child steps, and a reader confirms or
  hands back hand-ins and Eduka tasks.

## Out of scope
Old work and the end screen (`UNIFY-3`); recordings (`UNIFY-4`); a
„Ne šiandien“ for lessons; any new wording beyond the link above.
