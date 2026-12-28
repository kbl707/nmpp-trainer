# READ-7 — L reads one sentence a screen, and shows she understood it

Repo: this repo, one branch (`read-7-sentence-screens`), one PR. Decision #25.
Executor: Opus. Asked for by the operator on 2026-12-27 („Yes, write the brief“),
after he went through the drawings screen by screen.

**The hold is lifted (advisor, 2026-12-28, on the operator's „Build READ-7“): the
trainer has the shared look since 2026-12-28 (decision #26, pull request 42).
Read Amendment 1 at the end first: where it differs from the text below, it wins.**

Read `docs/BRIEF.md`, decision #25, SPEC §5, §5.1, §7.3 and §13, then this file.
This file is the whole task. It is the first of five briefs (READ-7 to READ-11);
it builds the thinnest whole path: a set made of the new item plays from the
first screen to the end screen, with text answers only.

## Why

L's Lithuanian sets become a daily reading session built from one short story
(decision #25). Its core is a sentence alone on the screen in large type, and a
check of its meaning right after. The trainer has no such item: `passage` shows
a whole text about 60 characters wide, and `read_aloud` moves a word a tap.

## What to build

### 1. A new item type, `sentence_read`

```jsonc
{ "id": "s3", "type": "sentence_read",
  "data": {
    "part": "Perskaityk ir parodyk",        // optional: the name of the session's part
    "title": "Ežys ir obuolys",             // optional: only used by the text panel (point 6)
    "sentences": [                           // 1 to 12
      { "lines": ["Lapė norėjo", "obuolio."] }   // 1 to 4 lines, each a non-empty text
    ],
    "level": 1,                              // 1 (default) or 2
    "check": {                               // optional
      "kind": "yes_no",                      // "yes_no" or "options"
      "question": "Ar tai tiesa?",           // optional for yes_no (this is its default); required for options
      "options": ["Grybą", "Obuolį", "Riešutą"],   // "options" only: exactly 3 texts
      "why": "Sakinyje parašyta: lapė norėjo obuolio."   // optional, one line
    }
  },
  "answer": { "index": 1 } }                 // with a check only; yes_no: 0 = „Taip“, 1 = „Ne“
```

A sentence is shown exactly as its `lines` say: one line of the array is one
line on the screen, and the page never breaks a line inside it. All text is
escaped like a prompt.

A shape that does not fit (no sentences, an empty line, a check without a valid
answer, options that are not 3 texts) makes the item fall back to the
unknown-type rendering of §5, as any unknown type does. The shape check is a
pure function in `games.js`.

### 2. Reading without a check (the story)

When the item has no `check`:

- One sentence a screen. The main button is „Toliau“. From the second sentence
  on there is also a small quiet „Atgal“ to the left of it, which shows the
  sentence before. „Toliau“ on the last sentence ends the item.
- Not scored: `correct` is `null` and the item is left out of
  `total_autochecked`, like `passage`.

### 3. Reading with a check

The check is asked about the item's last sentence (in practice such an item has
one sentence; earlier sentences, if any, are paged through as in point 2).

**Level 1: everything on one screen.** The sentence; under it the question in
large type; under it the answers. No „Toliau“: picking an answer is the check.

**Level 2: two screens.** First the small line „Perskaityk:“, the sentence and
„Toliau“. Then the question in large type and the answers, without the
sentence, and a small quiet link „Pažiūrėti sakinį dar kartą“ at the bottom
left. The link shows the first screen again („Toliau“ returns to the
question); each press is counted.

**Answers.**
- `yes_no`: two buttons side by side, „Taip“ and „Ne“, the same size and the
  same quiet style. Neither is the blue main button, so neither is suggested.
- `options`: three option buttons one under the other, in the existing option
  style.

**A wrong answer.**
- `options`, first wrong pick: the line „**Neteisingai.** Perskaityk sakinį dar
  kartą.“ appears above the sentence, the sentence is on the screen (on level 2
  it comes back), the picked option is greyed, carries a cross and can't be
  picked again. She picks among the two left. This is her one second try.
- `options`, second wrong pick, and `yes_no`, first wrong pick (a second try
  between two answers is a guess, as §7.3 already says for a choice): the item
  ends. The sentence is on the screen, the right answer has a green edge, a
  tick and stays readable; the others are greyed with a cross. If the check has
  `why`, it is shown in a soft panel under the answers, with a first line made
  by the page: „Teisingas atsakymas: {the right option}.“ Then „Toliau“.
- A right answer goes on at once, with no praise flash (point 5).
- Right and wrong are never shown by colour alone: a mark and a word each time.
- Stars are counted as for any auto-checked item (first try 2, second try 1,
  never right 0) but not shown on these screens.
- None of §7.3's other parts apply to this type: no think-lock, no hint
  button, no `steps`, no `again`, no rule-card button.

### 4. Size and layout (L's page)

- Sentence text: 42 px, weight 400, line height 1.5. Under 700 px of width:
  34 px.
- The question: 32 px, weight 600, in the ink colour, 44 px under the sentence.
- „Perskaityk:“ and the wrong-answer line: 24 px.
- One column, at most 660 px wide. The sentence block sits at about the middle
  of the screen's height; the main button sits at the bottom of the card, full
  width of the column.
- The colours, fonts, the main button and the option buttons are those of the
  shared look, which the trainer has by the time this brief starts. No new
  colour is written; if a token is missing for the soft panel or the greyed
  option, reuse the nearest existing one and say which in the PR.
- H's page gets the same item at its own base sizes; nothing is designed for
  it and no set of his uses it.

### 5. What these screens do not show

On a `sentence_read` item, and on a question whose `passage_ref` points at one
(point 6):

- no stars badge in the header, no praise flash, no sticker, no sound button;
- no timer, no count of seconds, no picture beside the text;
- in the header's place: on the left the part's name (`data.part`; nothing if
  absent), on the right a row of dots, one per item of the run of neighbouring
  `sentence_read` items that share the same `part`, the passed ones filled, the
  present one marked (not by colour alone: it is also larger or ringed). A run
  of one shows no dots. The dots are decoration for a screen reader; the same
  place carries a text „3 iš 6“ for it.

The end screen of the set is unchanged: stars, streak and chest as always.

### 6. Questions about the story

`passage_ref` (§5.1) now also matches a `sentence_read` item by `id`. Its text
for the panel is the sentences one under the other, each sentence on one line
(its `lines` joined by a space), with `data.title` above if present.

For such a reference the panel differs from §5.1 in two ways:

- it starts closed, at every width;
- each opening is counted in the question's saved entry (`text_opens`).

The toggle keeps the existing words „Rodyti tekstą“ / „Suslėpti tekstą“. The
retry line of §7.3 for a task that belongs to a text stays as it is.

### 7. What is saved

No migration: these are keys in the existing `answers[]` entries.

For a `sentence_read` item, beside `item_id`, `answer`, `correct`, `seconds`,
`stars`:

| key | meaning |
|---|---|
| `answer` | with a check `{ index }` (the last pick); without one `null` |
| `attempts` | with a check: 1 or 2 |
| `first_answer` | with a check: `{ index }` of the first pick |
| `word_count` | words in all the item's sentences |
| `sentence_ms` | `[ms, …]`, one per sentence: the time it was on the screen until „Toliau“ or, on level 1, until the first pick; time spent on a sentence again (after „Atgal“, „Pažiūrėti sakinį dar kartą“ or a wrong pick) is added to that sentence |
| `backs` | presses of „Atgal“ |
| `looks` | presses of „Pažiūrėti sakinį dar kartą“ |
| `fast` | `true` when the first pick came under 1 second after the answers appeared; a flag for the parents' figures, never shown to her |

For a question with `passage_ref` to a `sentence_read`: `text_opens`.

Nothing here is shown to the child. No words-a-minute figure is computed
anywhere from these (decision #12: speed comes only from the parent-timed read
on paper).

### 8. Reload

As §7.3: an item whose answer is saved is never shown again; a reload in the
middle of an item starts that item from its first sentence, with nothing of it
saved.

### 9. Files

- The rules (shape, levels, tries by kind, what a wrong pick leads to, the
  dots of a run, the panel text, the saved keys) are pure functions in
  `games.js`, tested in `tests/games.test.js`. `app.js` holds the renderer.
- SPEC: a new §13.8 for the type, a line in §5.1 for the reference, a line in
  §7.3 that the type is outside the flow, the strings in §7's list.
- A sample set as a fixture for the tests and the screenshots
  (`tests/fixtures/l-reading-sample.json`): the story below as three checked
  items on level 1 (one `yes_no`, two `options`), two on level 2, one story
  item of all eight sentences, and two `choice` questions with `passage_ref`
  to it. Not a database row; nothing is written to the database.
- The version string and cache busting as §8.2 says.

The sample story (made up, no names):

> Ežys ėjo per mišką. Po medžiu gulėjo obuolys. Ežys labai apsidžiaugė.
> Jis nešė obuolį namo. Kelyje sutiko lapę. Lapė norėjo obuolio.
> Ežys davė jai pusę. Abu buvo sotūs.

## Not in this brief

- Pictures as answers (READ-8), the recorded voice and the hear-then-read part
  (READ-9), the part with a parent and the parent's choice (READ-10), the
  parents' figures (READ-11).
- Moving L up or down a level by a rule: `level` is written into each item by
  whoever writes the set.
- Any change to `read_aloud`, `passage`, `word_gap`, `syllable_build`, the end
  screen, the plan page or the database.
- Bringing the shared look into the trainer: that is the shared-look work,
  which comes first.
- Real sets for L. The advisor writes them after this is live.

## Tests

At least these, in `tests/games.test.js`:

1. A valid item of each kind passes the shape check; each wrong shape named in
   point 1 fails it.
2. `yes_no` has one try; `options` has two.
3. `options`: a first wrong pick leaves two answers and brings the sentence
   back on level 2; a second wrong pick ends the item with the right answer
   and `why`.
4. A right first pick gives 2 stars, a right second pick 1, never right 0;
   `correct`, `attempts` and `first_answer` are as point 7 says.
5. An item without a check is not scored and is left out of
   `total_autochecked`.
6. The dots: a run of six items with the same `part` gives six, with the right
   one marked; a different `part` or another type between them breaks the run;
   a run of one gives none.
7. The panel text of a `sentence_read` is its sentences one a line, lines
   joined by a space, the title first.
8. `sentence_ms` adds the time of a second look to the same sentence; `backs`,
   `looks`, `text_opens` and `fast` count as point 7 says.
9. A reload point inside the item is its first sentence.
10. The whole existing suite still passes.

## Proof in the PR

- `node --test tests/*.test.js` output; CI green.
- Screenshots at 820 × 1180 (L's page) from the sample set, one each: level 1
  with `yes_no`; level 1 with `options`; level 2, both screens; the first
  wrong pick; the ended item with the right answer and `why`; a story sentence
  with „Atgal“; a story question with the text closed and with it open; the
  end screen. One at 390 × 844 of level 1 with `options`.
- A line on how the sample set was shown without a database row.
- Lighthouse accessibility for L's page on one of these screens, not lower
  than today's.

## Not yours

Merging, publishing, any database write, `docs/BRIEF.md`, `docs/decisions.md`.
Stop at PR-open. If the repo contradicts this brief, stop and report.

---

# Amendment 1 (2026-12-28) — these screens speak the shared look's own language

The trainer now shows right, wrong and a solution one way everywhere
(`LOOK-B2-trainer-look`, its point 4; the builders in `look/results.js`). This
item uses that way too. The points below replace what points 3 and 5 above say
about the same things; everything else stands.

1. **A right answer:** the trainer's band, as for any task (the ring with ✓ and
   „Teisingai“, 800 ms), then the next screen. No other praise.
2. **A wrong pick with a try left** (`options`, first wrong pick): the picked
   option itself turns soft red, edge and fill, and cannot be picked again;
   under the answers one line with no ring, from `NMPPResults.again`:
   „Neteisingai. Perskaityk sakinį dar kartą.“ The sentence is on the screen
   (on level 2 it comes back). No line above the sentence, no greyed option
   with a cross.
3. **A wrong pick with no try left** (`options` second wrong pick, `yes_no`
   first wrong pick): the sentence stays; the answers become the one line of
   `NMPPResults.wrong` (the soft red ring with ✕, her answer in words, the word
   „neteisingai“); then the solution panel of `NMPPResults.solution`:
   „Teisingas atsakymas“ with the right option in words („Taip“ / „Ne“ for
   `yes_no`), and `check.why` as its explanation line when there is one; then
   „Toliau“. The page no longer writes its own line „Teisingas atsakymas: …“.
4. **`look/` is not edited** (it is a copy with a manifest). Give its builders
   what they need from this side: `answerText` in `games.js` learns the type,
   and the item you hand to `solution` carries the explanation where that
   builder reads it. If these screens cannot be shown this way without a
   change inside `look/`, stop and report.
5. **The place in the set:** the trainer's own line („5 užduotis iš 12“) shows
   on an item with a check, as on any task, and is empty on an item without
   one (a text to read). **No dots.** The part's name (`data.part`) stays as
   the small line it was. Point 5's row of dots, its „3 iš 6“ text and test 6
   are dropped.
6. **The end screen** is the trainer's end of a set as it is now; nothing of
   it changes.
7. **Sizes:** the sizes of point 4 are this item's own and stay as written;
   colours, fonts, buttons, marks and the soft panel come from the look.
8. **Tests:** 3 and 4 follow the new wrong states (what the screen holds after
   each pick is a pure rule in `games.js`); add one that `answerText` gives the
   option's words, and „Taip“ / „Ne“ for `yes_no`.
9. **Proof:** look at every screenshot yourself before the PR, and fix what is
   off (an overlap, a cut line, a mark without its word, a sentence that
   breaks inside a line). The pictures stay out of the repo unless it already
   has a place for a brief's pictures; say in the PR where they are.
