# REVIEW-1 — the page fixes from the outside review

**For:** an Opus builder. **Repo:** nmpp-trainer. **Branch:** `review-1-small-fixes`.
One PR, stop at PR-open. Decision #22. Pages only: no database change.

## Why
Two outside models (Google's and DeepSeek's) read the trainer and the plan page
on 2026-12-21. These are the page points the advisor accepted. The operator's
word: fix all.

## What
1. **The line after a wrong try follows the subject** (`retryLine` in
   `games.js`). Today L gets „Dar kartą. Paskaityk tekstą.“ in maths and H gets
   „Dar kartą. Skaičiuok sąsiuvinyje.“ in Lithuanian.
   - maths: H „Dar kartą. Skaičiuok sąsiuvinyje.“, L „Dar kartą. Skaičiuok ant
     lapo.“
   - Lithuanian, when the task belongs to a text: „Dar kartą. Paskaityk tekstą.“
   - everything else: „Dar kartą. Pagalvok ramiai.“
2. **A question with two or three choices has one try.** A wrong answer there
   goes straight to what follows a second wrong answer today (the solution in
   steps and a similar task, or the right answer shown). Four or more choices,
   typed answers and the other task kinds keep two tries. Counting and stars
   stay as they are for a wrong answer.
3. **The rule card stays within reach.** A set that opens with a rule card
   (`open_schema`) shows a small „Taisyklė“ button on its later tasks; it opens
   the same card and closes back to the task. Nothing is counted for it. Not in
   test mode.
4. **The child's week card no longer names the fastest day** (the two
   „Greičiausia…“ lines in `app.js`). The most accurate day stays.
5. **Sizes.**
   - Plan page: at least 16 px between „Padariau“ and „Ne šiandien“, and the
     link's tap area at least 44 px high.
   - Trainer: the hint button's tap area at least 44 px for H and 56 px for L;
     L's button that shows the text again at least 56 px high.
   - Test mode: every number in the row of task numbers at least 44 px by 44 px,
     its text at least 16 px.
   - Number fields show no small up and down arrows; the number keyboard on a
     tablet stays.

Only these. Words not named here, colours, stars, the chest and the plan's
counting stay.

## Text
SPEC.md where it describes these parts (§7, §13, §14 and the plan page's
section on the task buttons).

## Tests
`node --test`: the retry line for both children in maths, Lithuanian with and
without a text, and a calm subject; one try for two and three choices, two for
four.

## Acceptance (in the PR)
With made-up sets only, every database request answered inside the browser test
(as the LOOK-1 builder did; no request reaches the real database): screenshots
at 1440×900 (H), 768×1024 (L) and 390×844 of: a wrong try in maths for L, a
two-choice question after one wrong answer, a task with the „Taisyklė“ button
and the opened card, the week card, a plan task with both buttons, a test task
with the number row. The measured sizes as numbers. No console errors.

## Not in this brief
The waiting lock, the chest, the score on the test's result screen, how many
days make a topic known, L's reading with an adult, the timetables `/h` `/l`.
