# SKIP-1 — „Ne šiandien“ on the other subjects, never on the main three

Brief date: 2026-12-21 · decision #16, second amendment · Repo: **nmpp-trainer**,
branch `skip-1-not-today` · Executor: Opus · Size: S · Stop at PR-open.

Read first: decision #16 with both amendments, decision #14's fourth and sixth
amendments (what „Ne šiandien“ does), SPEC §14.5 (the task screen, the path, the
end screen), `planas/plan-core.js` (`taskView`, `MAIN_SUBJECTS`, `taskStates`,
`mockLessons`), `planas/plan.js` (where `v.skip` is drawn), `tests/plan.test.js`.
This file is the whole task; if the repo contradicts it, stop and report.

## The rule
Today „Ne šiandien“ stands only under a hand-in. The operator wants it back so a
child can put a lesson off, but never in Lithuanian, maths or English.

`taskView(task, dayIso, opened).skip` is `{act: "skip", text: "Ne šiandien"}` when:
1. the task's subject is **not** one of `MAIN_SUBJECTS` and the task is not a
   trainer task: a lesson, an Eduka task and a hand-in alike, of the day or old;
2. or the task is an **old** hand-in (`task.old`) of any subject, as today, so
   the queue of old work still moves on (decision #14, sixth amendment).

Otherwise it is `null`. So a day's own or returned task in `lietuviu`,
`matematika` or `anglu` has no „Ne šiandien“, a hand-in included (this takes the
link away from a main subject's hand-in of the day), and a trainer task never
has one. A subject that is missing or unknown counts as not main.

Nothing else changes. The link stays the small text link under the buttons,
before and after a link was opened. What it does stays as it is: the day's own
task is put off for the visit, an old one for the day on the device; the path
shows the stop as „ne šiandien“, the end screen says „Beveik viskas.“ with
„Daryti dabar“. No database change, no change to the stars or the day's ten,
nothing on the parents' view.

## Where
- `planas/plan-core.js`: the rule as one small pure function used by `taskView`.
- `planas/plan.js`: only if the link is not already drawn for every kind.
- `tests/plan.test.js`: a lesson, an Eduka task and a hand-in of a subject that
  is not main (with the link); the same three in each main subject (without);
  a trainer task (without); an old hand-in of a main subject (with); an old
  lesson of a main subject (without); a missing subject (with). Correct the
  existing test of the Lithuanian hand-in of the day.
- `SPEC.md` §14.5: the sentences about „Ne šiandien“ on a task.
- The `?mock=` day already has a lesson of `gamta`: it must show the link, the
  maths lesson and the Lithuanian hand-in must not.

## Acceptance (in the PR)
`node --test tests/*.test.js`; `?mock=` in a browser at 1440×900 and 390×844 for
`h` and `l`: the `gamta` lesson with the link, a maths lesson without it, the
link pressed and the path and end screen after it; no sideways scroll, no
console error, the link reachable by keyboard; screenshots of those screens.
