# LOOK-B2 — the trainer takes the shared look

For the builder (Opus). One branch `look-b2-trainer-look`, one pull request,
stop at PR-open. Decision #26. Asked for by the operator on 2026-12-27
(„Write the brief“, after he approved the drawings). This file is the whole
task. No database change. Touch nothing live. Never edit `docs/BRIEF.md` or
`docs/decisions.md`. Where the repo contradicts this text, stop and report.

**The source commit is named: `65231e7` or later** (the advisor, 2026-12-27; `LOOK-B1` is live). The look's source is
the folder `site/look/` of the repo `nmpp-practice`; its brief `LOOK-B1` must
be merged there first. This repo gets a copy and never edits it.

## Why

The practice site and the trainer run the same task code in two forks, with
two looks. The operator approved one look for both on drawings of the
children's real screens. This brief makes the trainer look and behave like
those drawings: the shared colours, two typefaces, buttons and marks; one way
to show right and wrong; an end of a set that first says how many tasks were
done right.

## What to build

### 1. The copy

- `look/` at the repo root, made by the source's `scripts/look.py copy` from
  its `master` at the commit the advisor names. Never changed by hand. If the
  copy lacks something this brief needs, stop and report; the fix belongs in
  the source.
- `tests/look.test.js`: every file under `look/` is as its `MANIFEST` line
  says, nothing is unlisted but `SOURCE`, and `SOURCE` is one line of 40 hex
  characters.
- `scripts/build-site.py` publishes the folder's style files, scripts,
  pictures and licence; not `RULES.md`, `sample.html`, `MANIFEST`, `SOURCE`.
- Say in the PR that no file of the copy holds a repo name or a site address
  (a search, pasted).

### 2. The two pages

Both pages that load `app.js` (`index.html` and `l/uzduotys/index.html`):

- the font link of the source's pages for Figtree (400, 500, 600) and
  Atkinson Hyperlegible Next (400, 600, italic 400); the old font link goes;
- styles in this order: `look/tokens.css`, `look/base.css`, `look/tasks.css`,
  then `styles.css`;
- scripts: `look/results.js` and `look/animals.js` after `games.js`.

What a page may load stays the same in kind (this site, the one pinned
library, Google Fonts); `SPEC.md` §8.3 follows.

### 3. `styles.css` keeps only what is the trainer's own

- Every rule the shared files already give is **removed**, not overridden:
  the tokens, the page base, buttons, fields, options, tiles, cells, the
  progress line, the solution, the test mode, the end screen's shared pieces.
- What stays: the stars count in the header, the sign-in, the choice of a
  subject, the chest, the new-badge line, the week card, the listen button
  and anything else the trainer's task code has and the source's does not,
  and L's sizes (section 7).
- No colour is written in `styles.css` except white; no weight above 600 or
  below 400; no token is set again except L's `--ctl`. A new
  `tests/styles.test.js` holds these three rules.
