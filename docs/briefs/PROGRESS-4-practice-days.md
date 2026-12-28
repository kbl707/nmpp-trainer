# PROGRESS-4 — the parents see each day's practice sets and the tasks that went wrong

Brief date: 2026-12-28 · decision #18 (NOTE of 2026-12-28) · Repo:
**nmpp-trainer**, branch `progress-4-practice-days` · Executor: Opus · Size: M ·
Stop at PR-open.

Asked for by the operator on 2026-12-28: to see, for a given day, which tasks
of the practice sets a child got wrong. A drawing with real data (kept out of
this repo) was approved the same day.

Read first: decisions #5, #8, #14, #18, #19; briefs `PROGRESS-1-overview` and
`TEST-2-parents-result` (their rules hold here too); SPEC §5 and §14;
`planas/plan.js` (`renderTests` and what it calls), `planas/plan-core.js`
(`testTasks`, `answerText`, `testView`, `testsList`, `mockTests`),
`planas/plan.css` (the `ts-` rules), `supabase/migrations/2026-12-18-plan-13-tests.sql`,
`tests/plan.test.js`, and in `app.js` how a practice answer is stored
(`first_answer`, `attempts`). This file is the whole task; if the repo
contradicts it, stop and report. Do not touch the trainer (`app.js`,
`games.js`, `test-mode.js`, `styles.css`, `look/`) or the children's screens of
the plan page.

## What a finished practice set is

A `task_sets` row whose first item is **not** `type: "test_start"`, with a
`results` row `interrupted = false`; the first finished one counts. Its
`answers` hold one object per item the child went through; the page reads only
`item_id`, `answer` (the last answer), `first_answer`, `attempts`, `correct`,
`seconds`. A **task** here is an item whose answer has a boolean `correct`;
tasks are numbered 1, 2, 3 … in the set's own order. Items without one (an
opening card, a text to read) are not tasks and are not listed.

A task's state:
- **right**: `correct` true and `attempts` 1 (or missing);
- **second try**: `correct` true and `attempts` above 1;
- **wrong**: `correct` false.

A **slip** is a task that is not right: second try or wrong.

## 1. Database — `supabase/migrations/2026-12-28-plan-15-practice.sql`, mirrored in `schema.sql`

`plan_practice(p_token text, p_learner text, p_day date) → jsonb`, gated and
granted exactly like `plan_tests` (`plan_device_ok`, `{"error":"auth"}` for a
bad token, anon may call it, nobody may read the tables). Else:

`{"sets": [{set_id, day, subject, title, items, answers, correct_count, total_autochecked, duration_seconds, submitted_at}], "older": true|false}`

- `sets`: the learner's finished practice sets with `scheduled_date` from
  `p_day − 6` to `p_day`, newest day first, then `submitted_at`, then `set_id`;
  at most 14.
- `answers`: each answer cut down to the six keys above. Nothing else of an
  answer leaves the database.
- `older`: whether the learner has a finished practice set before `p_day − 6`.
- No table change. Safe to run twice. You do not apply it: test it in one
  rolled-back transaction on project `loccjeqdokzazmjgsyxj`
  (`begin; …; rollback;` in one query, made-up rows on days of 2099).

## 2. The page — a card „Treniruotės“ in the parents' overview

Right above „Bandomieji testai“, built from that card's own parts and classes
(row, bar, caret, task row, detail panel); add only the few rules the new
pieces need. Read together with the overview and the tests, with
`p_day` = the page's day. Not on the children's screens; nothing on those
leads here.

**A row a set:** date, subject, „teisingai 8 iš 10 užduočių“, the bar (share
right), minutes used, the caret. The two numbers are `correct_count` and
`total_autochecked` of the result (the trainer's own count, the one the child
saw). The word after the number: „užduoties“ when the second number ends in 1
but not in 11, else „užduočių“.

**An opened row,** in this order:
1. The heading „Suklydo“ and one line that counts the slips, e.g. „2 užduotys
   neteisingai, 1 teisingai iš antro karto.“ A part with a zero is left out.
   Number words: ends in 1 but not 11 → „užduotis“; ends in 2–9 but not
   12–19 → „užduotys“; else „užduočių“.
2. Every slip, in the set's order, **already open**: the task row (number, the
   prompt's beginning, the mark **with its word visible** — „✗ neteisingai“ or
   „✓ iš antro karto“ — and the seconds), and under it the detail panel: the
   whole prompt, its text and picture as the test card shows them, then
   „Atsakė“ (the first answer), „Antras bandymas“ (the last answer; only when
   there was a second try), „Teisingai“ (the item's answer), „Sprendimas“ (the
   steps, when the item has them). A wrong answer wears the class the test
   card gives a wrong answer; a right second answer does not.
3. A quiet full-width row „Visos užduotys (10)“ with a caret; pressed, it shows
   every task in order as the test card lists tasks (closed, each opens its
   own panel). The number is the count of tasks.
4. No slip at all: instead of 1 and 2, the one line „Visos užduotys išspręstos
   teisingai iš pirmo karto.“ Row 3 stays.

