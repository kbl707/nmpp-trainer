# LOOK-1 — The trainer takes the plan page's look; the Scoop button goes

Brief date: 2026-12-21 · decision #20 · Repo: **nmpp-trainer**, branch
`look-1-trainer-look` · Executor: Opus · Size: M · Stop at PR-open.

Read first: decision #20; SPEC §7, §7.1, §7.4, §7.5, §13.2 and the "Stickers"
bullet of §14.5; `styles.css` whole; `planas/plan.css` (the tokens at the top,
`.star-btn`, `.dbtn`, `.dbtn.sec`, `.dfb`, `.stk`, `.credit`); `planas/plan.js`
(`sticker()`); `planas/plan-core.js` (`characterSticker`, `rewardSticker`,
`subjectSticker`); `planas/stickers/CREDITS.md`; in `app.js` the end screen
(`finishSaved`, which ends with the Scoop link), `renderChestFinish`, the chest
screen, `showPraiseToast`, `renderEmpty`, `renderSubjectPicker`, the 🔊 button.
This file is the whole task; if the repo contradicts it, stop and report.

## Why
The operator: the trainer's look is outdated — the squared-paper background,
the emoji used as stickers and icons — and the „Švęsk su Scoop“ button must go.
The plan page got its look in December and the children use it every day; the
trainer opens from it and still looks like another product.

## The rule
The trainer looks like the plan page: plain white paper, the same colours, the
same chunky main button, the same stickers. **Only the skin changes.** Every
screen keeps its content, its order, its alignment, its words and its
behaviour, except what this file names.

Pages: `index.html` (the trainer) and `l/uzduotys/index.html` (the same app for
L). Both load `styles.css` and `app.js`.

## 1. Paper and colours (`styles.css`)
- No grid: `body` is plain `--paper`. The two `linear-gradient` lines and
  `background-size` go.
- `:root` takes the plan page's tokens with the same names and values
  (`--muted`, `--soft`, `--faint`, `--accent-dark`, `--accent-soft`, `--line`,
  `--success-soft`, `--star`). Copy the values; the trainer does not load
  `plan.css`. `--grid-line` and `--ok-bg` go: borders take `--line`, quiet
  fills and tracks take `--faint`, a tinted fill takes `--accent-soft`.
- `.card`: no border and no box; the task sits on the paper, the column as wide
  as now. Boxes stay where they mean something: an option, a tile, a cell, the
  text field, the hint, the solution, the reading text beside a task.
- Text on its background keeps a contrast of at least 4.5 : 1.

## 2. Buttons
- `.btn` takes the look of the plan page's `.dbtn`: radius 16 px, bold,
  uppercase, letter-spacing 0.05em, a 5 px lower edge in `--accent-dark` that
  goes down when pressed, at least 64 px high (`body.learner-l`: 76 px). It
  stays as wide as the column, as now.
- `.btn-secondary` takes the look of `.dbtn.sec` (white, `--muted` text, a 2 px
  border and a 4 px lower edge in `#d5dae2`).
- Options, tiles and cells (`.option-btn`, `.match-item`, `.syllable-tile`,
  `.flash-opt`, `.hunt-cell`, `.line-cell`, `.difficulty-btn`): border
  `--line`, the radius of `.btn`; chosen: border `--accent`, fill
  `--accent-soft`. Their sizes and their right/wrong states stay.
- The three chest buttons take the new `.btn` look at their own size.
- No button, tile or field gets smaller than it is today, on either page.
- `:disabled` and `:focus` stay clearly visible (focus: the 3 px accent
  outline, as now).

## 3. Header and progress
- The stars badge: no pill; bold 20 px „⭐ n“ at the right, as the plan page's
  `.star-btn` looks. It stays plain text, not a button, and hidden when it is
  hidden today (before the number is known, during a test).
- The progress bar: track `--faint`, fill `--accent`. The `3 / 7` label and
  the timer stay.