- List in the PR every rule that stayed, by selector, with a word on why.
- `planas/` is not touched. The plan page keeps its own values until its own
  step (decision #26).

### 4. The task screens: the same changes as the source's fork

`app.js` gets what the source's `site/tasks.js` got in `LOOK-B1`. The model
is that file at the named commit: where the two forks have the same
function, the trainer's ends with the same markup, built by the same
builders of `look/results.js`. `games.js` takes the source's `answerText`.

| Piece | What the child sees |
|---|---|
| right answer | the band at the top, 800 ms as today: the green ring with ✓ and the word „Teisingai“. No sticker, no changing praise word |
| wrong, another try left | the answer the child gave turns a soft red, edge and fill (the field, the chosen option, tile or cell), until it is changed. Under it one line with no ring: „Neteisingai.“ in red, then today's line for that task and child, word for word (`SPEC.md` §7.3), as „Neteisingai. Dar kartą. Skaičiuok sąsiuvinyje.“; where today's line is „Pabandyk dar kartą“, „Neteisingai. Pabandyk dar kartą.“ |
| wrong, no try left | the answer control becomes one line: the soft red ring with ✕, the child's answer, the word „neteisingai“; then the solution panel; then „Toliau“ |
| the solution | a soft panel with no border: „Teisingas atsakymas“ and the value; then the steps under „Žiūrėk, kaip sprendžiama:“, or the task's explanation line when it has no steps. Always before the button |
| the place in the set | „5 užduotis iš 12“: tasks only; empty on a text to read or a rule card. The last number equals the end screen's count |
| the time (H) | „Laikas 6:40“ |

Tries, the hint, the 6-second wait, what is saved and when: unchanged.
Report every place where the trainer's markup could not match the source's,
and why.

### 5. The end of a set

The source's end screen (`site/k/k.js`, `showEnd`), in the same order, for a
practice set and for a test alike:

1. the sky with the child's animal (`.sky`, `.animal`, `look/animals.js`);
2. the title, without a dash and without „!“: „Matematika atlikta“,
   „Lietuvių kalba atlikta“ when sets are left today, „Šiandien atlikta“
   when none is;
3. the count, the main line: `rightLine("atlikai", right, all)`, as
   „Teisingai atlikai 10 užduočių iš 12.“;
4. the numbered circles with their legend (`circles`);
5. the stars, one small line: „⭐ +22“ (the set's and the chest's, as today's
   sum). In its place on a replay: „Šio rinkinio žvaigždutės jau
   įskaitytos“. „Dviguba diena ×2“ stays, small, under it;
6. **one** main button. Sets left today: the first of them, „Pradėti
   matematiką“, „Pradėti lietuvių kalbą“, „Pradėti anglų kalbą“; a subject
   without such a form: „Pradėti: <its name>“. More than one left: the others
   are second buttons under it. None left: „Baigti“, which opens the same
   child's day plan. As today, an Enter held from the last task must not
   press it;
7. „Tavo atsakymai“ and under it „Paspausk užduotį ir pamatysi sprendimą.“,
   then `list(tasks, { given: "Tavo atsakymas", steps: "Žiūrėk, kaip
   sprendžiama:" })`: every task with its mark and word; a press opens the
   task, the two answers and the solution;
8. then, as today and in today's order: a new badge (words only), the week
   card on its day (its words and numbers unchanged), and the credit line.

- A test: the same screen. It counts tasks; a task is right when it got all
  its points (`mark` in `results.js`). The points that are saved, and what
  the plan page shows a parent, do not change. The test's own result list on
  this screen goes: the list of point 7 replaces it.
- The confetti stays as it is.
- The screen after a chest that was opened on a later visit, and the empty
  day, show the same sky with the animal in place of the sticker.

**The child's animal.** One small map in `app.js`: `h` → `penguin`, `l` →
`flamingo`, file names of `look/animals/`. The children chose them
(operator, 2026-12-27). No screen to choose one in this brief.

### 6. The stickers leave the trainer's screens

- Subject buttons, the band, the end screens, the badge line and the empty
  day show no sticker. A button carries words only.
- The choice of a subject keeps its sentence; the first set is the main
  button, the other a second button.
- The chest keeps its picture and its three numbered buttons: that choice is
  the game. It takes the shared colours, type and button shape only.
- The credit line becomes „Gyvūnai: Fluent Emoji“, a link to
  `look/animals/LICENSE.txt`. The line that credits the sticker authors goes
  from the trainer, because the trainer shows none. `planas/stickers/` and
  the plan page's own credit stay.
- Code and tests that only served the trainer's stickers go. Say what was
  removed.

### 7. L's sizes, one set

Under the selector the trainer uses for L today, in `styles.css`:

| What | Size |
|---|---|
| base text | 22px |
| the main button | `--ctl: 76px`, label 22px; 32px between the answers and it |
| task text, a story's title and text | 26px |
| options and syllable tiles | at least 64px high, text 24px |
| the text link, the hint | 19px, at least 56px high |
| the place in the set | 19px; no time shown |
| the band, the hint's text, the wrong-try line | 22px |
| the wrong answer's value | 28px |
| the ring | 40px, its sign 21px; legend dots 16px |
| end: the count line | 24px |
| end: „Tavo atsakymai“ | 26px; a row's title 22px; words, legend, stars 19px |
| an opened row | answers and the steps' title 19px; steps, the explanation and the task's text 22px |

The 26px of a task's text must not reach the task's text inside an opened
row. H has the shared sizes and the time.

### 8. The header

The stars count alone, right, „⭐ 1250“, 17px in the ink colour; the header
is at least 36px high; hidden in a test, as today.

### 9. `SPEC.md`

Sections 7, 7.1, 7.5, 8.3, 9 and 13.2 say what is built here. Where the spec
gives a size or a word this brief changes, the spec changes.

## Proof in the PR

The trainer has no walk of its screens. Build one, small:

- `tests/look.walk.mjs <folder>`: headless Chrome over its debugging
  protocol, nothing to install (the source's `tests/browser.walk.mjs` shows
  how). It serves the repo, opens the two pages as they are, with the one
  library address answered by a stand-in that returns made-up sets and
  rewards. No second copy of a page's markup is kept. The made-up sets cover
  every item type the task code knows, hold no real task of the children and
  no name, and are not published.
- Pictures at 1280 × 800 for H's page and 820 × 1180 for L's page of: the
  sign-in; the choice of a subject; the empty day; one task of every item
  type; a right answer; a wrong first try; a wrong last try with steps, and
  with an explanation line only; a wrong answer on a two-option task; a
  story with its text open; the chest; the end with a set left; the end of
  the day with an opened row; an end with 15 tasks; the end of a test; a new
  badge; the week card; the save that failed. The walk fails on any error
  the page reports.
- `node --test tests/*.test.js`, `python3 -m unittest discover -s tests -p
  'test_*.py'`, the build with the example settings: outputs pasted; CI
  green. The check job's file lists follow the new files.
- New tests: the copy (section 1); the three style rules (section 3); the
  place in the set agrees with the end count for every item type; the end
  screen's title and button for one set left, two left, none left.
- The lists of sections 3, 4 and 6.
- The list of published files before and after.

## Not yours

Merging, publishing, the plan page, the database, the source repo and the
copy's content, a screen to choose an animal, `docs/BRIEF.md`,
`docs/decisions.md`. No attribution lines in commits or in the PR text.

## Amendment 1 — the chest (operator on the built pictures, 2026-12-27)

The operator looked at the opened chest: too many pieces on the screen, the
chest does not fit its picture (the lid is cut at the top), and the green ring
round the chosen number is ugly. Same branch, same pull request.

1. **The picture is whole** in both states: the open lid is not cut. Give the
   drawing room at the top (its viewBox, or how far the lid turns). Nothing of
   the chest is outside its box at 1280×800, 820×1180 and 375×812.
2. **Fewer pieces when open:** the rays leave. The soft glow inside may stay.
3. **The chosen number has no ring**, of any colour. The chosen one stays full
   blue, the other two fade as now, and none of the three can be pressed again.
4. **The reward line is ink, not green,** star first as on the end screen:
   „⭐ +5“, at the title's size, weight 500. A double day stays words.
5. **„Toliau“ shows no focus ring after a tap or a click.** The ring is for the
   keyboard only, as the look has it. If the browser shows it anyway because
   the focus is moved to the button, put the focus on the title instead and
   keep „Toliau“ the main button, so Enter still works.
6. **Titles without „!“:** „Rinkis skrynią“, „Atidaryta“.
7. Nothing else changes: what is saved, the reward's rules, the server call,
   „Praleisti“, the confetti.

Proof: pictures of both states for H and for L, and of the open state at
375×812. The walk checks that no part of the chest's picture is outside its
box, that the chosen number has no outline, and that „Toliau“ has no focus ring
after a click.