**Answers in words.** `answerText` covers the test types. Extend it to the
practice types whose answer is simple to say; read `games.js` for each type's
shape (`quick_math` has a number; `syllable_build` a word; `word_gap` an index
into its options). For `quick_math` the task line shows the sum the child saw,
not the word „Apšilimas“. For a type the page cannot put into words, the
„Atsakė“, „Antras bandymas“ and „Teisingai“ lines are left out and the task,
its mark and its time still show. Never a wrong or half answer.

**Older days.** Under the list, when `older` is true, a small link
„Rodyti senesnes“: it calls `plan_practice` with `p_day` 7 days earlier and
adds the rows below; the link stays while the last answer says `older`.

**When there is nothing.** No set in the first answer and `older` false: no
card. No set but `older` true: the card with the line „Per paskutines 7 dienas
treniruočių nebuvo.“ and the link. The function not in the database yet (404):
no card and no error. Failed otherwise: the calm line and retry the tests card
uses.

**Rules as for the tests card:** sums, states, number words and answer texts
are pure functions in `plan-core.js` with tests; a broken item or answer never
breaks the card or another row; rows are buttons with `aria-expanded`; every
mark has its word (visible or for screen readers); no sideways scroll at 390
wide. `?mock=` shows three made-up sets: one with two wrong tasks and one
second try, one with no slip, one with a type the page cannot put into words.
SPEC §14 gets the card and the function.

## Tests written first (`tests/plan.test.js`, in the style there)

1. Task numbering skips items without a boolean `correct`.
2. The three states from `correct` and `attempts`; `attempts` missing is 1.
3. The slips of a set, in order; a set with none.
4. The row's text for 12, 1, 11 and 21 tasks; the slip line for 1, 2, 11, 21
   and with either part zero.
5. „Antras bandymas“ only with a second try; the first answer comes from
   `first_answer`, and from `answer` when `first_answer` is missing.
6. `answerText` for `quick_math`, `syllable_build`, `word_gap`; an unknown
   type gives no answer lines.
7. A broken item, a broken answer, a result without `answers`: the set still
   shows its row; the other sets are untouched.
8. What a `plan_practice` call came to (ok, auth, missing, failed) and what
   the card shows for each, as for `plan_tests`.
9. „Rodyti senesnes“: the next call's `p_day`, rows added once, the link gone
   when `older` is false.

## Acceptance (in the PR)

- `node --test tests/*.test.js`, the summary line.
- The rolled-back database test's output: right token, wrong token, no set, a
  test (not listed), an interrupted result, two results of one set (the first
  counts), a set 7 days back (not listed, `older` true), the answer keys cut
  down to six.
- `?mock=` in a browser at 1440×900 and 390×844: no sideways scroll, no
  console error, use by keyboard; screenshots of the card closed, a set
  opened, and „Visos užduotys“ opened.
- Made-up content only in tests, mocks and screenshots (decision #8).

## Not in this brief

No change to the trainer, to what a result stores, to the tests card or to
the plan's other functions. No shared look for the plan page (that comes with
the page as a whole). No unsolved sets as rows. The migration is applied and
the page published only on the operator's yes, after the advisor's review.

---

# Amendment 1 (2026-12-28, after the first build, pull request 43)

Same branch, same pull request. Everything above stays as written except the
points below. They answer the three open points the build reported.

1. **A later try that the answer does not count.** The trainer's older two-try
   flow (`submitAttempt` in `app.js`) saves neither `attempts` nor
   `first_answer`, but every answer has `stars`: 2 for right at the first try,
   1 for right at a later one. So `plan_practice` keeps a seventh key,
   `stars`, and the states become:
   - **right**: `correct` true, and `attempts` 1, or `attempts` missing and
     `stars` not 1;
   - **later try**: `correct` true, and `attempts` above 1, or `attempts`
     missing and `stars` 1;
   - **wrong**: `correct` false.
   „Second try“ above now reads „later try“ everywhere. A slip is still a task
   that is not right.
2. **The mark's word says which try.** `attempts` 2: „iš antro karto“; 3: „iš
   trečio karto“; 4: „iš ketvirto karto“; a later try whose number is not
   known, or above 4: „ne iš pirmo karto“.
3. **The slip line** always says „teisingai ne iš pirmo karto“ for its second
   part, e.g. „2 užduotys neteisingai, 1 teisingai ne iš pirmo karto.“
4. **The last answer's line** is „Antras bandymas“ when `attempts` is 2 and
   „Paskutinis bandymas“ when it is above 2. When the first answer was not
   kept, the lines that cannot be known are left out, as built.
5. **The limit** is 40 sets, not 14, so a week is never cut short.
6. The no-slip line „Visos užduotys išspręstos teisingai iš pirmo karto.“
   follows the new states, so it can no longer show for a set with a later
   try in the older flow.

Tests, added to the list above: the states with `attempts` missing and
`stars` 2, 1 and missing; the four mark words; the slip line's new words;
„Paskutinis bandymas“ at 3 tries. The rolled-back database test is run again
for the seventh key and the limit. The mock gets one task at a third try and
one of the older flow (no `attempts`, `stars` 1).
