# TRAIN-1-learn-from-mistake — after a mistake the child sees how, then tries a similar task

Brief date: 2026-12-16 · decision #17 · Repo: **nmpp-trainer**, branch
`train-1-learn-from-mistake` · Executor: Opus · Size: M · Stop at PR-open.

Read first: `docs/BRIEF.md`, decisions #3, #8, #17, `SPEC.md` §4, §5, §7.1,
§7.3, §13.4, `app.js`, `games.js`, `supabase/schema.sql` with the migrations.
This file is the whole task; if the repo contradicts it, stop and report. Work
in a git worktree of your own.

## Why
Today a wrong answer can be tried four times; the child sees the answer only
after the fourth, and can open the hint before trying at all. The research the
operator read says a worked solution soon after the mistake, then a similar
task, teaches more than guessing again.

## The flow (the five types of §7.3: quick_math, number_input, choice, compare, match)
Two new optional keys of an item: `steps` (array of 1 to 5 short texts, the
solution) and `again` (an object with `prompt`, `data`, `answer` and optional
`steps`: a similar task of the same `type`).
- The hint can be opened only after the first wrong try. Until then no hint
  button. This holds for every item of these types, old sets too.
- First wrong try: as now (stays, retry line, think-lock).
- Second wrong try on an item **with `steps`**: the item is over. Show „Žiūrėk,
  kaip sprendžiama:“, the steps one under the other, then „Teisingas
  atsakymas: …“. „Toliau“ opens after 6 seconds (both learners).
- Then, when the item has `again`: the similar task, headed „Dabar pabandyk
  panašią“, with one retry (two tries in all); after the second wrong one its
  steps (or its answer) and „Toliau“. No stars are shown for it and it changes
  no count: its outcome is kept inside the first item's saved answer as
  `again: {answer, correct, attempts, seconds}`.
- An item **without `steps`** keeps today's four tries, so old sets work.
- `attempts`, `first_answer`, `rushed` as now. A correct second try is still
  1 star. Stars, chest, streak, `correct_count`, `record_progress` and the
  other database functions do not change; say in the PR how you checked that an
  unknown key inside an answer disturbs none of them.
- Reload in the middle: the item may start again, but must never be saved
  twice or lose an answer already saved. Use the same rule as now and test it.
- Texts of `steps` and `again` are escaped like a prompt; a broken `steps` or
  `again` (wrong shape) is ignored, never a blank screen.

## More subjects
Migration `supabase/migrations/2026-12-16-sets-more-subjects.sql`: the check on
`task_sets.subject` also allows `anglu`, `visuomene`, `gamta`; nothing else.
Write it, do not apply it. The trainer, both timetables and the stats show a
Lithuanian name for them („Anglų kalba“, „Visuomeninis ugdymas“, „Gamtos
mokslai“); check every place that lists subjects, `weekly_stats` and
`week_status` included, and name them in the PR. On an English set the retry
line is „Dar kartą. Pagalvok ramiai.“, as for the other two new subjects.

## Tests and acceptance (output in the PR)
Tests of the pure logic (put new logic into `games.js`, not `app.js`, so node
can test it). A local preview with a made-up set through every path: right at
once, right at the second try, steps then similar right, steps then similar
wrong, an old item without `steps`, both learners, keyboard only, 375 px. No
write to the live database: use a stub. SPEC §5 and §7.3 updated in the same PR.
