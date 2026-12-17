# TEST-1 — test mode in the trainer

Brief date: 2026-12-17 · decision #19 · Repo: **nmpp-trainer**, branch
`test-1-test-mode` · Executor: Opus · Size: M · Stop at PR-open.

Read first: decisions #6, #8, #19, SPEC §5, §5.1, §5.3, §7, §7.3, §7.4, `app.js`,
`games.js`, `tests/games.test.js`. This file is the whole task; if the repo
contradicts it, stop and report. Built in parallel: TEST-2 (`planas/`,
`supabase/`). Do not touch those.

## Rules that do not bend
- Public repo: only `h`/`l`, made-up content, no names, places or time zones. No
  attribution lines. No database writes and no live site: every check runs on a
  local server with every Supabase request answered by the test script.
- A set without `test_start` behaves exactly as today, for both children.
- Text goes in as text, never as HTML. No new dependency, no inline script.

## Which set is a test
Its first item is
`{"id","type":"test_start","prompt":"<title>","data":{"minutes":60,"text":"<a few lines>"}}`.
No column, no migration. Every scored item has `"points": 1 | 2` (missing or
other = 1). Types used: `number_input`, `choice`, `compare`, `match`; `passage`
items are no screen of their own. Any other type in a test is left out, with a
`console.warn`. `steps` are used at the end only; `again` and `hint` never.

## What the child sees
1. **Start**: title, the text, „20 užduočių · 30 taškų · 60 minučių“ (counted
   from the items, right Lithuanian number forms), button „Pradėti testą“. The
   time starts there.
2. **A task a screen**: „3 užduotis · 2 taškai“, the picture, the prompt, the
   answer field. With `passage_ref` the text stands beside the task on a wide
   screen and above it on a narrow one, found anywhere in the set. „Atgal“ and
   „Toliau“. An answer may be left empty, and changed until the end: going back
   shows what was given. Nothing says right or wrong: no praise, sound, stars,
   think-lock or retry line. A number field takes what `Number()` takes as today;
   a choice can be changed; a match can be undone.
3. **The row of numbers** 1…n above the task: the present one, answered ones and
   empty ones differ by more than colour; a press goes there. On a narrow screen
   it wraps; targets at least 40 px.
4. **Time left** „Liko 43 min“, whole minutes, calm; in the last 5 minutes
   „Liko 5 min“ in bold, no flashing. Only time with the page open counts:
   elapsed time is saved with the answers every 5 s and at every answer; a
   reload goes on at the same task with the same time left. At 0 the test ends
   by itself with „Laikas baigėsi“.
5. **End**: „Baigti testą“ after the last task and beside the numbers; it first
   says how many are empty („Dar 3 užduotys be atsakymo“) with „Grįžti“ and
   „Baigti“.
6. **Result**: after saving (the same save, retry and unsaved-row path as
   today), chest and stars as today. Then „21 iš 30 taškų“, a list of the tasks
   with ✓ or „dar pasimokysim“ and points; a press opens the task: prompt,
   picture, „Tavo atsakymas“, „Teisingas atsakymas“, steps. The music link and
   the remaining-sets buttons stay.

## What is saved
One `results` row as today; `answers` in the items' order, one per scored item:
`{item_id, answer, correct, seconds, attempts: 1, points, max_points, stars}`.
`answer` has the same shape as in a normal set; empty = `null` with
`correct: false` and `skipped: true`. `points` = `max_points` when right, else 0.
`stars` = `points`. `seconds` = time spent on the task over all visits.
`duration_seconds` = the time with the page open. Right or wrong by the same
rules as the normal types (share the code, do not copy it). An unfinished test
of an earlier day is flushed as interrupted like any set, with the same shape.

## How
The pure parts (is it a test, counting, scoring, time left, the row) in
`games.js` with tests; the screens in a new `test-mode.js` (or in `app.js` if
that is clearly simpler), added to both pages, the workflow's `node --check` list
and the version stamp as the other files are. SPEC: a new §5.9 (the item and
`points`) and §7.5 (the mode).

## Acceptance (in the PR)
- `node --test tests/*.test.js` with new tests.
- A browser run (Playwright from `../school-sync/package.json`) on a made-up
  test of 8 tasks with a passage, a picture and every type: 1440×900 and 390×844,
  no sideways scroll, no console error; go back and change an answer; reload in
  the middle; time running out; an empty answer; the saved row printed; a normal
  set before and after gives the same row and screens as on master.
- Screenshots of start, task with picture, task with text, end question, result
  and an opened solution.