## 4. Stickers
The pictures in `planas/stickers/` are used from both pages: the path must work
from `/` and from `/l/uzduotys/` (take it from the address `app.js` itself was
loaded from, not from the page). No new picture file, no download, no icon
font. A picture that fails to load is replaced by its emoji with an `error`
listener, as `sticker()` in `planas/plan.js` does; build the `img` in code,
with `alt=""`.

One small pure helper for which file and which emoji (in `games.js`, exported on
`NMPPGames`, with tests in `tests/games.test.js`); do not load `plan-core.js`
into the trainer.

- **End screen and `renderChestFinish`**: the child's `<who>-end.png` stands
  where the `AVATAR` emoji stands, about 96 px (`h`) and 112 px (`l`). Its
  emoji when the file is missing is the child's mark (👽 for `h`, 💍 for `l`).
- **Praise toast** (a right answer): soft green as the plan page's „Puiku!“
  band (`--success-soft` fill, `--success` text), the next reward sticker
  `<who>-rew-1` … `-rew-5` at about 36 px in place of „✅“, one after another
  through a visit. The word, the time it shows and its motion stay.
- **Empty day** (`renderEmpty`): `<who>-hello.png` above the sentence; the 🎉
  goes from the sentence.
- **Subject picker and „Dar liko:“**: each button shows its subject's sticker
  (`s-<subject>.png`, `s-kita.png` for an unknown subject) at about 40 px left
  of the label.
- **A new badge**: a band in `--accent-soft` with `<who>-stars.png` at about
  40 px and „Naujas ženkliukas: {name}!“. The badge's own emoji is no longer
  shown; keys, names and conditions do not change.
- **Credit**: the end screen ends with the small line „Lipdukai: Flaticon.com“
  (as `.credit` on the plan page's stars screen): the licence asks for a
  visible credit on a page that shows the stickers.

## 5. The end screen
Centred, as now. From the top:
1. the character sticker;
2. the title, as now, 32 px bold;
3. the score line, as now;
4. this set's stars as the largest line of the screen: „+26 ⭐“ (the number
   first, as on the plan page), about 40 px bold, ink colour; „Dviguba diena
   ×2“ small under it when it applies; the replay sentence as now, quiet;
5. quiet lines in `--muted`: „Skrynia: …“, „Iš viso: ⭐ n“, „n dienos iš
   eilės“ — the same words as today **without the 🎁 and the 🔥**;
6. „Dar liko:“ with its buttons, where it stands today;
7. new badges, the test result, the week card: where they stand today, with
   the new colours; their content and layout do not change;
8. the credit line.

The confetti stays. **The „🎵 Švęsk su Scoop“ link is removed from both end
screens** (the end of `finishSaved` and `renderChestFinish`), with its comment.
Nothing takes its place.

### Amendment, 2026-12-21: three lines, not six
The operator saw the new end screen: the block under the title "is still too
complex". This replaces points 2 to 5 of the list above, on the branch and PR
that are already open.

Under the character sticker the end screen shows three things and no more:
1. the title, as now;
2. **one** big line, „+N ⭐“, where N is this set's stars **plus the chest's
   stars** when the chest gave stars (`reward_type` other than `double`); on a
   replay the replay sentence stands in its place, as now. „Dviguba diena ×2“
   stays as the small line under it on a doubled day only;
3. **one** quiet line: the score („Teisingai: 4 iš 6“, or the points line of a
   test).

Gone from the end screen: the „Skrynia: …“ line (the chest screen has just
shown it), the „Iš viso: ⭐ n“ line (the header shows the total) and the „n
dienos iš eilės“ line. Nothing about how stars, the chest or the streak are
counted or saved changes; the header's total and the badges work as before.
„Dar liko:“, new badges, the test result, the week card and the credit stay
where they are.

`renderChestFinish` (the finish after a reload on the chest): the sticker, the
title and one big line with the chest's reward („+3 ⭐“ or the doubled day's
sentence); no „Iš viso:“ line.

