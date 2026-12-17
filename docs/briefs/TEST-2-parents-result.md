# TEST-2 — the result of a practice test on the parents' page

Brief date: 2026-12-17 · decisions #18, #19 · Repo: **nmpp-trainer**, branch
`test-2-parents-result` · Executor: Opus · Size: S–M · Stop at PR-open.

Read first: decisions #5, #8, #14, #18, #19, brief `PROGRESS-1-overview` (its
rules hold here too), SPEC §14, `planas/`, `supabase/schema.sql` (the `plan_*`
part), `tests/plan.test.js`. This file is the whole task; if the repo contradicts
it, stop and report. Built in parallel: TEST-1 (`app.js`, `games.js`,
`styles.css`, the trainer pages). Do not touch those.

## What a finished test is
A `task_sets` row whose first item has `type: "test_start"` with a `results` row
`interrupted = false`; the first finished one counts. Its `answers`:
`{item_id, answer, correct, seconds, attempts, points, max_points, stars}` per
scored item, `skipped: true` and `answer: null` for an empty one. Items: `id`,
`type`, `prompt`, `data`, `answer`, `points`, `topic`, `steps`
(`number_input {value}`, `choice {index}` with `data.options`,
`compare {sign}`, `match {pairs}` with `data.left`/`data.right`; SPEC §5).

## 1. Database — `supabase/migrations/2026-12-18-plan-13-tests.sql`, mirrored in `schema.sql`
`plan_tests(p_token text, p_learner text) → jsonb`, granted to anon like
`plan_overview`, `{"error":"auth"}` for a bad token; else
`{"tests": [{set_id, day, subject, title, items, answers, duration_seconds, submitted_at}]}`,
newest day first, at most 8. Safe to run twice. You do not apply it: test it in
one rolled-back transaction on project `loccjeqdokzazmjgsyxj`
(`begin; …; rollback;` in one query, made-up rows on days of 2099).

## 2. The page
In the overview, for a child with at least one finished test, a card
„Bandomieji testai“ under the table of subjects (above the line to the tests):
- a row a test: date, subject, „21 iš 30 taškų“, a bar, minutes used;
- a press opens it: first **the topics** in the labels of `topics`, each with
  points got of points possible, weakest first; then **every task** in order:
  number, the prompt's beginning, ✓ or ✗ or „neatsakyta“, points, seconds; a
  press on a task shows the whole prompt, the picture (through `svg.js`, as the
  trainer does), „Atsakė“, „Teisingai“, the steps.
Without a finished test, or when the function is not in the database yet (404),
there is no card and no error. Failed otherwise: the calm line and retry the
overview uses. Read together with the overview, not on the child's screens;
nothing on those leads here.
Sums, sorting and the answers' texts are pure functions in `plan-core.js` with
tests; a broken item or answer never breaks the card. `?mock=` shows two made-up
tests. SPEC §14.4 and §14.5.

## Acceptance (in the PR)
`node --test tests/*.test.js`; the rolled-back database test's output (right
token, wrong token, no test, an interrupted one, two results of one set); `?mock=`
in a browser at 1440×900 and 390×844, no sideways scroll, no console error, use
by keyboard; screenshots of the card, an opened test and an opened task.
