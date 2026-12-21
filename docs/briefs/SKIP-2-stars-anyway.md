# SKIP-2 — a day with a lesson put off still earns its ten

Brief date: 2026-12-21 · decision #16, third amendment · Repo: **nmpp-trainer**,
branch `skip-2-stars-anyway` · Executor: Opus · Size: M · Stop at PR-open.

Read first: decisions #5, #8, #14 (fourth and sixth amendments), #16 with its
three amendments, brief `SKIP-1-not-today` (live; its rule holds), SPEC §14.4 and
§14.5, `supabase/schema.sql` (the `plan_*` part: `plan_lessons`, `plan_days`,
`plan_day_held`, `plan_day_sync`, the latest `plan_day`, `plan_tick`,
`plan_put_day`), `planas/plan-core.js`, `planas/plan.js`, `tests/plan.test.js`.
This file is the whole task; if the repo contradicts it, stop and report.

## What changes
Today „Ne šiandien“ on a task of the day lives only on the page, for the visit,
and the server still sees the lesson's open steps, so the day never turns
passed. From now on the server knows a lesson of the day was put off, and the
day's ten count without it. Old work (`lane = 'later'`) stays as it is: put off
on the device only.

## 1. Database — `supabase/migrations/2026-12-21-plan-14-put-off.sql`, mirrored in `schema.sql`
- `plan_lessons.put_off date`, null by default. A lesson **is put off** when
  `put_off = day`. So when the plan builder moves an unfinished lesson to
  another day (`plan_put_day` sets `day`), it stops being put off by itself;
  `plan_put_day` is not changed and must keep the column as it is (check it).
- `plan_put_off(p_token text, p_lesson uuid, p_on boolean) → jsonb`, anon like
  `plan_tick`. Bad token: `{"error":"auth"}`. No such lesson: `{"error":"none"}`.
  `p_on = true` is refused with `{"error":"not_allowed"}` unless the lesson's
  `lane` is `today`, its `kind` is not `trainer` and its `subject` is not
  `lietuviu`, `matematika` or `anglu` (the server keeps the rule, not only the
  page). `p_on = true` sets `put_off = day`; `false` sets it null. Then
  `plan_day_sync` for that learner and day. Returns
  `{"id", "put_off": true|false, "day_passed": <what plan_day_sync returned>}`.
  Calling it twice with the same value changes nothing.
- `plan_day_sync`: the steps of a put-off lesson are left out of both counts.
  A day is passed when at least one step of a `today` lesson that is not put
  off exists and none of those is open (the held-ten rule stays). Everything
  else stays: the window for inserting a row, the lock, deleting the row when a
  counted step is open, the return value. Put the two counts into their own
  small stable function so they can be tested on days far from today.
- `plan_day`: each lesson gets `"put_off": true|false`. Nothing else in its
  answer changes; `stars.passed` follows `plan_days` as before.
- Grants as for `plan_tick`; safe to run twice. You do not apply it: test it in
  one rolled-back transaction on project `loccjeqdokzazmjgsyxj`
  (`begin; …; rollback;` in one query, only made-up rows on days of 2099, no
  top-level update or delete of existing rows). Show: a main subject, a trainer
  lesson and a `later` lesson refused; a day with a maths lesson done and a
  nature lesson put off counts as passed by the two counts; taken back, it does
  not; a day with every lesson put off does not; a moved lesson (its `day`
  changed) is no longer put off; a bad token; anon may run `plan_put_off`,
  `authenticated` may not.

## 2. The page
- A lesson with `put_off: true` in the day's answer is put off on every visit
  and device: its stop reads „ne šiandien“, it is not the suggested task.
- „Ne šiandien“ on a task of the day that the SKIP-1 rule allows calls
  `plan_put_off(…, true)`; „Daryti dabar“ and a press on the put-off stop call
  it with `false` first. The stars and the day's star follow the answer
  (`day_passed`) at once, as after a tick. An old task keeps today's behaviour
  (the device's list); so does everything when the function is not in the
  database yet (404) or the call fails: put off for the visit, no error shown.
- The end screen, when tasks are put off: if the day's ten count, it is the
  finished day („Šiandienos užduotys padarytos!“, the big sticker, „Gavai +10 ⭐
  už dieną.“) and under it a quiet list „Atidėta:“ with each put-off task and
  „Daryti dabar“; if they do not count, it stays „Beveik viskas.“ as now.
- The parents' view: where it lists a lesson of the day with its state, a
  put-off lesson reads „ne šiandien“. If no such place exists, do not invent
  one; say so in the PR.
- `?mock=`: putting the nature lesson off after the other tasks shows the
  finished day with the list.
- Rules and texts as pure functions in `plan-core.js` with tests. SPEC §14.4
  (the function, the column, the rule of a passed day) and §14.5.

## Acceptance (in the PR)
`node --test tests/*.test.js`; the rolled-back database test's query and output;
`?mock=` in a browser at 1440×900 and 390×844 for `h` and `l`: the lesson put
off, the path, the finished day with „Atidėta:“, „Daryti dabar“ taking it back;
no sideways scroll, no console error, by keyboard; screenshots of those screens.
Say plainly what was not checked.
