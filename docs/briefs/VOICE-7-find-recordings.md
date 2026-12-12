# VOICE-7-find-recordings — a recording is easy to find, for the child and for the parents

Brief date: 2026-12-12 · decision #15 · Repo: **nmpp-trainer**, branch
`voice-7-find-recordings` · Executor: Opus · Size: S–M · Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #15 with its amendments and
decision #8 in `docs/decisions.md`, the briefs `VOICE-1-listen-button` and
`VOICE-4-switch-off`, `SPEC.md` §14, and in `planas/plan-core.js` and
`planas/plan.js` everything with "media", "listen" or "player" in its name,
`renderDay` and `renderParents`. Then this file. This file is the whole
task. If the repo contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
Four recordings have been in the children's plans since 2026-12-10 and none
has been heard. The reason is where they are: „▶ Klausyk pamoką“ stands only
on the task screen of its own lesson, and the four lessons are old work
(lane `later`), which a child reaches only when the day's path happens to
offer that lesson. The parents' view shows a recording's line, its text and
the switch, and has no way to play it. The operator asked where to find the
recordings and said to build this.

No database change: `plan_media_day` already answers every recording of the
viewed day's lessons, in any lane, with its address.

## Part 1 — the child's list
- On the day's first screen (the path), when the child has at least one
  recording that is on, one quiet row stands under the path and above
  „Dar vienas senas darbas“ (where that button is shown): a headphones sign
  and „Pamokos su balsu“, and when some are unheard, their number, for
  example „Pamokos su balsu · 2 naujos“ (1 „nauja“, 2–9 „naujos“, 10 and
  more „naujų“; use the page's existing way of choosing a Lithuanian plural
  form if it has one). No row when there is none, or when `plan_media_day`
  failed.
- Its press opens a screen of its own, titled „Pamokos su balsu“: one item
  per recording that is on, unheard first, then heard; within each group in
  the server's order. An item shows the recording's title (`title`) and the
  same button as the task screen: „▶ Klausyk pamoką“ or „✓ Išklausyta ·
  klausyti dar kartą“.
- A press plays it there with the same player as the task screen (one player
  at a time; the same press starts it; „Uždaryti“; the failed line). The end
  of the recording calls `plan_media_heard` exactly as on the task screen,
  and the item moves to heard without a reload.
- A back button returns to the path and stops the player. Leaving the screen
  any other way stops it too.
- Listening here changes nothing of the day: no step is ticked, no stars
  move, the path does not change. A recording that is off is never listed.
- The task screen's own button stays as it is.

## Part 2 — the parents can play it
- In the parents' view, each recording's row gets a third quiet button,
  „▶ Klausyti“, before „Tekstas“. Its press opens a player under that row
  and starts it; a second press on the same row starts it again; opening
  another row's player closes the first. „Uždaryti“ closes it.
- A recording that is off can be played here too (that is how a parent
  decides whether to switch it on).
- Playing in the parents' view **never** calls `plan_media_heard`: „heard“
  means the child heard it. Make this hard to break: the parents' player has
  no path to that call.
- The player stops when the parents' view is left or re-rendered for another
  reason than its own press, without throwing.

## Part 3 — mock and SPEC
- The mock has at least two made-up recordings for a learner, one of them on
  a `later` lesson and one already heard, so both parts can be seen with
  `?mock=1`.
- `SPEC.md` §14 says where a recording can be played and that the parents'
  listening does not count as heard.

## Not in this brief
- Any change to the database, to school-sync, to the nightly task or to how
  recordings are made.
- A new look for the day's screen beyond the one row.
- Showing recordings of lessons that are no longer in the day's plan.

## Rules that always hold
- Decision #8: the children are H and L only; no names of people, schools or
  teachers; no real lesson texts, titles or recordings in the repo; mock data
  made up.
- All page text is Lithuanian, in the page's existing tone and components;
  no new colours or fonts.
- Signed addresses are never logged or stored outside the page's state.
- Never commit `.claude/launch.json`. Never edit `docs/BRIEF.md` or
  `docs/decisions.md`. Commits and the PR: plain messages, no attribution
  trailers.

## Acceptance (in the PR body)
- `node --test` with the count, CI green.
- Tests for the pure parts: the row's text for 0, 1, 2 and 10 unheard and
  for none at all; the list's order; off recordings left out; that the
  parents' play path cannot reach `plan_media_heard`.
- With mock data in a local preview of the worktree (text of the page or
  screenshots): the row on the path with its number; the list screen with an
  unheard and a heard item; after a recording ends, the item heard and the
  number one less; the parents' row with „▶ Klausyti“ and its player open,
  also for a recording that is off; no error in the console.
- Say plainly what you could not check (sound, a real device).