Acceptance, added: on the end screen of the run in point 3 there is exactly one
element with the stars of the set, its number is set stars plus chest stars,
and the page shows neither „Skrynia“, „Iš viso“ nor „iš eilės“; the header's
total is unchanged from before this amendment. `SPEC.md` §7 and §7.4 say the
same. New screenshots of the end screen at the four sizes.

## 6. Icons
- ⭐ stays the mark of stars everywhere.
- 🔊 (read aloud): one inline SVG speaker, 24 px, `currentColor`,
  `aria-hidden`; the button's label, size and behaviour stay. The 🔊 in the
  `styles.css` comment may stay.
- 🎁, 🔥, 🎵, 🎉 and ✅ are no longer shown anywhere in the trainer (sections 4
  and 5). „Padariau ✔“ and the „✕“ of a pair stay.

## What does not change
The item types and how each is laid out and answered; the retry flow (§7.3);
stars, chest, streak, badges and weekly numbers; test mode's flow and layout
(§7.5; it takes the new colours and buttons through the shared classes, and its
header stays hidden); L's read-aloud; text sizes (none gets smaller); every
Lithuanian string except the ones named above; the footer's version; the
timetables `/h` and `/l`; `printables/` (they keep the squared paper: they match
the printed sheets); the plan page; the database.

## Also
- `SPEC.md`: §7 (the visual style bullet: plain paper and the plan page's
  look, no grid; the header bullet; the end screen bullet), §7.1 (a new badge
  is shown without its emoji; the "Celebrate link" paragraph is removed and one
  sentence says the link was removed on 2026-12-21 by this brief), §7.4 (the
  avatar paragraph: the character sticker, the emoji only when the picture is
  missing), §13.2 (the main button's height on L's page), §14.5 (the stickers
  are also used by the trainer).
- `planas/stickers/CREDITS.md`: the credit is also shown on the trainer's end
  screen.
- Do not touch `docs/BRIEF.md` or `docs/decisions.md`.

## Privacy
The repo and the site are public. No names of people, schools or teachers in
any file, commit, PR text or screenshot; the children are H and L. Screenshots
are made with made-up sets only and stay outside the repo (give their folder in
the hand-back). The acceptance output goes into the PR as text.

## Acceptance
1. `node --test tests/*.test.js` passes; the output is in the PR.
2. `grep -rn -i "scoop\|music.youtube" app.js games.js test-mode.js index.html
   l styles.css SPEC.md` finds nothing but the one SPEC sentence about the
   removal. `grep -n "grid-line\|linear-gradient" styles.css` finds nothing.
3. A browser run (Playwright) in which **every request to the database is
   answered by the test itself** (`route`), with made-up sets; nothing is read
   from or written to the live database and no code is typed anywhere. For `h`
   at 1440 × 900 and 390 × 844, for `l` at 768 × 1024 and 390 × 844, one
   screenshot each of:
   a typed-answer task; a choice task; a matching task; a task with its reading
   text; one eye or letter game; a wrong try with the hint; the solution in
   steps; the praise toast; the chest closed and opened; the end screen with a
   chest line, a streak, a new badge and the week card; the end screen of a
   two-set day („Dar liko:“); the subject picker; the empty day; the
   „Atsakymai dar neišsaugoti.“ screen; test mode's start, one task and the
   result.
   The run asserts on every screen: no console error; the body has no
   background image; no element shows 🎁, 🔥, 🎵, 🎉 or ✅; no „Scoop“; the
   main button is at least 64 px high (`l`: 76 px).
4. With the sticker requests blocked, the end screen shows the child's emoji
   in the sticker's place and nothing else breaks.
5. The same made-up set is finished from the first task to the end screen on
   both pages with the same points and stars as on `master` (the skin changed,
   the counting did not).
6. Before and after screenshots of the end screen, a typed-answer task and the
   chest, side by side or in two folders, for the advisor's review and the
   operator's look.

## Report
What was built, the acceptance output, the screenshot folder, and anything in
the look you doubted or decided yourself.
