# UNIFY-4-recording-in-lesson — a recording lives in its lesson

Brief date: 2026-12-15 · fix B of `UNIFY-0-trainer-into-plan` · Repo:
**nmpp-trainer**, branch `unify-4-recording-in-lesson`, cut from the branch
`unify-3-old-work-bonus` (not from master); the PR's base is that branch ·
Executor: Opus · Size: S · Stop at PR-open.

Built on the advisor's proposal at the operator's word of 2026-12-15 (build
every part to an open PR; he tests and merges). The operator decides on the
proposal by merging or not.

Start by reading `docs/BRIEF.md`, decisions #8 and #15 with its amendments
in `docs/decisions.md`, `docs/briefs/UNIFY-0-trainer-into-plan.md` (fix B),
`docs/briefs/VOICE-7-find-recordings.md`, `docs/briefs/UNIFY-3-old-work-bonus.md`,
`SPEC.md` §14.5, and in `planas/plan-core.js` and `planas/plan.js`
everything with "media" or "voice" in its name, `dayTasks`, `stopInfo` and
the path. The brief files are on `origin/master`; read them with
`git show origin/master:<path>` if your branch does not hold them. Then this
file. This file is the whole task. If the repo contradicts it, stop and
report.

Work in a git worktree of your own, never in the main checkout.

## Why
`VOICE-7` added a row „🎧 Pamokos su balsu“ under the path and a list screen
behind it, because the first recordings belonged to old lessons a child could
not reach. The operator asks why a separate list exists: a recording belongs
in its lesson. The list also shows recordings already heard.

## Rules that do not bend
- The page only. No database change. Do not publish, do not touch any
  database.
- The parents' view keeps everything it has: each recording's line,
  „▶ Klausyti“, „Tekstas“, „Išjungti“ / „Įjungti“. A parent's listening
  never counts as heard.
- The player on a lesson's own screen („▶ Klausyk pamoką“, „✓ Išklausyta ·
  klausyti dar kartą“) works as now. A recording that is switched off or
  whose address has expired is not offered and brings no lesson onto the
  path.
- `UNIFY-3`'s rules for old work stay, with the one exception below.
- No real names, lesson texts or recordings in the repo; mock data made up.
- Never edit `docs/BRIEF.md` or `docs/decisions.md`. Never commit
  `.claude/launch.json`.
- Commit messages plain, no attribution trailers; the PR text too.

## Part 1 — the row and the list go
On the child's page: no „Pamokos su balsu“ row (day screen and end screen),
no list screen, no way to reach one (the stars screen's way back included).
Core functions and tests that served only them are removed.

## Part 2 — a lesson with an unheard recording is never hidden
- An old (`later`) lesson that is not done and has a recording the child has
  not heard is on the day's path as a normal stop: after the day's own
  tasks, before „+10 ⭐ už visą dieną“, without a press of „Dar vienas senas
  darbas“ and not counted among those places. It keeps its „Iš anksčiau“
  mark.
- If its recording is heard on this day (the device's date) and the lesson
  is still not done, the stop stays on the path for the rest of the day. On
  a later day it is old work like any other.
- On the path, a stop whose lesson has an unheard recording shows 🎧 before
  its second line (today's lessons too), hidden from screen readers and
  replaced there by the words „su įrašu“.
- The server's ten does not wait for this stop (it is not the day's own
  work); the end screen does, as for any stop on the path.

## Part 3 — mock and SPEC
- Mock: one old lesson with an unheard recording, one of today's lessons
  with a recording, one old lesson whose recording is heard.
- `SPEC.md` §14.5: the row and the list are gone; the rule of part 2.

## Tests
`node --test tests/*.test.js` stays green. New or changed tests: `dayTasks`
with an old lesson whose recording is unheard, heard today, heard on an
earlier day, switched off, expired; that it takes no old place; its place
before the „+10 ⭐“ stop; the 🎧 mark; no list left.

## Acceptance (put the output in the PR)
- The test run's count.
- With mock data in a local preview of the worktree, for H and for L: the
  day's path with the old lesson's stop and its mark, that lesson's screen
  with the player, the path after the recording ended, the end screen
  without the row, and the parents' view with „▶ Klausyti“ (text or
  screenshots).
- **To say in the PR:** on a day with such a stop the end screen waits for
  that lesson, and a lesson has no „Ne šiandien“.

## Out of scope
Making recordings and the nightly queue (school-sync, `UNIFY-5`); the
parents' view; the player itself.
