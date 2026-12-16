# DAY-2-page — the plan page follows the fixed day

Brief date: 2026-12-16 · decision #17 · Repo: **nmpp-trainer**, branch
`day-2-page` · Executor: Opus · Size: S/M · Stop at PR-open. No database change.

Read first: `docs/BRIEF.md`, decisions #8, #14 to #17, `SPEC.md` §14,
`planas/plan-core.js`, `planas/plan.js`, `tests/plan.test.js`. This file is the
whole task; if the repo contradicts it, stop and report. Work in a git worktree
of your own. The repo is public: only H and L, made-up titles in mocks.

1. **End screen without old work.** When `nextOld` gives nothing, say why, in
   the place of the button: if today's plan was not refreshed today (point 2)
   „Planas šiandien dar neatnaujintas. Papildomos užduotys atsiras vėliau.“,
   else „Daugiau užduočių šiandien nėra. Gali ilsėtis!“. Nothing is added when
   tasks were skipped (the list of them is there).
2. **Not refreshed today.** New `PlanCore.notRefreshedToday(updatedAt, now)`:
   true when the viewed day is the device's today, it is 08:00 or later, and
   the newest refresh is of an earlier date on the device's clock. The parents'
   view shows one calm line „Planas šiandien dar neatnaujintas, rodoma vakar
   sudaryta diena.“. The children's path shows nothing. The 36-hour notice
   stays.
3. **Back from the end screen.** A quiet link „Grįžti į dieną“ to the path.
4. **No old lesson on the path because of its recording.** The builder now
   chooses the day a lesson with a recording stands on. `voiceHeld` no longer
   adds `later` lessons to the path; a recording is played in its lesson,
   wherever that is. Remove what is dead after this.
5. **Order of old work.** Missed maths lessons no longer lead the old work
   (maths is on the path every day). The rest of the order the operator
   approved (decision #14, fourth amendment) stays: dated hand-ins, the most
   recent date first; undated hand-ins and Eduka tasks; old lessons in
   Lithuanian, maths and English; the other subjects. (Corrected 2026-12-16
   after the review; the first wording dropped that order by mistake.)
6. **An explanation of a new topic** (`plan_media.kind` `intro`): its button
   says „▶ Naujos temos paaiškinimas“, a narration keeps „▶ Klausyk pamoką“.
   In the parents' view the line of an intro says „Mūsų paaiškinimas, ne
   mokytojos.“ under the reason. When a lesson has both, show both buttons, the
   intro first.

Tests for each point; mocks `?mock=` gain what is needed to see 1, 2 and 6.
SPEC §14 updated in the same PR. Acceptance in the PR: test count, and what you
saw in a local preview at desktop and 375 px for points 1, 2, 3 and 6, no
console errors.
