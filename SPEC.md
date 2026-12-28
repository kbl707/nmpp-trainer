# SPEC: NMPP Daily Trainer

A tiny web app for daily exam-prep tasks for a 4th grader (H) preparing for
the Lithuanian NMPP assessment (reading 2027-03-01, maths 2027-03-03). Parent (parent) and Claude generate
tasks; the child solves them in the browser; results are stored so Claude can
analyze progress and tailor future tasks via the Supabase MCP connector in
Claude chat.

**All UI copy must be in Lithuanian.** This spec is in English for the coding
agent; Lithuanian UI strings are provided in the UI section.

---

## 1. Goals

1. Every day the child opens one URL and sees **only that day's tasks**.
2. Answers are checked client-side where possible; results are written to a database.
3. Claude (via Supabase MCP, from chat) can:
   - read results and compute insights (error patterns, timing, streaks),
   - insert new task sets for upcoming days — **without any code changes**.
4. Zero-maintenance hosting, no backend server.

## 2. Non-goals

- No user accounts / multi-tenant support (single family).
- No grading of free-form drawing — schema-drawing tasks are self-marked.
- No gamification beyond a simple star/streak counter.

## 3. Architecture

- **Frontend**: static single-page app, vanilla JS (or Preact if justified),
  hosted on **GitHub Pages** from this repo. No build step preferred; if a
  bundler is used, keep `npm run build` + GitHub Action for Pages deploy.
- **Database**: **a NEW, dedicated Supabase project** (do NOT reuse any
  existing Supabase project — the owner has unrelated projects). Create it
  named `nmpp-trainer`. Free tier is fine.
- **Client ↔ DB**: `@supabase/supabase-js` with the anon/publishable key,
  through functions that take the device token (see §6).

## 4. Data model

```sql
-- task sets: one row per calendar day per subject
create table task_sets (
  id uuid primary key default gen_random_uuid(),
  scheduled_date date not null,
  subject text not null check (subject in ('matematika','lietuviu','pratimai',
                                           'anglu','visuomene','gamta')),
  title text not null,
  items jsonb not null,          -- array of task items, see §5
  phase int not null default 1,  -- 1..3 (prep phases)
  created_at timestamptz default now(),
  unique (scheduled_date, subject)
);

-- one row per completed task set
create table results (
  id uuid primary key default gen_random_uuid(),
  task_set_id uuid references task_sets(id) not null,
  answers jsonb not null,        -- [{item_id, answer, correct|null, seconds}]
  correct_count int not null,
  total_autochecked int not null,
  duration_seconds int not null, -- whole session
  interrupted boolean default false, -- child abandoned mid-way
  submitted_at timestamptz default now()
);
```

Notes:
- Subjects and their Lithuanian names (the trainer's picker and end screen):
  `matematika` Matematika, `lietuviu` Lietuvių kalba, `pratimai` Pratimai, `anglu` Anglų kalba, `visuomene` Visuomeninis
  ugdymas, `gamta` Gamtos mokslai. The last three since 2026-12-16 (migration
  `2026-12-16-sets-more-subjects.sql`, brief `TRAIN-1-learn-from-mistake`).
  `weekly_stats` has no subject; `week_status` returns the code and the
  trainer names it.
- `answers[].correct` is `null` for self-marked items (type `open_schema`).
- `interrupted` matters: attention drop-off is a known issue; capture partial
  sessions (autosave answers to `localStorage`, flush on submit or on reload).

## 5. Task item JSON schema

`task_sets.items` is an array. Each item:

```jsonc
{
  "id": "w1-mon-3",
  "type": "quick_math" | "number_input" | "choice" | "compare" | "match" | "open_schema",
  "prompt": "string (Lithuanian)",
  "data": { /* type-specific, below */ },
  "answer": { /* type-specific; omitted for open_schema */ },
  "hint": "optional string shown on demand",
  "steps": ["optional: 1 to 5 short texts, the solution"],
  "again": { "prompt": "…", "data": {}, "answer": {}, "steps": ["optional"] },
  "topic": "optional: a slug of plan_topics, e.g. \"lygtys\""
}
```

`topic` (optional, decision #18, brief `PROGRESS-1-overview`) names the topic
the item practises: a `slug` of that learner's rows in `plan_topics` (§14.2).
Only the parents' overview reads it (`plan_overview`, §14.4): a scored answer
of the item counts for its topic. The trainer ignores it; a slug that is not in
`plan_topics` is left out of the overview.

`steps` and `again` are for the five anti-guessing types only (`quick_math`,
`number_input`, `choice`, `compare`, `match`; §7.3). `again` is a similar task
of the same `type`: its `data` / `answer` follow the table below. Both are
optional and escaped like a prompt; a wrong shape (not an array of 1 to 5
non-empty texts, an `again` whose `data` / `answer` do not fit the type) is
ignored, and the item then works as if the key were not there. An `again`'s
own broken `steps` are dropped and its answer is shown instead.

Type-specific `data` / `answer`:

| type | data | answer | check |
|---|---|---|---|
| `quick_math` | `{ "expr": "2 × 5" }` | `{ "value": 10 }` | auto |
| `number_input` | `{ "text": "..." }` | `{ "value": 21 }` | auto |
| `choice` | `{ "options": ["a","b","c"] }` | `{ "index": 1 }` | auto |
| `compare` | `{ "left": 2340, "right": 2430 }` | `{ "sign": "<" }` | auto (buttons `<` `>` `=`) |
| `match` | `{ "left": ["SUMA",...], "right": ["12 + 4",...] }` | `{ "pairs": [[0,2],...] }` | auto |
| `open_schema` | `{ "text": "story problem", "instruction": "Nupiešk schemą sąsiuvinyje" }` | — | self-marked: child taps „Padariau“, optionally enters numeric answer (auto-checked if `answer.value` present) |

The renderer must ignore unknown `type` values gracefully (render as
`open_schema`-like fallback) so Claude can add new types later without breaking
the page.

## 5.1 Reading passages

New item type `passage` (non-scored):

```jsonc
{ "id": "p1", "type": "passage",
  "data": { "title": "Švyturys", "text": "Full passage text..." } }
```

Renders as a full-card reading step: title, text (max-width ~60ch,
line-height 1.7, generous paragraph spacing; support "\n\n" as paragraph
breaks), one "Toliau" button. Records `{ item_id, answer: null, correct: null,
seconds }` like `open_schema`. Never auto-checked; excluded from
`total_autochecked`.

Any other item may reference a passage:

```jsonc
{ "id": "q1", "type": "choice", "passage_ref": "p1", ... }
```

When an item has `passage_ref`, render the referenced passage in a panel
ABOVE the question, open by default, with a "Suslėpti tekstą / Rodyti
tekstą" toggle. The panel must stay visible while answering (sticky within
the card on tall viewports; simply above the question on small screens). On
mobile (<560px) default to collapsed with the toggle prominent. Passage
lookup: search backwards in the items array for the `passage` item with that
id; if not found, render the question normally (no crash, no panel).

A `passage_ref` may also name a `read_aloud` (§13.4) or a `sentence_read`
(§13.8). For a `sentence_read` the panel holds its sentences, one a line; it
starts closed at every width, and each opening is counted in the question's
saved entry (`text_opens`).

Backward compatibility: unknown-type fallback still applies (old clients
render `passage` as `open_schema`-like). Existing items without `passage_ref`
are unaffected.

## 5.2 Printable worksheets

New item type `printable` (non-scored):

```jsonc
{ "id": "...", "type": "printable", "prompt": "instructions text",
  "data": { "title": "...", "url": "printables/file.html",
            "week_note": "optional short line", "instruction": "..." } }
```

Renders: title, prompt text, `week_note` as a highlighted line, a large
primary button "Atsispausdinti lapą" that opens `data.url` (relative to the
site root) in a new tab, and a "Padariau ✔" button that completes the item.
Non-scored: `answer` null, `correct` null, excluded from `total_autochecked`
(same as `open_schema`).

`data.url` points at a static file committed under `printables/` in this
repo, served alongside the app by GitHub Pages. Only a path on this site or a
full `https://` address gives the button (`links.js`); with anything else the
item shows without it.

## 5.3 Inline SVG on any item

Any item (any `type`) may carry a picture: a clock face, a fraction circle, a
number line, a diagram.

```jsonc
{ "id": "…", "type": "choice", "prompt": "Kiek valandų rodo laikrodis?",
  "data": {
    "options": ["4:30", "5:30", "6:20"],
    "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 200\">…</svg>",
    "svg_alt": "Laikrodžio ciferblatas su valandine ir minutine rodykle."
  },
  "answer": { "index": 0 } }
```

- `data.svg` — a string of SVG markup, **≤ 4 KB** (4096 bytes UTF-8). Give it a
  `viewBox`; fixed `width`/`height` are dropped so it scales.
- `data.svg_alt` — **required** whenever `svg` is present. Lithuanian, and it
  must describe the picture without giving away the answer (it is the
  `aria-label` a screen reader announces). Without it the SVG is not shown.
- Rendered **above the prompt**, centred, at most **320 px** wide, as
  `role="img"` with `aria-label = svg_alt`; it is not a keyboard stop. The
  item works exactly as before if the SVG is rejected.

**Sanitising** (`svg.js`; the markup is parsed as XML and rebuilt node by node,
never assigned with `innerHTML`). Only what is on the lists in `svg.js` stays:

- elements: shapes, `<path>`, `<text>`/`<tspan>`/`<textPath>`, `<g>`, `<defs>`,
  `<symbol>`, `<use>`, gradients, `<pattern>`, `<clipPath>`, `<mask>`,
  `<marker>`, `<title>`, `<desc>`; any other goes with everything inside it;
- attributes: geometry and paint (`fill`, `stroke`, `font-size`, …). No `class`,
  no `on*`, no `src`. `href` / `xlink:href` only as `#id`, on `<use>`,
  `<textPath>`, gradients and `<pattern>`;
- values: the only functions are `url(#id)`, colours and transforms;
- `style="…"`: its allowed paint parts are turned into attributes, the rest goes.

Nothing in a picture loads an outside address. Rejected outright (nothing
rendered): over 4 KB, not well-formed XML, root not `<svg>`, or no `svg_alt`.

## 5.4 `letter_hunt` — find every target letter

```jsonc
{ "id": "ap19-1", "type": "letter_hunt",
  "prompt": "Raidžių medžioklė: per 30 s paliesk VISAS raides „h“",
  "data":   { "grid": ["tnntbkkk", "thhtlhld", "…"], "target": "h", "seconds": 30 },
  "answer": { "count": 7 } }
```

- `data.grid` — rows of single letters (any Lithuanian letter; compared
  case-insensitively with `data.target`). `answer.count` is the number of
  target letters in the grid (the sync of rows is the author's job; the item
  ends when every target cell in the grid is found).
- Flow: prompt + „Pradėti“ → the grid appears and a **countdown bar** (no
  numbers) drains over `data.seconds` (default 30). Cells are large evenly
  spaced buttons (Atkinson Hyperlegible Next, 34 px, ≥ 60 px tall; ≥ 64 px on
  L's page). **A tap toggles a target cell** (green, `aria-pressed`) —
  tapping a found one again un-marks it. A tap on any other letter makes that
  cell shake briefly and counts as a **false tap** (it never turns green;
  `prefers-reduced-motion`: a red outline instead of the shake).
- Ends when all targets are marked or time runs out. Missed targets get a dashed
  outline, a calm result line („Rasta 5 iš 7.“) and „Toliau“. The answer is
  recorded when „Toliau“ is pressed.
- Stored `answer`: `{ found, missed, false_taps, ms }`. `correct = found ==
  answer.count && false_taps <= 1`; stars as usual (correct → 2, else 0 — one
  attempt, no retry).

## 5.5 `letter_flash` — which letter flashed?

```jsonc
{ "type": "letter_flash", "prompt": "Greitai: kuri raidė blykstelėjo — n ar h?",
  "data": { "options": ["n", "h"], "sequence": ["n", "n", "h", "…"], "show_ms": 800 },
  "answer": { "sequence": ["n", "n", "h", "…"] } }
```

- „Pradėti“ → for each letter of `data.sequence`: it is shown alone, large, in the
  middle for `show_ms` (default 800), then disappears and **only then** do two
  big buttons (`data.options`, ≥ 92 px tall) appear; the answer starts the next
  letter after a 300 ms gap. The flashed letter is visual only (`aria-hidden`).
- Stored `answer`: `{ trials: [{ shown, picked, rt_ms }, …], accuracy }`
  (`rt_ms` = from the buttons appearing to the tap; `accuracy` 0–1, 3 decimals).
  `correct = accuracy >= 0.9`; stars as usual. A trial is right when
  `picked == shown`.

## 5.6 `eye_track` — follow the dot, tap on red

```jsonc
{ "type": "eye_track", "prompt": "Akys seka tašką. Kai jis tampa RAUDONAS — paliesk ekraną. Galva nejuda!",
  "data": { "path": "infinity", "duration_s": 40, "changes": 6 },
  "answer": { "hits": 6 } }
```

- `data.path`: `infinity` (a closed figure-of-eight, starts at the centre heading
  right), `wave` (two periods) or `zigzag` (six segments); the last two run
  **left → right** and the dot fades out at the right edge and reappears at the
  left. An unknown name falls back to `wave`. A faint guide line is drawn.
- „Pradėti“ → the dot moves at constant speed, **~6 s per lap**
  (`prefers-reduced-motion`: speed **halved**, 12 s). The text „Galva nejuda!“
  shows **once**, for the first ~3.5 s.
- At `data.changes` random moments (≥ 3 s apart, first one not before 3 s, the
  last early enough for its full red phase) the dot turns **red for 1.2 s** (a red
  ring appears too, so colour is not the only cue). The child taps anywhere on the
  card. A tap counts as a hit if it lands while the dot is red or ≤ 350 ms after
  (reaction time); one tap is never used for two moments; any other tap is a
  **false tap**. Red moments run on timers, not animation frames, so a slow
  frame cannot move them.
- Stored `answer`: `{ hits, misses, false_taps, rt_ms: [...] }` (rt from onset to
  tap, hits only). `correct = hits >= changes - 1`; stars as usual.

## 5.7 `line_find` — find a number in a table

```jsonc
{ "type": "line_find", "prompt": "Rask 3-oje eilutėje 4-ą skaičių ir paliesk jį. Vesk pirštu!",
  "data": { "rows": [[80, 47, 90, 89, 56, 83, 34], […]], "row": 3, "col": 4 },
  "answer": { "value": 68 } }
```

- `data.row` / `data.col` are **1-based** (`rows[row-1][col-1]` must equal
  `answer.value`). The table is rendered **without any row/column labels** (the
  prompt names the place), with generous line spacing; cells ≥ 60 px (≥ 64 px
  on L's page). Row groups carry an `aria-label` („Eilutė 3“) for screen
  readers only.
- The child taps one cell (single selection) and presses „Toliau“ — the same
  one-attempt-then-retry flow as `choice` (max 4 attempts, `attempts` /
  `first_answer` kept, no think-lock). A wrong pick shows „Dar kartą. Vesk
  pirštu per eilutę.“; after the 4th the correct cell is outlined and „Teisingas
  atsakymas“ shown.
- Stored `answer`: `{ picked_row, picked_col, ms }` (1-based; `ms` from render
  to that press). `correct` = the picked cell is (row, col); stars as usual
  (1st attempt 2 ⭐, a later attempt 1 ⭐, 0 ⭐ if all 4 attempts are used).

## 5.8 `trace` — trace a path with a finger

```jsonc
{ "type": "trace", "prompt": "Apvesk pirštu figūrą neatitraukdamas — iš kairės į dešinę, lėtai",
  "data": { "path": "wave", "laps": 3 }, "answer": null }
```

- `data.path`: `infinity` or `wave` (`zigzag` also works). The path is drawn as a
  thick light guide with a green start dot; the finger's stroke is drawn on top.
  The drawing surface sets `touch-action: none`, so the page does not scroll.
- Laps are counted by forward progress along the path (all strokes together;
  a lap counts once ~90 % of it is traced, because a finger never starts or ends
  exactly on the end of the path); „Ratų: n iš N“. After `laps` laps the item ends by itself („Puiku!“); „Baigiau“
  ends it earlier (enabled after the first stroke).
- **Non-scored**: `correct` is `null` (excluded from `total_autochecked`, 0 ⭐,
  like `open_schema`). Stored `answer`: `{ mean_deviation_px, max_deviation_px,
  ms, lifted_count, laps_done }` — deviation = distance of every sampled finger
  position from the path, in screen px; `ms` = first touch → end;
  `lifted_count` = finger lifts.

**All five** are available on both learners' pages (every other item type works
the same way on either); an unknown `type` still falls back to `open_schema`.

## 5.9 `test_start` — a practice test, and `points`

A set whose **first** item is `test_start` is a practice test (decision #19,
brief `TEST-1-test-mode`). No column and no migration: the first item decides.

```jsonc
{ "id": "…", "type": "test_start", "prompt": "Bandomasis testas: matematika",
  "data": { "minutes": 60, "text": "A few lines before the start (\n\n = new paragraph)." } }
```

- `data.minutes`: a whole number 1–600; anything else is 60.
- Every scored item of a test carries `"points": 1 | 2`; missing or any other
  value counts as 1.
- Types a test uses: `number_input`, `choice`, `compare`, `match` (data and
  answer as in §5). `passage` items are no screen of their own; a task finds
  its `passage_ref` anywhere in the set, before or after it. Any other type,
  or a task whose data/answer does not fit its type, is left out with a
  `console.warn`.
- `steps` (§5) are shown only in the result; `hint` and `again` are never used.
- Pure rules in `games.js` (`isTest`, `testStart`, `testTasks`, `itemPoints`,
  `scoreTest`, `timeLeft`, `testRow`, the Lithuanian lines), tested in
  `tests/games.test.js`. Right or wrong is `NMPPGames.checkAnswer`, the same
  function the normal items use.

## 6. Security / RLS

Single-family app. The anon key is public in the page source, so it opens
nothing by itself: only a device signed in on the plan page (§14.3) reads sets
and writes results. The trainer reads the device token
(`localStorage["plan:token"]`, same origin) and sends it with every call. Brief
`SEC-1`, two migrations: `2026-12-21-trainer-1-device.sql` adds the functions
below; `2026-12-21-trainer-2-close.sql`, applied separately once the pages that
use them are live, takes away what the anon key had before.

All `security definer`, `volatile` (so POST only), jsonb answers;
`{"error":"auth"}` for a missing, unknown or revoked token.

| Function | anon | Does |
|---|---|---|
| `trainer_sets(p_token, p_learner, p_day)` | yes | `{"sets":[…]}`, whole `task_sets` rows of that day; an empty list for a day after tomorrow (Vilnius). |
| `trainer_stars(p_token, p_learner)` | yes | `{"total_stars": n}` for the header. |
| `trainer_save(p_token, p_learner, p_set, p_answers, p_duration, p_interrupted)` | yes | The token, then `trainer_result_put`. |
| `trainer_result_put(…, p_today)` | no | The checks and the insert, below. |
| `trainer_record(p_token, p_set)` | yes | `record_progress` (§7.1), but a set pays at most 2 stars per item (before a doubled day) and `pirma_savaite` counts different sets. `{"error":"none"}` without a result. |
| `trainer_chest_ready(p_token, p_set)`, `trainer_chest_open(p_token, p_set, p_pick)` | yes | `{"ready": …}`; `open_chest`'s answer as an object (§7.4). |
| `trainer_week_stats(p_token, p_learner)`, `trainer_week_status(p_token, p_learner)` | yes | `weekly_stats` (§7.2); `{"days": week_status}` (§8.1). |

**A result is checked before it is written.** Refusals, with no row:
- `set`: no such set, not the named learner's, or its day is after tomorrow;
- `size`: the answers take more than 128 KiB as text (the largest seed set, 16
  tasks, gives 2 KB; an extreme one built from §7.3 and §13.4, 40 tasks with
  three 300-word readings and every word marked wrong, 62 KB);
- `answers`: not an array, longer than the set's items, an entry for no item of
  the set, two entries for one item, or a field of the wrong kind that the
  statistics read (`correct`, `stars`, `seconds`, `rushed`, `words_per_minute`,
  `error_words`); `seconds` and `words_per_minute` take at most 9 digits and at
  most 20 after the point (the page sends whole numbers);
- `limit`: the set already has 20 rows from the last 24 hours. A reload writes
  no row, a half-done set writes one, and a replay means doing the whole set
  again, so 20 in a day is out of a child's reach.

`correct_count`, `total_autochecked` and `submitted_at` are set by the server.
The page sends only answers that belong to the set as loaded
(`NMPPGames.ownAnswers`) and keeps a refused result on the device.

**Not signed in.** Without a token, or when the server refuses it (it is then
removed), the trainer shows one screen: „Prijunk šį įrenginį“ or „Šį įrenginį
reikia prijungti iš naujo“, a sentence, and „Įvesti kodą“, which opens
`/planas/?who=…&back=trainer` (with this page's `date` and `subject`). After the
sign-in the plan page goes back to the trainer (`PlanCore.trainerBack` builds
that address from known parts only). A token refused while a result is being
saved: the same screen says the answers are kept; they are sent on return.

After step 2 the anon key has no select on `task_sets` and `progress`, no insert
on `results`, no policy on the three, and no execute on `record_progress`,
`add_stars`, `chest_ready`, `open_chest`, `weekly_stats` and `week_status`; the
sections below name those where they say how the numbers are worked out. Writing
`task_sets` and reading `results` stays with the Supabase MCP / dashboard.

## 7. UI requirements (important — the child has handwriting and visual-motor difficulties)

- Two typefaces (Google Fonts): **Atkinson Hyperlegible Next** for what is part
  of a task, **Figtree** for everything else; weights 400, 500 and 600; base
  size ≥ 17 px, generous line-height and spacing.
- Visual style: the **shared look** (decision #26, brief
  `LOOK-B2-trainer-look`), a copy in `look/` that is never edited here:
  `tokens.css` (the colours), `base.css` (buttons, circles, the sky), `tasks.css`
  (the task screens), `results.js` (right and wrong, a set's result),
  `animals.js` with `animals/`; its rules are in `look/RULES.md`.
  `tests/look.test.js` holds the copy to its manifest. `styles.css` comes after
  it and keeps only what the trainer alone has (the header, the catch-up
  banner, the listen button, the chest, the new badge, the week card, the
  credit) and L's sizes (§13.2): no colour but white, no weight above 600 or
  below 400, no token set again but L's `--ctl` (`tests/styles.test.js`).
  The main button is blue, square-cornered (16 px) with a 5 px lower edge that
  goes down when pressed; a second one is white. A button carries words only.
  The printables keep the squared paper, to match the printed sheets. The plan
  page keeps its own look (§14).
- **One primary button per item: „Toliau“** (no separate check/next pair).
  Auto-checked items (`quick_math`, `number_input`, `choice`, `compare`,
  `match`): pressing it checks the answer. Correct → the band „Teisingai“ and
  advance at once. Wrong → the anti-guessing retry flow in §7.3 (an item with
  `steps`: 2 attempts, then the solution in steps and a similar task; without:
  up to 4 attempts, no answer reveal until the 4th; a `choice` of two or three
  options: 1 attempt). It stays disabled until there
  is something to check (a typed value, a selected option, all pairs made);
  Enter on an empty numeric field shows „Įrašyk atsakymą“ and never records
  anything. Self-marked items (`open_schema`, `printable`) keep their single
  „Padariau ✔“ and `passage` its single „Toliau“, which advance directly.
  Enter = the item's primary button.
- **One task visible at a time**, the place in the set shown as
  „5 užduotis iš 12“ plus a thin progress bar. Only tasks count: an item that
  ends right or wrong (`NMPPResults.isTask`). On a text to read, a rule card, a
  sheet to print, reading aloud and tracing the place is empty. Its last number
  is the count on the end screen (`tests/results.test.js`). Minimal decoration overall — the only
  animation is the brief reward feedback in §7.1; the trainer makes no sound
  of its own (L's read-aloud speech, §13.3, is separate).
- **Header**: only the `⭐ n` stars badge, on the right: 17 px in the ink
  colour; the header is at least 36 px high. It (and the header)
  is hidden until the server has given a number, and during a test (§7.5).
  No switch between the children and no sound button (removed 2026-12-17,
  brief `TEST-1-test-mode`); the plan page keeps its own switch.
- First and last items of a set should be easy (the parent/Claude curates this;
  the app just renders in array order — do not shuffle).
- A visible but calm elapsed-time indicator on H's page, „Laikas 6:40“ (no
  countdown pressure), used to
  fill `duration_seconds` and per-item `seconds`.
- End screen, the same for a practice set and a test (§7.5), in this order:
  1. the sky with the child's animal (H's penguin, L's flamingo: the map
     `ANIMAL` in `app.js`);
  2. the title: „Matematika atlikta“, „Lietuvių kalba atlikta“ while sets of the
     day are left, „Šiandien atlikta“ when none is;
  3. „Teisingai atlikai 10 užduočių iš 12.“;
  4. a numbered circle for every task, green when right, and their legend;
  5. one small line „⭐ +22“: this set's stars plus the chest's when it gave
     stars; on a replay „Šio rinkinio žvaigždutės jau įskaitytos“ in its place;
     „Dviguba diena ×2“ small under it on a doubled day only;
  6. one main button. Sets left (server `week_status`, falling back to this
     device's saved sets offline): the first of them, „Pradėti matematiką“,
     „Pradėti lietuvių kalbą“, „Pradėti anglų kalbą“, for another subject
     „Pradėti: {its name}“; more than one left: the others are second buttons
     under it. None left: „Baigti“, which opens the child's day plan
     (`planas/?who=h|l`). The words are `NMPPGames.endWords`. The focus is on
     the title and Enter presses none of them, so an Enter held from the last
     task skips nothing;
  7. „Tavo atsakymai“, „Paspausk užduotį ir pamatysi sprendimą.“: every task
     with its mark and word; a press opens the task, „Tavo atsakymas“,
     „Teisingas atsakymas“ and the steps or the explanation;
  8. a new badge (§7.1), the week card on its day (§7.2), and the credit
     „Gyvūnai: Fluent Emoji“, a link to `look/animals/LICENSE.txt`.

  The end screen appears only after the `results`
  row is saved: a failed save shows „Atsakymai dar neišsaugoti.“ with
  „Bandyti dar kartą“, keeps the row in localStorage (`nmpp:unsaved:{learner}:{set}`)
  and retries on the button, on reconnect and on the next page load
  (`NMPPGames.flushPending`), then calls `record_progress` (a chest it rolls
  is shown by the pending-chest path). A reload while the row is still
  unsaved reopens the retry screen; the set is never restarted over it.
- **Right and wrong** (`look/results.js`), never by colour alone:
  - right: a green ring with ✓ and „Teisingai“, the band of §7.1;
  - wrong with a try left: the answer the child gave (the field, the chosen
    option, tile or cell, the pairs) has a soft red edge and fill until it is
    changed; under it one line without a ring, „Neteisingai.“ in red and then
    the line of the strings below;
  - wrong with no try left: in place of the answer's controls one line, a soft
    red ring with ✕, the child's answer and „neteisingai“; then the solution, a
    soft panel without a border: „Teisingas atsakymas“ and the value, then the
    steps under „Žiūrėk, kaip sprendžiama:“ or, without steps, the `hint` as the
    explanation; then „Toliau“. The table of `line_find` stays, locked, with the
    wrong and the right cell marked. A letter or eye exercise keeps its result
    line and shows the mark and the word under it.
- A wrong auto-checked answer follows the anti-guessing retry flow (§7.3) — 1 attempt for a `choice` of two or
  three options, 2 with `steps`, otherwise up to 4, before the answer is ever shown, then move on and record as
  incorrect.
- Number fields show no small up and down arrows; they stay
  `type="number"`, so a tablet opens its number keyboard.
- The small quiet buttons („Užuomina“, „Taisyklė“ of §7.3) are at least 44 px
  high on H's page and 56 px on L's.
- Responsive: must work on a tablet and a laptop.

### Lithuanian UI strings

- Loading: `Kraunama…`
- No tasks today: `Šiandien užduočių nėra. Laisva diena!` (under the sky with the child's animal, as on the end screen)
- Next: `Toliau`
- Right answer: `Teisingai`
- Wrong answer with a try left: `Neteisingai.` and after it, in the same line, the retry prompt:
- Retry prompt (`word_gap`/`syllable_build`, §13.4): `Pabandyk dar kartą.`
- Retry prompt (`line_find`, §5.7): `Dar kartą. Vesk pirštu per eilutę.`
- Retry prompt (§7.3 — quick_math/number_input/choice/compare/match) in `matematika`, H: `Dar kartą. Skaičiuok sąsiuvinyje.`; L: `Dar kartą. Skaičiuok ant lapo.`
- Retry prompt (§7.3) in `lietuviu` on a task that belongs to a text, either learner: `Dar kartą. Paskaityk tekstą.`
- Retry prompt (§7.3) everywhere else, either learner: `Dar kartą. Pagalvok ramiai.`
- The rule card again (§7.3): `Taisyklė`, closed with `Grįžti`
- Worked solution (§7.3): `Žiūrėk, kaip sprendžiama:`
- Similar task (§7.3): `Dabar pabandyk panašią`
- Empty answer nudge: `Įrašyk atsakymą`
- Wrong answer with no try left: the answer and `neteisingai`; the solution (§7.3): `Teisingas atsakymas` and the value
- Self-mark done: `Padariau ✔`
- Hint: `Užuomina` (§7.3 types: only after the first wrong try)
- End screen: `{Dalykas} atlikta` or `Šiandien atlikta` / `Teisingai atlikai {n} užduočių iš {m}.`
- Compare buttons: `<` `>` `=`
- `sentence_read` (§13.8): `Perskaityk:`, `Atgal`, `Pažiūrėti sakinį dar kartą`, the answers `Taip` / `Ne`, the question when none is given `Ar tai tiesa?`; a wrong pick with a try left: `Neteisingai. Perskaityk sakinį dar kartą.`; its row in the week card: `Sakinių skaitymas`

## 7.1 Rewards

Light gamification, kept calm and non-punishing — nothing here changes how
an item is checked or scored; it only adds positive feedback on top.

**Per-answer praise.** When an auto-checked or self-marked item is recorded
correct, show a brief soft green band at the top: the green ring with ✓ and the
word „Teisingai“ (`NMPPResults.right`), for ~800ms. No sound (see **Sound**
below).
Stars per item: first-try correct → 2 ⭐, correct on any later retry → 1 ⭐
(how many retries an item allows before giving up depends on its type —
§7.3 for the five anti-guessing types, §13.4 for L's own types).
Wrong answers never show a star count or a 0 — same "no harsh feedback"
rule as everywhere else in the app.

**End screen.** Its order is in §7. The rewards on it:
- total ⭐ earned in this set plus the chest's stars, as one small line
  („⭐ +26“; „Dviguba diena ×2“ small under it when it applies),
- a short CSS-only confetti burst (≤1.5s, skipped under
  `prefers-reduced-motion: reduce`),
- no streak line since 2026-12-21 (brief `LOOK-1-trainer-look`, amendment);
  the streak is still counted and saved as before: consecutive *scheduled* days
  (i.e. days that had a `task_sets` row) with at least one completed set,
  walking back from today; today counts only once it is done (an unfinished
  today is skipped, so finishing a missed day via `?date=` first keeps the
  streak); a day with no task_set at all is simply skipped, not counted as a
  break,
- any badge newly earned in this set (see below).

**Persistent progress.** A single-row `progress` table holds lifetime
`total_stars`, `streak`, and `badges` (jsonb array of badge keys). Anon may
only `select` it — the only way to change it is the
`record_progress(set_id uuid)` RPC, called once per completed set right
after the `results` insert. The RPC is `security definer` so it can read
`results`/write `progress` despite anon's normal RLS, and it recomputes
*everything* from the saved `results` row: stars are clamped per answer (a
correct answer is worth 1 or 2, anything else 0, whatever the client wrote),
the streak and badge thresholds are recomputed server-side, and
`results.stars_credited` stops a second call for the same set from
crediting twice. It returns `total_stars`, `streak`, `badges`,
`new_badges` (earned by this call) and `set_stars` (credited for this set).
`add_stars(set_id, stars)` remains as a thin wrapper for older clients (the
stars argument is ignored). "Today" is Vilnius-local. A small header badge
`⭐ 142` (the lifetime total) shows on every page load, updated in place
after each completion. The end screen shows the set's stars (plus the
chest's), any new badges, and the confetti; the running total is the header
badge's (no „Iš viso“ line on the end screen since 2026-12-21).

A set earns stars once: the first completed (non-interrupted) result that `record_progress` credits pays out, and a replay of the same set earns 0 stars, no chest and no „Dviguba diena“ multiplier (the end screen says the stars were already counted); past extra stars are not taken back.

**Badges** (Lithuanian names, stored by key in `progress.badges`, shown once
on the end screen the set they're first earned, as a line of words,
„Naujas ženkliukas: {name}!“; the emoji below are not shown):

| key | name | condition |
|---|---|---|
| `pirma_savaite` | 🌟 Pirma savaitė | 5 completed sets, lifetime |
| `daugybos_meistras` | 🧮 Daugybos meistras | 20 correct `quick_math` answers, each under 5s, lifetime |
| `be_klaidu` | 🎯 Be klaidų | any one set with 100% of its auto-checked items correct |
| `savaites_ugnis` | 🔥 Savaitės ugnis | streak reaches 5 |

**Sound.** None. The header sound toggle, the tick on a correct answer and
the completion chime were removed on 2026-12-17 (brief `TEST-1-test-mode`);
an old `nmpp:sound-on:{learner}` value in `localStorage` is ignored.

The end screens' outbound celebrate link was removed on 2026-12-21 (brief
`LOOK-1-trainer-look`, its „Švęsk su Scoop“ button); nothing takes its place.

## 7.2 Weekly stats (Saturday end screen)

`weekly_stats()` is a `security definer` RPC (anon may execute it) that
returns **aggregates only** for the last 7 Vilnius-local days — never raw
answers, item ids or per-item data. It counts completed (`interrupted =
false`) sets whose `scheduled_date` falls in the window, and only
auto-checked answers (`correct` is a boolean) count as "items". It returns
one jsonb object:

| key | meaning |
|---|---|
| `sets_completed` | completed sets in the window |
| `total_items`, `correct_items`, `accuracy_pct` | auto-checked items, how many were right, rounded % (null if none) |
| `avg_seconds_per_item` | mean seconds over those items |
| `stars_earned` | stars in the window, clamped like §7.1 (1–2 per correct answer) |
| `best_day` | `{date, dow, accuracy_pct, total}` — highest accuracy (ties: more items) |
| `fastest_day` | `{date, dow, avg_seconds}` — lowest mean seconds per item, preferring days with ≥5 items |
| `by_type` | `[{type, total, correct, accuracy_pct}]`, most items first |
| `by_day` | `[{date, dow, total, correct, accuracy_pct, avg_seconds}]`, `dow` is ISO 1=Mon…7=Sun |

**Card.** When the completed set's `scheduled_date` is a Saturday, the end
screen also shows a „Tavo savaitė“ card (fetched alongside
`record_progress`; if it fails or there is no data, the card is simply
omitted). Child-friendly Lithuanian, e.g. `Išsprendei 112 užduočių`,
`Teisingai — 81 %`, `Tiksliausia diena — trečiadienis` (the fastest day is not
named, so speed is not praised; `fastest_day` stays in the answer unused),
average seconds per item,
the week's stars, and accuracy per item type. Plus a plain inline-SVG bar
chart (no library) of items solved per day, one bar per school day
**Pr–Še** (Mon–Sat, six bars), with `role="img"` and an `aria-label` that
spells out the numbers. Noun forms follow Lithuanian number agreement
(1 užduotį / 2–9 užduotis / 10–19, 20… užduočių).

## 7.3 Anti-guessing retry flow

Applies to `quick_math`, `number_input`, `choice`, `compare`, `match` only
(for either learner — these five are shared code, so this also governs
`choice` when it's used as a reading-comprehension question on
`/l/uzduotys/`). `open_schema`, `passage`, `printable` are unaffected, and so
are L's own item types `syllable_build`/`word_gap`/`read_aloud`
(§13.4), which keep the older one-retry flow (§7, `submitAttempt`): the
second wrong try records the item and shows the same solution. Still one button, „Toliau“.
`sentence_read` (§13.8) is outside this flow too: it has its own tries and no
think-lock, hint button, `steps`, `again` or rule-card button.

**Think time.** For `number_input`, `quick_math` and `compare` only,
„Toliau“ is disabled for 6s after the item renders — a thin progress line
under the button fills over that time, no countdown numbers. `choice` and
`match` have no delay.

**Hint only after a wrong try.** On these five types the „Užuomina“ button
(when the item has a `hint`) appears only after the first wrong try, never
before an answer was given. This holds for every item of these types, old
sets too.

**A `choice` of two or three options: 1 attempt** (brief
`REVIEW-1-small-fixes`), because a second try there is a guess. The wrong
answer ends the item at once and leads where the last wrong try of the item
leads below: its `steps` and the similar task, or the right answer with the
`hint`. A similar task that is such a choice has one try too. Recorded as any
wrong item, with `attempts: 1`. Four or more options and the other types keep
their tries.

**First wrong try** (every other item): the child stays on the item. The
wrong answer stays where it is, in soft red, until the child changes it, and
„Toliau“ waits for that change, so the same answer cannot be sent twice (the
correct answer is never revealed early). Under it stands „Neteisingai.“ and a
retry line. The retry line follows the set's subject
(`NMPPGames.retryLine`): in `matematika` „Dar kartą. Skaičiuok sąsiuvinyje.“
for H and „Dar kartą. Skaičiuok ant lapo.“ for L; in `lietuviu`, when the task
belongs to a text (its `passage_ref` is on the screen), „Dar kartą. Paskaityk
tekstą.“; everywhere else „Dar kartą. Pagalvok ramiai.“
Locked types re-apply the 6s think-lock before the next attempt can be
submitted.

**An item with `steps` (§5): 2 attempts, then the solution, then a similar
task.** The second wrong try ends the item: it is recorded incorrect, and the
item shows the child's answer marked „neteisingai“, then the solution (§7):
„Teisingas atsakymas“ with the correct answer, then the steps under „Žiūrėk,
kaip sprendžiama:“. „Toliau“ opens after 6 seconds
(a thin bar fills meanwhile; both learners). When the item has a valid
`again`, „Toliau“ then opens the similar task, headed „Dabar pabandyk
panašią“, rendered as an item of the same type: two tries (one for a choice of
two or three options; one retry, the same retry line and think-lock); right → the band and on; after the
second wrong one its own `steps` (6 s, as above) or, without them, its answer
(„Toliau“ at once), then on. The similar task shows no stars, has no hint,
adds no answer of its own and changes no count: its outcome is kept inside the
first item's saved answer as `again: {answer, correct, attempts, seconds}`.
A correct second try on the item itself is 1 ⭐ and has no steps and no
similar task.

**An item without `steps`: up to 4 attempts** (old sets work unchanged). Only
after the 4th wrong attempt does the item show the child's answer marked
„neteisingai“ and „Teisingas atsakymas“ with the correct answer, plus `hint` (if the item has
one) as a one-line explanation, and „Toliau“ unlocks immediately — one more
press just advances, it doesn't check anything further.

**The rule card stays within reach.** When a set opens with a rule card (its
first item is an `open_schema` without `answer.value`, `NMPPGames.ruleCard`),
every later item and similar task has a small „Taisyklė“ button at the top. It
shows the same card (text, instruction, picture; no hint link) in place of the
task, whose hint and retry line are hidden with it;
„Grįžti“ (or Enter) goes back to the task as it was left, with what was typed
or chosen. Nothing is saved or counted for it; the clock of the task runs on.
Not in test mode.

**Reload.** The set resumes from the answers saved on the device (§4). An
item whose answer is already saved is never shown or saved again: a reload
after it ended moves on to the next item, or — if it ended on its steps, has
a similar task and that has no outcome yet — restarts the similar task
(`NMPPGames.resumePoint`). A reload in the middle of an item starts that item
again; nothing of it was saved yet.

The rules (tries, shapes, the retry line, where a set resumes) are pure
functions in `games.js`, tested in `tests/games.test.js`.

**Adaptive lock (H's page only).** The 6 s lock above is the *default*.
While nothing in the current set has gone wrong on a first attempt, a fresh
`quick_math` / `number_input` / `compare` item has **no lock** (0 s: no bar, the
button works as soon as there is an answer). From the first wrong first attempt
in the set, **every remaining item** gets the full 6 s with the same bar. A
retry after a wrong attempt always re-locks for 6 s, exactly as before, and the
4-attempt flow and the `rushed` flag are untouched. The state is derived from
the answers already saved for the set (`correct === false` or `attempts > 1`),
so reloading the page mid-set keeps it. L's page is unchanged: always 6 s.

**Scoring.** Correct on attempt 1 → 2 ⭐ (unchanged from §7.1). Correct on
a later attempt (the 2nd with `steps`, the 2nd–4th without; a choice of two or
three has none) → 1 ⭐. Never
correct → 0 ⭐, not shown (same "no harsh feedback" rule as everywhere else),
and the item doesn't count toward `correct_count`. The similar task never
changes stars, the chest, the streak, `correct_count`, `total_autochecked`,
`record_progress` or the stats: they read `answers[]` entries and their
`correct` / `stars`, and the outcome is one more key inside an entry.

**Recorded per item**, alongside the existing `item_id`/`answer`/`correct`/
`seconds`/`stars` (§4/§7.1): `attempts` (1–4, 1–2 with `steps`: how many real checks it took)
and `first_answer` (the shape returned by the item's own `evaluate()` —
e.g. `{value: 5}`, `{index: 1}`, `{pairs: [...]}` — whatever was submitted
on attempt 1, even though `answer` itself always ends up holding the
*final* submission). Additionally, `rushed: true` is set when the first
attempt arrived under 4s after the item rendered *and* was wrong — a quiet
signal for the weekly feedback loop, never shown to the child. (In
practice this can only fire on `choice`/`match`, since the three locked
types can't submit before 6s.) No schema change: these are just additional
keys inside the existing `answers[]` jsonb, and so is `again` (above).

## 7.4 Treasure chest

The `⭐ n` stars badge is the currency, the same for both learners.

**Chest.** Both learners get one treasure chest after a completed set
(shown after the final item, before the stats/end screen). It is not shown
for interrupted sets (the abandoned-session flush never calls
`record_progress`, and the RPC skips a chest for `interrupted = true`), nor
for a set that already got one — `record_progress` rolls a chest only if no
other `results` row for that `task_set_id` has `chest_reward`, so replaying a
rewarded set gives nothing.

- **UI.** „Rinkis skrynią“, a large closed chest (inline SVG, no external
  image) and three buttons „1“ „2“ „3“ (88×72px, keyboard reachable; focus
  starts on the title so a held Enter can't open one). Tapping one calls
  `open_chest`; the lid opens (CSS, disabled under `prefers-reduced-motion`)
  over a soft glow, and the whole chest stays inside its picture, open or
  closed. The chosen number stays full blue with no ring, the other two fade,
  and none can be pressed again. The title becomes „Atidaryta“ and the reward
  is shown in ink at the title's size, star first: „⭐ +5“, or the doubled
  day's words. Then comes „Toliau“, the main button; the focus goes to the
  title, not to the button, so no focus ring shows after a tap, and Enter
  still presses it. „Toliau“ leads to the
  end screen, whose „⭐ +N“ includes the chest's stars (no chest
  line; the header shows the updated total). If the
  RPC fails the child can retry, or „Praleisti“ (the chest stays unopened
  server-side).
- **Rewards (weights).** `+1 ⭐` 50 %, `+3 ⭐` 30 %, `+5 ⭐` 12 %, „Dviguba diena“
  8 % (the next scheduled day's sets earn 2× stars; text „Dviguba diena rytoj“,
  or „Dviguba diena pirmadienį“ when the next day isn't tomorrow — no Sunday
  sets). The ×2 applies to the stars of the answers in the sets scheduled that
  day (shown as „⭐ +6 · Dviguba diena ×2“), not to chest stars.
- **Rolled at completion, not at the tap.** `record_progress` pre-rolls three
  rewards from `md5(result id || ':' || slot)` and stores
  `results.chest_reward = {"rolls":[r1,r2,r3]}`. Button N always opens roll N,
  so the choice is real but cannot change the outcome, and a refresh cannot
  re-roll. The client only learns what is inside when it opens it.
- **Writes only via RPC.** `open_chest(p_set_id, p_pick)` (security definer)
  records `pick`/`reward`/`opened_at` in `chest_reward`, then credits
  `progress.total_stars` or sets `progress.double_on` to the next non-Sunday
  date. It is idempotent: a repeat call (double-tap, retry) returns the
  stored reward and pays nothing more. `anon` has **no INSERT grant** on
  `results.chest_reward`, `stars_credited` or `stars_multiplier`
  (column-level grants, §6), so the client can't write a reward itself.
- **Reload.** After the final item the page stores
  `nmpp:chest:{learner}` = set id; if the page is reloaded before the chest is
  opened, `chest_ready(set_id)` says it is still unopened and the same chest
  is shown again (then a short finish screen: the sky with the child's animal,
  „Šiandien atlikta“ and one big line with the chest's reward, „⭐ +3“ or the doubled
  day's sentence; no „Iš viso“ line). Opening clears the marker.
- **Stats.** `weekly_stats().stars_earned` = answer stars × the day's
  multiplier (`results.stars_multiplier`) + opened-chest stars.

## 7.5 Test mode

For a set that is a test (§5.9), on both trainer pages; the screens are in
`test-mode.js`. A set without `test_start` behaves exactly as before.
During the test (start, tasks, the end question, „Laikas baigėsi“) the whole
header is hidden, stars too; it comes back with the result and for any normal
set.

1. **Start**: the title (`prompt`), the text, „20 užduočių · 30 taškų · 60
   minučių“ (counted from the tasks, Lithuanian number forms) and „Pradėti
   testą“. The time starts there; nothing is saved before it.
2. **A task a screen**: „3 užduotis · 2 taškai“, the picture (§5.3), the
   prompt, the answer field. A task with `passage_ref` has its text beside it
   on a screen at least 900 px wide (the page widens) and above it on a
   narrower one; the text is open. „Atgal“ and „Toliau“ (Enter). An answer may
   be left empty and changed until the end; going back shows what was given. A
   number field takes what `Number()` takes, as a normal item; a choice can be
   changed; a match pair can be undone (✕). Nothing says right or wrong: no
   praise, sound, stars, think-lock, retry line or hint.
3. **The row of numbers** 1…n above the task, a press goes to that task. Empty:
   dashed border. Answered: solid border, tinted, a dot under the number.
   Current: thick dark border, bold, a bar under it (`aria-current="step"`).
   Wraps on a narrow screen; every number is at least 44 × 44 px, its text at
   least 16 px. A match counts as answered only
   when every pair is made.
4. **Time left**: „Liko 43 min“, whole minutes rounded up; in the last 5
   minutes bold, nothing flashes. Only time with the page open counts: the page
   adds the real time between its one-second ticks (at most a minute at once,
   for a sleeping device) and saves it with the answers every 5 s, at every
   answer and when the page is hidden. A reload goes on at the same task with
   the same time left. At 0 the test ends by itself: „Laikas baigėsi“, then
   the save.
5. **End**: „Baigti testą“ after the last task and beside the numbers. It first
   asks „Ar baigti testą?“ with „Dar 3 užduotys be atsakymo“ (or „Atsakei į
   visas užduotis.“), „Grįžti“ and „Baigti“.
6. **Result**: the normal save path (§7: retry, the unsaved row, then
   `record_progress`), the chest and the stars as for any set, then the end
   screen of §7. It counts tasks: a task is right when it got all its points
   (`NMPPResults.mark`), an empty one is „neatsakyta“. No points on it; they are
   saved as below and shown to a parent on the plan page.

**Saved.** One `results` row as for any set. `answers` in the items' order,
one per task: `{item_id, answer, correct, seconds, attempts: 1, points,
max_points, stars}`. `answer` has the normal shape (§5); an empty one (and a
match with pairs missing) is `null` with `correct: false` and `skipped: true`.
`points` = `max_points` when right, else 0; `stars` = `points`; `seconds` = the
time on the task over all visits; `duration_seconds` = the time with the page
open. While the test runs the device keeps
`nmpp:progress:{learner}:{set}` = `{test: true, current, responses, ms,
elapsedMs, answers, lastElapsedMs, …}`, where `answers` is already the shape
above, so an unfinished test of an earlier day is flushed as interrupted like
any set.

## 8. Pages / routes

- `/` (index.html): today's task sets (usually one). If both subjects exist for
  today, show subject picker first.
  - `?date=YYYY-MM-DD` (also on `/l/uzduotys/`) opens that day's set(s) instead of
    today's — a catch-up for a missed day. A date before today shows a small
    „Praleista diena: {date}“ banner; today's date, a future date or anything
    that isn't a real calendar date behaves like no parameter (RLS still hides
    sets beyond tomorrow). Results are written normally (`task_set_id` links
    them to that day's set, so stars, streak and the §7.4 chest all apply). A
    catch-up load does not flush today's unfinished session as interrupted and
    leaves a pending chest alone.
- `/results.html` (optional, nice-to-have): parent view, reads via pasted
  service key kept only in memory — SKIP if RLS makes this awkward; parent can
  use Claude chat instead.

### 8.1 The old timetable addresses

`/h/` and `/l/` were weekly school timetables until 2026-12-24 (decision #24,
brief `WEEK-1-timetable-pages-off`). A child's day is shown only on the plan
page (§14); the two addresses stay so that bookmarks and home-screen icons
work:

- `/h/` → `/planas/?who=h`, `/l/` → `/planas/?who=l`. `?date=YYYY-MM-DD` is
  carried over when it is a real calendar date; a broken date, any other
  parameter and the `#…` part are dropped.
- `to-plan.js` does it with `location.replace`, so the old address does not
  stay in the history. Without scripts a `<meta http-equiv="refresh">` (inside
  `<noscript>`, so it cannot overtake the script) opens the plain address of
  that child, and the page shows one link, „Atidaryti dienos planą“.
- Their Content-Security-Policy allows scripts of this site and nothing else.
- The week's lesson times stay in the repo as data, `timetable/h.json` and
  `timetable/l.json` (`{note, days, slots}`, the constants of the old pages,
  Vilnius times). They are not published (§8.4). The sibling repo's
  `config/timetable.json` is made from them.

`trainer_week_status` (§6) stays: the trainer's end screen (§7) reads it. It
returns, as `days`, only `{date,total,done,correct,scored,subjects}` per day
(14 days back to tomorrow; `done` = sets with a non-interrupted result,
`correct`/`scored` = `correct_count`/`total_autochecked` of each set's first
completed result), with `subjects: [{subject,done,correct,scored}]`.

### 8.2 Cache busting and the version string

A tablet kept serving an old `app.js` for days, so every deploy stamps a
version into the site:

- `.github/workflows/deploy.yml` runs `scripts/stamp-version.py <commit sha> _site`
  on the built site folder (§8.4). It appends `?v=<7-char sha>` to **every local
  `<script src>` and `<link rel="stylesheet">`** in every `.html` (CDN/font URLs
  untouched), writes the sha into each page's footer (`data-html-version`) and
  into `app.js` (`APP_VERSION`), and **fails the deploy** if any local asset was
  left unstamped or a constant was not replaced. Sources keep the placeholder
  `__APP_VERSION__`, which shows as „dev“ when served locally.
- Both trainer pages carry `<meta http-equiv="Cache-Control" content="no-cache">`.
  Browsers largely ignore that for plain files, so the `?v=` URL is the real fix;
  GitHub Pages sets its own `Cache-Control` on the HTML (≈10 min), after which a
  stale page re-fetches and picks up the new `?v=` assets.
- The footer reads „Versija abc1234“ — the version of the **`app.js` that is
  actually running**. If an old script is served next to a new page it reads
  „Versija abc1234 (puslapis def5678) — perkrauk puslapį“.

### 8.3 What the trainer pages may load

Both trainer pages carry a Content-Security-Policy; everything not named is
refused:

| what | from | why |
|---|---|---|
| scripts | this site; the one pinned address of `supabase-js` 2.118.0 on `cdn.jsdelivr.net` | the app; the database library (also checked by its `integrity` hash) |
| styles | this site, `fonts.googleapis.com` | `look/tokens.css`, `look/base.css`, `look/tasks.css`, then `styles.css`; the fonts' stylesheet |
| fonts | `fonts.gstatic.com` | Figtree, Atkinson Hyperlegible Next |
| connections | `*.supabase.co` | the database |
| pictures | this site | the children's animals (`look/animals/`) |

No inline script or style: a script that needs a style value sets it through
`element.style`, never in a `style="…"` attribute. The read-aloud voice is the
browser's own and loads nothing through the page. A new version of the library
changes its address in the policy too.

### 8.4 What is published

`scripts/build-site.py` copies the site's files into `_site/`, and only that
folder is published. The list is in the script: a new page, script or folder is
served only once it is added there. The build fails if a listed file is missing
or if a page's `src`/`href` points at a file that is not published. Pull
requests run the same build with `config.example.js`. The workflow's actions
are pinned to full commit ids.

## 9. Repo layout & deliverables

```
/
├── index.html
├── app.js
├── look/                # the shared look, a copy made by a script, never edited here (§7)
├── styles.css           # the trainer's own screens and L's sizes, after look/*.css
├── config.js            # SUPABASE_URL + anon key (gitignored template: config.example.js)
├── supabase/
│   └── schema.sql       # tables + RLS policies from §4/§6
├── seed/
│   └── week1.sql        # INSERT of week-1 task_sets (see §10)
├── tests/               # unit tests; look.walk.mjs walks every screen in Chrome with made-up sets (fixtures/)
├── SPEC.md              # this file
└── README.md            # setup: create Supabase project, run schema.sql, fill config.js, enable GitHub Pages
```

Claude Code should:
1. Scaffold the repo per above.
2. Create the new Supabase project `nmpp-trainer` (via Supabase MCP or CLI),
   apply `schema.sql`, apply RLS.
3. Insert seed week (§10), fill `config.js`, verify end-to-end locally.
4. Set up GitHub Pages deployment.

## 10. Seed content (week 1, Monday, matematika)

Use this as `task_sets` row (`scheduled_date` = next Monday, `subject` =
`matematika`, `phase` = 1, `title` = `Skaičiaus sandara`):

Items (order matters — easy start, strength-based end):
1. `quick_math` ×6: `2×5`, `10×3`, `5×4`, `2×9`, `10×7`, `5×6`.
2. `number_input` ×4 „skaitmenų namai“: e.g. `Kiek ŠIMTŲ skaičiuje 3 507?` → 5;
   `Kiek DEŠIMČIŲ skaičiuje 4 070?` → 7; `Kiek TŪKSTANČIŲ skaičiuje 6 005?` → 6;
   `Kiek VIENETŲ skaičiuje 999?` → 9.
3. `compare` ×4: `2340 ? 2430`, `5067 ? 5607`, `8990 ? 9089`, `4004 ? 4040`.
4. `match` ×1: SUMA/SKIRTUMAS/SANDAUGA/DALMUO ↔ `12 + 4` / `12 − 4` / `3 × 6` / `18 : 3`.
5. `open_schema` ×1: `Laive plaukė 24 keleiviai. Audrų saloje išlipo 8, o įlipo 5 nauji. Kiek keleivių plaukia toliau?` with `answer.value` = 21 and instruction to draw a schema in the notebook first.

## 11. The Claude feedback loop (document in README)

Weekly, in Claude chat (Supabase MCP connected):
1. Claude reads last week's `results` joined with `task_sets`.
2. Produces insights: accuracy by item type/topic, time per item, interrupted
   sessions (attention), retry patterns.
3. Generates next week's `task_sets` rows (JSON per §5) and inserts them.

Design consequence: **the items JSON contract in §5 is the API** — keep it
stable and versionless-tolerant (unknown fields ignored).

## 12. Acceptance checklist

- [ ] Opening the page on a day with a seeded task set shows tasks one-by-one, in order.
- [ ] Wrong answer on `quick_math`/`number_input`/`choice`/`compare`/`match`
      → up to 4 attempts, answer never revealed early, no harsh feedback;
      exhausted → reveals the correct answer + hint and records incorrect
      (§7.3). `open_schema`/`passage`/`printable`/L's own types (§13.4)
      unaffected.
- [ ] Submitting writes one `results` row with per-item seconds and total duration.
- [ ] Reload mid-session restores progress (localStorage autosave).
- [ ] Anon key cannot read `results` or future (`> tomorrow`) `task_sets` (test via curl).
- [ ] A `task_sets` row inserted via SQL with a new/unknown item type does not crash the page.
- [ ] Lighthouse accessibility ≥ 95 on index.

## 13. L reading trainer

A second learner: L, age 7, 2nd grade, works on iPad (mostly alone).
Focus areas: blending syllables into words, and reading comprehension —
distinct from H's NMPP maths/language prep, sharing the same app and
database.

### 13.1 Data model

`task_sets` and `results` both gain:

```sql
learner text not null default 'h' check (learner in ('h','l'))
```

`task_sets`'s uniqueness moves from `(scheduled_date, subject)` to
`(scheduled_date, subject, learner)` — each learner can have their own row
for the same day/subject (L's reading sets use `subject = 'lietuviu'`,
same as H's language-prep days; the two no longer collide).

`progress` (§7.1) moves from a single fixed row (`id = 1`) to one row per
learner: `progress.learner text primary key` in place of `id`. Stars,
streak and badges are entirely independent per learner —
`record_progress(set_id)` derives the learner from the set's `task_sets`
row (never trusted from the client) and scopes every computation
(streak walk, `pirma_savaite`/`daugybos_meistras`/`be_klaidu`/
`savaites_ugnis` badge conditions) to that learner.

**RLS is unchanged.** Neither existing policy discriminates on `learner`:
`task_sets` read and `results` insert were already open to anon subject to
their existing predicates, which don't mention `learner`; `progress` read
was already `using (true)`, which covers both learners' rows. The page
itself filters by learner client-side (`.eq('learner', ...)`); `learner`
is not a security boundary, `scheduled_date` still is.

### 13.2 Page

`/l/uzduotys/` (`l/uzduotys/index.html`) — same shell/behavior as `/` (today's task
sets, one item at a time, localStorage autosave, abandoned-session flush),
scoped to `learner = 'l'`. Both `/` and `/l/uzduotys/` load the same
`app.js`; the page sets `window.NMPP_LEARNER = "l"` (`l/uzduotys/learner.js`)
before it loads
(default `"h"` if unset).

UI differences from `/` (`body.learner-l` in styles.css):
- One set of sizes, in `styles.css`; H has the shared ones of `look/`:

  | what | size |
  |---|---|
  | base text | 22px |
  | the main button | at least 76px high (`--ctl`), label 22px; 32px between the answers and it |
  | task text, a story's title and text, word tiles | 26px |
  | options and syllable tiles | at least 64px high, text 24px; other tiles and cells at least 64px high |
  | the text link, „Užuomina“, „Taisyklė“ | 19px, at least 56px high |
  | the place in the set | 19px |
  | the band, the hint's text, the wrong-try line | 22px |
  | the wrong answer's value | 28px |
  | the ring | 40px, its sign 21px; the legend's dots 16px |
  | end: the count line | 24px |
  | end: „Tavo atsakymai“ | 26px; a row's title 22px; words, legend, stars 19px |
  | an opened row, a solution | answers and the steps' title 19px; steps, the explanation and the task's text 22px |

- One item per screen (already true of `/`).
- The elapsed-time clock in the topbar is hidden (`#timer` stays `hidden`
  in the markup) — L's page shows no timer at all; `read_aloud` times
  her reading silently, word by word (§13.4).
- The band and end-screen stars/badges/confetti: identical
  mechanism to H (§7.1), just scoped to her `progress` row.
- The header holds only the stars badge, as on `/` (§7). The switch
  between `/` and `/l/uzduotys/` was removed on 2026-12-17 (brief
  `TEST-1-test-mode`).

### 13.3 Text-to-speech

`window.speechSynthesis`, Lithuanian only, L's page only (H never
gets TTS buttons). At boot, the page waits (up to ~1.2s, via the
`voiceschanged` event) for the voice list and picks a voice whose `lang`
starts with `lt`. If none is found, every 🔊 button across all item types is
simply not rendered — no broken/disabled buttons. When available: rate
`0.8`, `lang: "lt-LT"`, one shared utterance queue (`speechSynthesis.cancel()`
before each new one, so rapid taps don't queue up speech).

### 13.4 New item types

Renderer fallback rule from §5 still applies (unknown `type` → `open_schema`-
like), so these are additive.

**`syllable_build`** (auto-checked):

```jsonc
{ "type": "syllable_build",
  "data": { "syllables": ["ka","ma","ra"], "target": "kamara" },
  "answer": { "word": "kamara" } }
```

Syllable tiles rendered in shuffled order; tapping a tile appends it to a
word slot above (and disables that tile — each tile is a distinct instance,
so a repeated syllable has one tile per occurrence) and speaks it aloud
if TTS is available; tapping the slot removes the most recently added
syllable and re-enables its tile. "Toliau" checks the assembled word against
`answer.word` (enabled once at least one syllable is placed), using the same
one-retry flow as every other auto-checked type (§7). Recorded answer:
`{ word, attempts, errors }` — `attempts` counts tile placements/removals, a
rough measure of how much trial-and-error the blend took; `errors` counts
only the tile taps that put a syllable in a **wrong position** (not total
taps), so accuracy can be read off it. `data.syllables` is *not* assumed to
be in word order (real sets list them pre-scrambled), so the right syllable
for a position is derived from `target`: a tap is correct if some ordering of
the syllables that spells `target` has that syllable there. Each tap is judged
on its own — one misplaced tile doesn't turn every later tap into an error —
and the count accumulates across the item's retry. (If the syllables can't
spell `target` at all — an authoring slip — it falls back to "does the word
so far still start like `target`".)

**`read_aloud`** (non-scored — like `passage`/`open_schema`, `correct` is
always `null`, excluded from `total_autochecked`):

```jsonc
{ "type": "read_aloud",
  "data": { "title": "Katė ir pienas",
            "text": "Katė gėrė pieną. Ji buvo laiminga. ...",
            "syllables": "Ka-tė gė-rė pie-ną. Ji bu-vo lai-min-ga. ...",
            "day": 1 } }
```

Flow:
1. Tap-to-advance reading. Title, then `data.syllables` rendered as word tiles
   (hyphens stripped for the visible text; syllables alternate between the
   app's two brand colors, reset per word; the header toggle „Paprastas
   tekstas“ switches to plain text). At 26px+ the **current word** is
   highlighted (yellow tile with an ink outline, high contrast), starting with
   word 1. The big button reads „Pradėti“ at first and „Toliau“ after.
   - The first tap (on the text or the button) only starts the clock — the
     child then reads word 1 aloud.
   - Every later tap, anywhere on the text or on „Toliau“ (Enter works too),
     marks the current word read and moves to the next. One tap = one word;
     there is no way to skip ahead (taps within 250 ms of the previous one
     are ignored, and a held key does not repeat). Tapping after the last
     word ends the reading.
   - **The clock runs from the first tap to the last word's tap.** There is
     no visible stopwatch (§13.2's no-timer rule now has no exception — only
     a „3 / 18“ position counter) and no minimum-time lock.
2. Review screen, shown together: the same word tiles (still visible; words
   flagged slow get a dotted underline), „Ar buvo sunku?“ with three large
   buttons (`Lengva` / `Vidutiniškai` / `Sunku`), and a „Tėvai: pažymėti
   klaidas“ toggle — when on, each word tile becomes tappable (toggles a red
   underline). Tapping a difficulty button records the answer and advances
   (mark errors first, rate last). The manual `error_words` step is
   unchanged.

Recorded: inside `answer` — `{ seconds, word_count, words_per_minute,
self_rating, error_words }` — and, on the answer *entry* itself (alongside
`item_id`/`answer`/`seconds`/`stars`, the same place as §7.3's extras):

| key | meaning |
|---|---|
| `word_times` | `[ms, …]` — time spent on each word, in text order (`word_count` entries); consecutive taps' differences, first tap → word 1 done, … → last word done |
| `slow_words` | unique words whose time was **more than 2× the median** of this read's `word_times` — computed automatically, shown to the parent as a dotted underline, separate from the parent's `error_words` |
| `rushed` | `true` only if the **median** word time is under 500 ms (a tap-through without reading: an average hid it, one long pause lifted the mean over the old 300 ms limit); excluded from the weekly WPM average (§13.5) |

`seconds` (inside `answer`) is the reading time = `sum(word_times)` rounded to
whole seconds — the first-tap→last-word span, distinct from the generic
per-item `seconds` §4 records for every item type (which spans the whole item
including the review screen). `word_count` is the number of word tiles;
`words_per_minute` = `round(word_count / (sum(word_times) / 60000))`;
`self_rating` one of `lengva` / `vidutiniskai` / `sunku`; `error_words` the
parent-tapped words (empty array if the toggle was never used).

**Tap-through guard.** `rushed` is not a lock — nothing waits or is disabled;
it is only a data-quality flag so a child who taps straight through (a tapped-through "read") doesn't pollute the weekly WPM. The parent-marked `error_words`
and the `slow_words` of such a read are still stored.

**`word_gap`** (auto-checked, same shape/check as `choice`):

```jsonc
{ "type": "word_gap",
  "data": { "sentence": "Katė guli ant ___.", "options": ["stalo","stalas","stalą"] },
  "answer": { "index": 0 } }
```

Renders like `choice` (big option buttons, one-retry flow) with the
sentence as prompt and a 🔊 button beside it.

**`choice` after `read_aloud`**: the existing `passage_ref` mechanism (§5.1)
now also matches a preceding `read_aloud` item (by `id`), not just `passage`
— the referenced item's plain `data.text` (not the syllable markup) shows in
the same collapsible panel above the question. These comprehension
questions also get a 🔊 button on the question text (L's page only,
gated on TTS availability like every other 🔊 button).

### 13.5 `weekly_stats(learner)`

`weekly_stats()` → `weekly_stats(p_learner text default 'h')` — old
callers passing nothing still get H's stats. Every existing field is
now scoped to that learner. New fields (cheap to compute for anyone, just
empty for a learner with no matching item types):

| key | meaning |
|---|---|
| `avg_wpm_by_day` | `[{date, dow, avg_wpm}]` — mean `read_aloud` words/minute per day, **excluding** entries flagged `rushed` (§13.4); a day with only rushed reads has no entry |
| `syllable_build_accuracy_pct` | accuracy on `syllable_build` items in the window (from `by_type`) |
| `comprehension_accuracy_pct` | accuracy on `choice` items in the window (from `by_type`) |
| `top_error_words` | `[{word, count}]`, top 10, from `read_aloud.error_words[]` |

### 13.6 Seed content

One example set for testing on iPad: `seed/l-day1.sql`, `scheduled_date`
= the day it was applied, `subject = 'lietuviu'`, `learner = 'l'`,
`phase = 1`. 3× `syllable_build` (lapas/saulė/pienas), 1× `read_aloud`
("Katė ir pienas"), 2× `choice` comprehension questions with `passage_ref`
to the read_aloud item, 1× `word_gap` (the sentence from §5's own example).

### 13.7 Acceptance

- [x] `learner` column added to `task_sets`/`results`; `progress` is one row
      per learner; RLS policies unchanged.
- [x] `record_progress`/`weekly_stats` scoped per learner.
- [x] `/l/uzduotys/` renders today's L task set, one item at a time.
- [x] `syllable_build`, `read_aloud`, `word_gap` implemented per §13.4.
- [x] 🔊 buttons use `lt-LT` TTS, rate 0.8, hidden with no LT voice.
- [x] Header switcher on `/` and `/l/uzduotys/` (removed 2026-12-17, brief `TEST-1-test-mode`: the header shows only the stars).
- [x] Seed set applied for today; verified end-to-end.
- [x] Lighthouse accessibility ≥ 95 on `/l/uzduotys/` (100/100, and `/` unaffected — also 100/100).

### 13.8 `sentence_read`: one sentence a screen

Decision #25, brief `READ-7-sentence-screens` (its amendment 1 wins over its
text). For L's page; H's page shows it at its own base sizes.

```jsonc
{ "id": "s3", "type": "sentence_read",
  "data": {
    "part": "Perskaityk ir parodyk",        // optional: the name of the session's part
    "title": "Ežys ir obuolys",             // optional: only for the text panel (§5.1)
    "sentences": [                           // 1 to 12
      { "lines": ["Lapė norėjo", "obuolio."] }   // 1 to 4 lines, each a non-empty text
    ],
    "level": 1,                              // 1 (default) or 2
    "check": {                               // optional
      "kind": "options",                     // "yes_no" or "options"
      "question": "Ko norėjo lapė?",         // required for options; yes_no: „Ar tai tiesa?“ when absent
      "options": ["Grybo", "Obuolio", "Riešuto"],  // "options" only: exactly 3 texts
      "why": "Sakinyje parašyta: lapė norėjo obuolio."   // optional, one line
    }
  },
  "answer": { "index": 1 } }                 // with a check only; yes_no: 0 = „Taip“, 1 = „Ne“
```

One line of `lines` is one line on the screen and is **never broken by the
page**, so its length is the writer's: about 32 characters fit L's tablet and
about 21 a phone. A wrong shape (`NMPPGames.sentenceOk`) is shown as an unknown
type (§5). A `level` other than 2 counts as 1.

**Without a check** (a story): a sentence a screen, „Toliau“; from the second
sentence on a quiet „Atgal“ to its left. Not scored: `correct` is `null`, left
out of `total_autochecked`, no task for the place in the set.

**With a check**, asked about the last sentence (earlier ones are paged through
first):

- Level 1: the sentence, the question and the answers on one screen.
- Level 2: „Perskaityk:“, the sentence and „Toliau“; then the question and the
  answers without the sentence, and a quiet „Pažiūrėti sakinį dar kartą“ at the
  bottom left, which shows the first screen again.
- Picking an answer is the check; there is no „Toliau“ for it. `yes_no`: two
  equal option buttons side by side, one try. `options`: three, two tries.
- Right: the band „Teisingai“ (§7.1), then the next item.
- Wrong with a try left: the picked option is soft red and cannot be picked
  again; under the answers „Neteisingai. Perskaityk sakinį dar kartą.“; on level
  2 the sentence comes back.
- Wrong with no try left: the sentence and the question stay, the answers become
  the child's answer marked „neteisingai“, then the solution with `why` as its
  explanation, then „Toliau“ (the marks of §7).
- Stars as §7.3: 2, 1 or 0.

**The screens** (and those of a question whose `passage_ref` names such an item)
have no stars badge, no listen button, no clock and no picture. In the header's
place stands `data.part` on the left. The place in the set shows on an item with
a check. The end screen is the usual one; an opened row shows the sentence and
the question.

| on L's page | size |
|---|---|
| the sentence | 42px, weight 400, line height 1.5; 34px under 700px of width |
| the question | 32px, weight 600, 44px under the sentence |
| „Perskaityk:“, the wrong-try line | 24px |
| the part's name, the quiet buttons | 19px; the buttons at least 56px high |
| the column | at most 660px; the main button at its bottom |

**Saved** in the item's entry beside `item_id`, `answer`, `correct`, `seconds`,
`stars` (keys inside `answers[]`, no migration):

| key | meaning |
|---|---|
| `answer` | with a check `{ index }`, the last pick; without one `null` |
| `attempts`, `first_answer` | with a check: 1 or 2; `{ index }` of the first pick |
| `word_count` | words in all the item's sentences |
| `sentence_ms` | `[ms, …]`, one per sentence: its time on the screen until „Toliau“ or a pick; every further look is added to the same sentence. The time on the solution's screen is not counted: the item is already saved |
| `backs`, `looks` | presses of „Atgal“ and of „Pažiūrėti sakinį dar kartą“ |
| `fast` | `true` when the first pick came under 1 second after the answers first appeared; otherwise absent |

A question with `passage_ref` to such an item has `text_opens` (0 or more). None
of this is shown to the child, and no words-a-minute figure is made from it
(decision #12). A reload in the middle of an item starts it from its first
sentence with nothing of it saved.

The rules are pure functions in `games.js` (`sentence…`, `quietPart`,
`textOpened`), tested in `tests/games.test.js`; the renderer in `app.js` draws
what `sentenceView` says. `look/results.js` does not know the type by name, so
`app.js` hands it every item through `NMPPGames.lookItem`: there an item with a
check carries its answer's index as `answer.value` too, which makes it a task,
and `why` as its `hint`. The sample set is `tests/fixtures/l-reading-sample.json`;
`node tests/look.walk.mjs [folder]` plays it, without a database, and takes its
pictures.

## 14. Home-study plan page

Decision #14. Until mid-January 2027 the children study every subject except
Lithuanian at home, from one page per day. This section covers the database,
the server functions with the two codes, and the page: the first piece (brief
`PLAN-1-tracer`), the redesign for the children (third amendment of decision
#14, brief `PLAN-3-page`), the page of one task a screen with returned work
and the held day bonus (fourth amendment, brief `PLAN-6-page`), the
parents' view of its own (fifth amendment, brief `PLAN-9-parents-view`) and
„Grąžinti“, the parents' rows with the lesson number and link, and stops and
titles that open (ninth amendment, brief `USE-1-give-back-any-order`), and
„Grąžinti“ without the parent code (tenth amendment, brief
`USE-2-give-back-no-code`), and a lesson with voice that plays on the page
(decision #15, first amendment, brief `VOICE-1-listen-button`), and the
parents' switch that turns a recording off and on (decision #15, third
amendment, brief `VOICE-4-switch-off`), and where a recording can be found
and played: the parents' „▶ Klausyti“ (decision #15, brief
`VOICE-7-find-recordings`), and a recording that lives in its lesson: the
child's list „Pamokos su balsu“ is gone (brief `UNIFY-4-recording-in-lesson`),
and the page that follows the fixed day (decision #17, brief `DAY-2-page`):
a recording no longer puts an old lesson on the path, missed maths lessons
no longer lead the old work, the end screen says why it offers nothing and leads back to the
path, the parents see when today's plan was not refreshed, and an
explanation of a new topic has a button of its own. The builder
that fills the plan lives in school-sync (`PLAN-2-builder`, `PLAN-4-builder`,
`PLAN-8`).

### 14.1 Routes

- `/planas/?who=h` or `?who=l` (anything else is `h`), optional
  `&date=YYYY-MM-DD` (a real calendar date; otherwise the device's own date).
  One static page for both children: `planas/index.html`, `plan.js` (rendering,
  RPC calls), `plan-core.js` (pure logic, tested by `tests/plan.test.js`),
  `plan.css`.
- `&sound=0` turns the page's sounds off (the default is on; nothing is kept
  on the device).
- The address is how a parent reaches what the child's view no longer shows:
  the other child (`?who=l`), another day (`&date=…`), sounds off
  (`&sound=0`) and the parents' view (`#apzvalga` or `#patvirtinti`).
- `&mock=1` renders a made-up day at its start from `PlanCore.mockDay` without
  calling the server (every kind of task: a lesson with links, one without,
  a trainer, an Eduka task, a hand-in with a long note and a due date, then
  one old task; for the parents' view also two `parent`-lane hand-ins, one
  due on the viewed day and one whose steps are all confirmed). Other variants: `mock=later` the day's own work done: the end
  screen with its offer; `mock=free` no lessons of its own; `mock=returned` a returned
  hand-in first; `mock=back` the day's maths lesson marked done with its
  workbook step given back by a parent, first (and its other step still to
  approve or give back in the parents' view); `mock=end` the end of the day with one old task done (after the
  day's star) and more old work in the pool; the mock answers `old_bonus`
  and counts it as `plan_day` does;
  `mock=done` the end with the pool empty („Daugiau užduočių šiandien nėra.
  Gali ilsėtis!“); `mock=yesterday` the same, but the plan last written the
  evening before at 20:00 on the device's clock, so from 08:00 the end screen
  says the plan is not refreshed yet and the parents' view has its line
  (before 08:00 it looks like `mock=done`); `mock=stars` passed days and old
  work for the stars screen; `mock=skip` every task of the day done but the
  nature lesson, so „Ne šiandien“ on it shows the finished day with
  „Atidėta:“ (brief `SKIP-2-stars-anyway`; in every variant `plan_put_off` is
  answered in memory by `PlanCore.mockPutOff`, with the server's rule);
  `mock=empty` and `mock=stale` those states. In the
  mock the parent code „klaida“ plays a wrong code and „užrakinta“ a lock-out
  for approving and undoing; any other code is accepted. „Grąžinti“ takes no
  code in the mock either. In every mock variant that has the day's maths
  lesson (`<who>1`) that lesson has two made-up recordings
  (`PlanCore.mockMedia`): an explanation of a new topic (`intro`) and a
  narration, so both buttons show, the intro first, and the parents' view
  shows the intro's own line; the day's nature lesson (`<who>3`) has a
  narration, and so have two old lessons (`later`): `<who>6`, not heard, and
  `<who>7`, heard the day before; both are old work like any other.
  Every one plays `planas/mock-media.mp4`, a 3-second
  plain-colour clip of about 2 KB with no sound and no content, so the
  „Klausyk“ button, the 🎧 mark on the path, the player, the heard state (play it to the
  end) and the parents' line and „▶ Klausyti“ can be seen without a sign-in. The mock answers
  `plan_media_set` in memory (`PlanCore.mockMediaSet`); in `mock=back` that
  recording starts switched off, so the child's task screen without
  „Klausyk“ and the parents' „Įjungti“ can be seen; in the others it starts
  on. After the link of a mock trainer stop was opened (its button or its
  title), the mock's next `plan_day` answers with that card's trainer steps
  `auto_done`, as the trigger `plan_trainer_done` would after the set was
  saved (`PlanCore.mockTrainerDone`), so coming back to the tab shows the stop
  done without a database (brief `UNIFY-1-trainer-link`).
- `#apzvalga` and `#patvirtinti` open the parents' view on its tab
  „Apžvalga“ or „Patvirtinimas“ (`PlanCore.tabOf`; brief
  `PROGRESS-1-overview`); the tabs are links to the two hashes, so Back
  goes between them. Leaving both hashes, or its „Uždaryti“ button, closes it
  and brings the child's page back as it was.
  Its „H“ / „L“ buttons go to the same address with only `who` changed
  (`PlanCore.switchUrl`: `date`, every other parameter and the hash stay, so
  the tab stays); the page loads again. With `mock=…` the overview is
  `PlanCore.mockOverview` (made-up numbers for either child; `mock=empty`: no
  coming days and no answers).
- `#setup` shows the form that sets the two codes in place of the plan (14.3).
  Nothing on the site links to it. With `mock=1` it calls nothing: the setup
  code „klaida“ plays a wrong code, „užrakinta“ a lock-out, „uždaryta“ a closed
  setup.
- The page carries a Content-Security-Policy: scripts only from the site
  itself, connections only to the database, no inline script or style. Sounds
  are made in code (Web Audio); no audio file is loaded. A lesson's recording
  is the one media file the page plays: `media-src 'self'
  https://*.supabase.co` (the database's storage, and the mock's clip on the
  site itself); nothing else is loosened.

### 14.2 Data

Eleven tables, all with RLS on, **no policies and no grants** to `anon` or
`authenticated`: nothing in them is readable or writable with the anon key (§6
does not apply to them).

| Table | Holds |
|---|---|
| `plan_access` | one row: bcrypt hashes of the family code, the parent code and a one-time setup code |
| `plan_devices` | sha256 of each device token, a label, last seen, `revoked` |
| `plan_attempts` | one row per code check: `kind` (`setup`/`family`/`parent`), `ok` (true, false, or null = refused while locked); rows older than 7 days are deleted by the next check |
| `plan_lessons` | a card of one learner's day: `subject`, `kind` (`lesson`/`test`/`homework`/`trainer`/`extra`), `ext_key` (the reader's key, unique per learner), `lesson_no`, `title`, `note`, `hand_in`, `sort`, `source`, `lane` (`today`/`later`/`parent`, default `today`), `minutes` (0–240 or null), `updated_at` |
| `plan_steps` | a step of a lesson: `step_key`, `kind`, `label`, `confirm` (`auto`/`child`/`parent`), `points` (0–50), `state` (`open`/`ticked`/`approved`/`auto_done`), `ticked_at`, `approved_at`, `done_at` (when the step was first done, below), `returned_at` (set when a reader or a parent sent the step back), `parent_returned_at` (set when a parent gave it back, `plan_return`), `bonus_day` (the day whose ten it holds, below) |
| `plan_links` | a material link of a lesson: `label`, `url` (https only), `kind` (`video`/`pdf`/`doc`/`post`/`other`) |
| `plan_points` | the ledger for version two: one row per approved step |
| `plan_days` | `(learner, day, passed_at)`: the days whose own work was finished |
| `plan_topics` | `(learner, subject, slug, label, sort)`, primary key `(learner, slug)`; `subject` one of `matematika`, `lietuviu`, `anglu`, `kiti`: the topics of the parents' overview, seeded by `2026-12-17-plan-11-overview.sql` (brief `PROGRESS-1-overview`); the service role reads and writes it |
| `plan_outlook` | `(learner primary key, days jsonb, updated_at)`: the coming days as the builder works them out, `days` = `[{day, kind, minutes, missing, stops:[{subject, lesson_no, kind, minutes}]}]` (written by school-sync, brief `PROGRESS-2-outlook`); the service role reads and writes it |
| `plan_media` | a lesson with voice (decision #15): `learner`, `ext_key` (the lesson's `plan_lessons.ext_key`), `kind` (`narration`/`intro`, default `narration`), `title`, `path` (the object in the bucket `plan-media`), `url` (a signed address), `url_expires`, `narration` (what the child hears), `reason` (why it was made), `source_hash`, `off` (switched off by a parent, „Išjungti“, brief `VOICE-4-switch-off`), `made_at`, `heard_at`; unique on `(learner, ext_key, kind)` |

**Lessons with voice** (decision #15, brief `VOICE-1-listen-button`): a
recording is made outside this repo as one video file and put into the private
storage bucket `plan-media` (`public = false`, at most 50 MB a file,
`video/mp4` only, no storage policy, so the anon key can neither list nor read
it). The maker writes a `plan_media` row with a signed address to the file.
The row follows its lesson by `ext_key`, whatever day the builder puts the
lesson on. A recording is not a step and gives no stars; `plan_day`, the
steps, the stars and the path of the day do not know about it.

`hand_in` is null or `{"where": text, "due": "YYYY-MM-DD", "state": "open" | "done"}`.

**`done_at`** (brief `PROGRESS-1-overview`): kept by the trigger
`plan_step_done_at` (before insert or update): a step that is `open` has none;
an update from `open` to another state sets `now()`; an insert of a step
already done leaves it null (done before the plan knew it, so no week counts
it); any other change keeps it. Steps done before the trigger got
`coalesce(ticked_at, approved_at)`, and a trainer step still without one the
first `submitted_at` of a finished result of its set.

**Lanes** (the contract with the builder): `today` — the day's own work;
`later` — postponed work, offered after the day's own; `parent` — only for the
parents' list, never shown to the child. The builder puts every `later` and
`parent` card on the current day and gives `sort` so that `today` cards come
first, in the day's timetable order with the cards of one subject next to each
other; then `later` cards, the most overdue first; then `parent` cards. The
page relies on that order and never re-sorts. A lesson written without `lane`
is `today`.

Who confirms a step (`confirm`): `auto` — a reader marks it (`auto_done`);
`child` — the child's tap, then a parent approves it; `parent` — only a parent
approves it. The child may tap any step (`ticked`, "I did it"); that does not
change who confirms it. A step counts as done when it is `approved` or
`auto_done`.

**A passed day**: it has at least one step in a `today` lesson that is not put
off and none of those steps is `open` (a `ticked` step counts). A lesson **is
put off** when `plan_lessons.put_off` (a date, null by default) equals its
`day` (decision #16, third amendment, brief `SKIP-2-stars-anyway`): „Ne
šiandien“ on a task of the day sets it (`plan_put_off`, 14.4), and the steps of
a put-off lesson are left out of both counts (`plan_day_counts`). When the
builder moves an unfinished lesson to another day (`plan_put_day` sets `day`
and never writes `put_off`), it stops being put off by itself. A day whose
every lesson is put off has nothing to count and is not passed. Old work
(`later`) is never put off on the server. `plan_day_sync` keeps `plan_days`
true: passed and no row → a row, but only for yesterday, today or tomorrow on
the database's clock (a day whose unfinished cards were moved away must not turn
passed later, and a future day with a finished hand-in card must not turn passed
early); a `today` step of the day is `open` and a row exists → the row is
deleted. `later` and `parent` steps never change it. Calls for one learner's
day go one at a time (`pg_advisory_xact_lock` on learner and day, taken before
the count), so two ticks at the same moment cannot both miss the last open
step.

**Returned work and the held bonus.** A reader that looked after the child
said "done" and did not find the work sends the step with `"returned": true`
(14.4): a `ticked` step goes back to `open` with `returned_at` set, and, when
its lesson was a `today` lesson, `bonus_day` = the lesson's day (set once).
A day's ten are **held** while any step of that learner with `bonus_day` =
that day is `open` (`plan_day_held`). The `plan_days` row stays, and
`plan_day_sync` leaves such steps out of its open count, so the day is not
un-passed and re-passed through the window: the ten come back the moment that
step is ticked, approved or auto_done, on whatever day and lane the lesson sits
by then. A return of a `later` or `parent` step, or on a day that was not
passed, holds no day's ten. A held day is not passed (`stars.passed` false, no
ten in `today` or `week`, not in `passed_days`).

**Given back by a parent** (ninth amendment): `plan_return` (14.4) does the
same to a `ticked` `child` or `parent` step — back to `open`, `ticked_at`
null, `returned_at` now, `bonus_day` set once to the lesson's stored day when
its stored lane is `today` — and also sets `parent_returned_at` = now; the
day is synced. So the stars follow the same rule: the step's points go back
to waiting, never more, and a passed day's ten are held until the step is
ticked again (and so on, as above). A step reads `returned_by: "parent"` while
it is open and `parent_returned_at >= returned_at`; a later return by a reader
moves `returned_at` forward, and it reads `"reader"` again. Since the tenth
amendment (brief `USE-2-give-back-no-code`) giving back needs no parent code:
the page calls `plan_return(p_token, p_step)`, which checks only the device
token; `plan_return(p_token, p_parent, p_step)` stays for a page loaded before
that change and does the same to the step after its code check. Anyone on a
signed-in device can give a marked step back; it only takes a mark away, and
no stars move.

**Points (stars)**: a step's points count once it is not `open`. The day bonus
is 10, set in one place (`plan_day`). `today` = those points over the lessons of
the day, plus the bonus if the day has a `plan_days` row and is not held;
`week` = the same over Monday–Sunday of the week, plus the bonus per such day
of that week; `passed_days` = those days, ascending; `waiting_week` = the
points of the `ticked` steps of that week; `old_week` = the learner's `later`
lessons with at least one step and none open whose latest `ticked_at` or
`approved_at` falls in that week (database clock). Points are for
doing the work and finishing the day, never for marks; there are no minus
points.

### 14.3 The two codes and the device token

- **Family code**: lets a device see the plan. Typed once per device;
  `plan_login` answers with a random token (48 hex characters), stored in the
  database only as its sha256. A device is cut off by setting
  `plan_devices.revoked`.
- **Parent code**: approves steps and undoes an approval. Sent with every
  `plan_approve` / `plan_reopen` call, together with the device token. Giving
  a marked step back („Grąžinti“) needs no parent code since the tenth
  amendment (brief `USE-2-give-back-no-code`): the page sends
  `plan_return(p_token, p_step)` with the device token only. The older
  `plan_return(p_token, p_parent, p_step)` still takes and checks the code.
- Both are stored only as `crypt(code, gen_salt('bf'))`. Codes are compared
  without leading and trailing spaces. At least 6 characters each, and the two
  must differ.
- **Setting the codes**: by SQL, put the hash of a one-time setup code into
  `plan_access.setup_hash`; then open `/planas/#setup` and type the setup code
  and the two new codes (each new code twice). The form calls
  `plan_setup(setup, family, parent)`, which stores both hashes and clears the
  setup hash, so a setup code works once. Changing the codes later is the same
  two steps.
- **A successful `plan_setup` signs every device out** (`plan_devices.revoked`
  is set on all of them): changing the codes is what to do when the family
  code has leaked, so the old tokens stop working and each device needs the
  new family code.
- **Rate limit**: one helper, `plan_code_check`, does every code check, per kind
  of code over the last 15 minutes: 8 wrong codes from one caller lock that
  caller, 20 from all callers together lock everybody. Locked → the answer is
  `locked` and the code is not looked at; every check writes one `plan_attempts` row and
  first deletes the rows older than 7 days; checks of one kind run one at a
  time. A caller is the address in the `cf-connecting-ip` request header, which
  the Supabase platform sets on every request
  (<https://supabase.com/docs/guides/api/query-plans>); IPv6 counts by its /64;
  calls without a readable address count as one caller. Only a salted hash is
  stored (`plan_attempts.caller_hash`, salt in `plan_access.caller_salt`;
  `plan_caller_hash`, internal). Signed-in devices keep working during a lock.
  The three kinds are counted apart, and a bad device token is refused before
  the parent code is looked at, so only a signed-in device can try parent codes.
- No function returns a hash, a code, or another device's token.

Where a code or the token is held by the page (the same list is at the top of
`planas/plan.js`):

| What | Where | Until |
|---|---|---|
| family code | the `#family-code` field | „Atidaryti planą“ is pressed: the field is emptied before the call is sent |
| family code | one local variable in the submit handler | the `plan_login` call is sent |
| parent code | the `#parent-code` field in the parents' panel | „Patvirtinti pažymėtus“ or an „Atšaukti“ is pressed: the field is emptied before the call is sent, whatever the answer; a code typed and not sent is emptied when the panel closes, the tab is hidden or left, and on the way back to the family-code form. „Grąžinti“ neither reads nor empties the field (tenth amendment) |
| parent code | one local variable in the approve or undo handler | the `plan_approve` or `plan_reopen` call is sent |
| setup code, new family code, new parent code | the five `#setup-…` fields (only at `#setup`) | „Nustatyti kodus“ is pressed: every field is emptied before the call is sent, whatever the answer |
| the same three | one local array in the submit handler | the `plan_setup` call is sent |
| device token | `localStorage["plan:token"]` | the server answers `{"error":"auth"}`, or `plan_setup` answers `ok` on this device (then it is removed) |
| device token | the variable `memToken` in `plan.js` | the page is closed (the only copy when storage is blocked) |

Never: the address, the console, another storage key, the page text. `#setup`
is the only thing the setup form takes from the address. The fields have no
`name`, the forms are never submitted to an address, and the setup and parent
fields are marked `autocomplete="one-time-code"` so a browser is less likely
to offer to save them. (`localStorage["plan:extra:<who>:<day>"]` holds only
how many more old tasks the child asked for that day, a number 0–99;
`localStorage["plan:skip:<who>:<day>"]` holds only the ids of the old tasks
put off that day, a JSON array, anything unreadable read as none; the
earlier `plan:sound` key is no longer read or written.)

### 14.4 Server functions

All `security definer` with an explicit `search_path`; execute is revoked from
`public`, then granted as listed. Migrations: `supabase/migrations/2026-12-04-plan.sql`,
then `2026-12-04-plan-2-lanes.sql`, then `2026-12-06-plan-3-stars.sql`, then
`2026-12-06-plan-4-uploads.sql`, then `2026-12-09-plan-5-give-back.sql`, then
`2026-12-10-plan-6-give-back-no-code.sql`, then `2026-12-11-plan-7-media.sql`, then
`2026-12-11-plan-8-media-off.sql`, then `2026-12-15-plan-9-trainer-done.sql`, then
`2026-12-15-plan-10-old-bonus.sql`, then `2026-12-17-plan-11-overview.sql`,
then `2026-12-17-plan-12-week-left.sql`, then `2026-12-18-plan-13-tests.sql`,
then `2026-12-21-plan-14-put-off.sql`, then `2026-12-21-trainer-1-device.sql`
(§6; also the rate limit per caller), then, separately,
`2026-12-21-trainer-2-close.sql`.

| Function | anon | Does |
|---|---|---|
| `plan_setup(p_setup, p_family, p_parent) → text` | yes | Sets both codes and signs every device out (14.3). Answers, checked in this order: `closed` (no setup hash is set), `weak` (a new code under 6 characters, or two equal codes; the setup code is not looked at and no attempt is spent), `locked`, `bad` (wrong setup code), `ok`. |
| `plan_login(p_family, p_label) → text` | yes | Right code → a new token; wrong → null; locked → the word `locked`. |
| `plan_day(p_token, p_learner, p_day) → jsonb` | yes | `{"error":"auth"}` for a bad or revoked token. Else `{learner, day, lessons[{id, subject, kind, lesson_no, title, note, hand_in, source, lane, minutes, put_off, steps[], links[]}], progress{done,total}, waiting, updated_at, stars{today, week, waiting_week, day_bonus, old_bonus, passed, passed_days[], old_week}, uploads[{id, subject, kind, title, where, due, lane, day}]}`; lessons and steps in `sort` order; `put_off` is true when the lesson's `put_off` is its `day` (14.2), else false. **The old-work bonus** (brief `UNIFY-3-old-work-bonus`): one constant beside the day bonus, `c_old` = 5, the only place it is set; `old_bonus` is that constant. `old_done` = the learner's `later` lessons with at least one step, none open, whose latest `ticked_at` or `approved_at` falls in the week of `p_day` (`old_week` is their count). `week` also gains `c_old` for every lesson in `old_done`, so an old task done earlier in the same week counts too; `today` gains `c_old` for every lesson in `old_done` whose card sits on `p_day`. The bonus is counted, not stored: a step handed back or opened again takes its lesson out of `old_done` and the bonus goes with it. `plan_day_sync`, `plan_day_held` and `bonus_day` do not change: the day's ten still come from the day's own (`today`) work only. `uploads` = every lesson of the learner with `hand_in.state = "open"` on `p_day` or later that still has a step `open` or `ticked`, or no step at all (a hand-in whose steps are all `approved` or `auto_done` is not listed); due date ascending, no due date last. |
| `plan_put_off(p_token, p_lesson uuid, p_on boolean) → jsonb` | yes | „Ne šiandien“ on a task of the day and taking it back (decision #16, third amendment, brief `SKIP-2-stars-anyway`, `2026-12-21-plan-14-put-off.sql`). `{"error":"auth"}` for a bad or revoked token; `{"error":"none"}` for no such lesson. `p_on = true` is refused with `{"error":"not_allowed"}` unless the lesson's `lane` is `today`, its `kind` is not `trainer` and its `subject` is not `lietuviu`, `matematika` or `anglu` (the server keeps the rule, not only the page); `false` is always allowed. `true` sets `put_off = day`, `false` sets it null; the same value twice changes nothing; `updated_at` is not touched. Then the lesson's day is synced. Returns `{"id", "put_off": true \| false, "day_passed": <plan_day_sync's answer>}`. |
| `plan_tick(p_token, p_step, p_on) → jsonb` | yes | Every step, whatever its `confirm`: `open` ↔ `ticked`. An `approved` or `auto_done` step is returned unchanged. Syncs the day; returns the step with `day_passed`. |
| `plan_approve(p_token, p_parent, p_steps uuid[]) → jsonb` | yes | The listed `child` and `parent` steps that are `open` or `ticked` become `approved`, each with one `plan_points` row; their days are synced. `{"ok":true,"approved":n}` or `{"error":"auth" \| "code" \| "locked"}`. |
| `plan_reopen(p_token, p_parent, p_step) → jsonb` | yes | An `approved` step back to `open`, its ledger row deleted, its day synced. `{"ok":true,"reopened":0 \| 1}` or the same errors. |
| `plan_return(p_token, p_step) → jsonb` | yes | „Grąžinti“, the call the page makes (tenth amendment, brief `USE-2-give-back-no-code`): the device token only, no parent code and no lock-out. A `ticked` step whose `confirm` is `child` or `parent` back to `open` (`ticked_at` null, `returned_at` and `parent_returned_at` now, `bonus_day` as `plan_put_day`'s returned work sets it, 14.2), its day synced. Any other state (`open`, `approved`, `auto_done`, an `auto` step, no such step): nothing changes. `{"ok":true,"returned":0 \| 1}` or `{"error":"auth"}`. |
| `plan_return(p_token, p_parent, p_step) → jsonb` | yes | The older call with the parent code, kept so a page loaded before the tenth amendment keeps working; the page no longer calls it. The device token and the parent code (with the lock-out) as for `plan_reopen`, then the same as `plan_return(p_token, p_step)`. `{"ok":true,"returned":0 \| 1}` or `{"error":"auth" \| "code" \| "locked"}`. Called by named arguments through the REST layer, the two never clash: `{p_token, p_step}` matches only the first and `{p_token, p_parent, p_step}` only the second (no parameter has a default). |
| `plan_media_day(p_token, p_learner, p_day) → jsonb` | yes | Lessons with voice (brief `VOICE-1-listen-button`, replaced by brief `VOICE-4-switch-off`). `{"error":"auth"}` for a bad or revoked token. Else `{"media":[{id, lesson_id, kind, title, url, narration, reason, heard_at, off}]}`: one entry per `plan_media` row of the learner, switched off or not, whose `url_expires` is still ahead and whose `ext_key` is the `ext_key` of a `plan_lessons` row of the learner with `day = p_day` (any lane); `lesson_id` is that row's id; `off` is `true` or `false`. An empty list when there is none. |
| `plan_media_set(p_token, p_media, p_off) → jsonb` | yes | „Išjungti“ / „Įjungti“ in the parents' view (brief `VOICE-4-switch-off`): the device token only, no parent code (it moves no stars). Sets the recording's `off` to `p_off`; `heard_at` is not touched. `{"ok":true,"off":…}`, `{"error":"none"}` for an unknown id or a null `p_off`, or `{"error":"auth"}`. |
| `plan_media_heard(p_token, p_media) → jsonb` | yes | The recording was played to its end: `heard_at = now()` only while it is null. `{"ok":true,"heard_at":…}`, `{"error":"none"}` for an unknown id, or `{"error":"auth"}`. |
| `plan_overview(p_token, p_learner, p_day, p_offset int default 0) → jsonb` | yes | The parents' overview (brief `PROGRESS-1-overview`). `{"error":"auth"}` for a bad or revoked token, else `plan_overview_build`'s answer. |
| `plan_overview_build(p_learner, p_day, p_offset) → jsonb` | **no** (service role) | `p_offset`: the device's minutes east of UTC, held to ±840; it turns `done_at` and `submitted_at` into the device's date. `{learner, day, today{done, total, left}, week{from, to, subjects{matematika, lietuviu, anglu, kiti}}, school{<subject>:{done, total}}, topics[{subject, slug, label, n, right, days}], outlook{updated_at, days} \| null, week_left[{subject, lesson_no, title, kind, minutes, due, later}]}`. A step's minutes: its lesson's `minutes` shared out over its steps by weight (`read`, `video` 5; `hand_in` 30 in a `test`, else 20; any other 10), rounded once at the end of each sum, null minutes 0. `today`: the lane-`today` lessons of `p_day`: their minutes (`total`), the minutes of their steps not `open` (`done`), how many have an open step (`left`). `week`: minutes of steps whose `done_at` falls Monday–Sunday of `p_day`, every lane. `school`: lessons with source `classroom` or `eduka`; done = no open step; still to do = an open step and `day` ≥ the newest day with a `later` lesson (or `p_day` when none has); an open row of an older day is a leftover and counts nowhere; `total` = done + still to do. `topics`: every row of `plan_topics` in `sort` order, with the scored answers (`correct` a boolean) of finished results (`interrupted = false`) of the 30 days up to `p_day` whose item has that `topic` (§5); `right` = correct at `attempts` 1 (missing = 1); a set done twice counts its first finished result; the similar task (`again`) is not counted; `days` = distinct dates. Subjects other than the three leading ones are `kiti`. `week_left` (brief `PROGRESS-3-week-left`, `2026-12-17-plan-12-week-left.sql`): one element per lesson with source `classroom` or `eduka`, `day` ≥ the cut (as in `school`), at least one open step, that belongs to the week of `p_day` (Monday–Sunday): `post:<id>` → `school_classroom_posts` `week_start`, else the Monday of `posted_on` (`kind` `lesson`); `eduka:<id>` → `school_topics` (source `eduka`) `first_seen` (`lesson`); `assign:<id>` → `school_classroom`: a `due_on` in the week, or no `due_on` / a later one with `coalesce(posted_on, first_seen)` in the week, never a `due_on` before the week (`hand_in`); always the same learner, at most one source row per card. `subject` is the lesson's own code (not folded into `kiti`); `minutes` the rounded sum of its open steps' minutes (a half-done lesson shows what is left); `due` a hand-in's `due_on`, else null; `later` = `due` after the week's Sunday. Order: `later` last; maths, Lithuanian, English, the others by code; the lesson number's first digits as a number; the title. |
| `plan_tests(p_token, p_learner) → jsonb` | yes | The practice tests on the parents' overview (decision #19, brief `TEST-2-parents-result`, `2026-12-18-plan-13-tests.sql`). `{"error":"auth"}` for a bad or revoked token, else `{"tests":[{set_id, day, subject, title, items, answers, duration_seconds, submitted_at}]}`: the learner's finished tests, newest day first (then the newest result), at most 8, an empty list when there is none. A test is a `task_sets` row whose first item has `"type": "test_start"` (brief `TEST-1-test-mode`); finished = a `results` row with `interrupted = false`, and of a set done twice the first finished result counts. `results` stays unreadable with the anon key; this is the only way the page sees a test's answers. |
| `plan_practice(p_token, p_learner, p_day date) → jsonb` | yes | The practice sets on the parents' overview (decision #18, brief `PROGRESS-4-practice-days`, `2026-12-28-plan-15-practice.sql`). `{"error":"auth"}` for a bad or revoked token, else `{"sets":[{set_id, day, subject, title, items, answers, correct_count, total_autochecked, duration_seconds, submitted_at}], "older": true \| false}`: the learner's finished practice sets with `scheduled_date` from `p_day − 6` to `p_day`, newest day first (then the newest result), at most 40. A practice set is a `task_sets` row whose first item is not `test_start`; finished as for `plan_tests`, the first finished result counts. Each answer is cut down to `item_id`, `answer`, `first_answer`, `attempts`, `correct`, `seconds`, `stars`; nothing else of it leaves the database. `older`: a finished practice set exists before `p_day − 6`. |
| `plan_step_done_at()` (trigger `plan_step_done_at` on `plan_steps`, before insert or update) | no | Keeps `done_at` (14.2). |
| `plan_put_day(p_learner, p_day, p_lessons jsonb) → jsonb` | **no** (service role) | The readers' writer, below. |
| `plan_trainer_done()` (trigger `plan_trainer_done` on `results`, after insert, for each row) | no | A finished trainer set marks its plan stop done at once (brief `UNIFY-1-trainer-link`). Acts only on a row with `interrupted = false`. Reads the learner from `task_sets` by the row's `task_set_id` (never the row's own `learner`, which the client writes), then that learner's card in `plan_lessons` with `kind = 'trainer'` and `ext_key = 'trainer:' \|\| <set id>`, and on it the steps of kind `trainer` that are `open` or `ticked`: those become `auto_done` (`ticked_at` and every other column stay; `approved` and `auto_done` steps are not touched), and when any changed the card's day is synced (`plan_day_sync`), so the day's ten come with it. No card or no such step: nothing happens. It never fails the insert: everything runs in a block that catches any error and raises only a warning, and the row is returned unchanged. Execute is revoked from `public`, `anon` and `authenticated`. |
| `plan_code_check`, `plan_device_ok`, `plan_step_json`, `plan_day_counts`, `plan_day_sync`, `plan_day_held` | no | Internal helpers. `plan_day_counts(p_learner, p_day)` (stable) gives the two counts a day is decided by, over the steps of the learner's `today` lessons of that day that are not put off: `n_total`, and `n_open` (open, but not a step holding this very day's ten, `bonus_day = p_day`); `plan_day_sync` takes them from it, so they can be tested on any day. A step object (`plan_step_json`) carries `returned`: true while the step is `open` and `returned_at` is set; and `returned_by`: `"parent"` while it is `open`, `returned_at` is set and `parent_returned_at >= returned_at`, `"reader"` while it is `open` with `returned_at` set otherwise, else null. |

`plan_put_day` takes an array of lessons:

```json
[{"ext_key": "…", "subject": "matematika", "kind": "lesson", "lesson_no": "52",
  "title": "…", "note": "…", "hand_in": null, "sort": 1, "source": "classroom",
  "lane": "today", "minutes": 20,
  "steps": [{"step_key": "…", "kind": "textbook", "label": "…",
             "confirm": "child", "points": 2, "sort": 1, "done": false,
             "returned": false}],
  "links": [{"label": "…", "url": "https://…", "kind": "video", "sort": 1}]}]
```

- Lessons are upserted by `(learner, ext_key)`, steps by `(lesson_id,
  step_key)`, links by `(lesson_id, url)`; `updated_at` is set on every write.
  `lane` and `minutes` are optional (`today` and null).
- The `state`, `ticked_at` and `approved_at` of an existing step never change,
  except that `"done": true` turns an `open` or `ticked` step into `auto_done`,
  and `"returned": true` turns a `ticked` step back to `open` (`ticked_at`
  null, `returned_at` now, `bonus_day` set once to the lesson's stored day when
  its stored lane is `today`; 14.2). On any other state `returned` does
  nothing, and `"done": true` in the same object wins.
- A hand-in lesson may carry `note` (the teacher's task text) and `links`
  (its attachments, last a `post` link to the assignment's own page).
- A lesson of that day that is missing from the input, and whose `source`
  appears in the input, is deleted — unless one of its steps is `ticked` or
  `approved`; then it stays as it is.
- Inside a lesson that is in the input: a missing step is deleted only while
  it is `open`; a missing link is deleted.
- A link that is not https is skipped and counted. The call is all or nothing.
  At the end the day is synced (`plan_day_sync`).
- Returns `{lessons{put,deleted,kept}, steps{put,done,deleted}, links{put,deleted,skipped}}`.

### 14.5 The page

Lithuanian, plain white, one task a screen (the approved mockup, variant d).
Body text 18 px for `h` and 19 px for `l`; tap targets of about 2 cm (64 px
for `h`, 76 px for `l`); one screen without scrolling at 768 × 1024 and
1280 × 800 (a long note may scroll once opened); no control at the bottom
edge; nothing depends on hover; motion is off under `prefers-reduced-motion`.

- **No token** → the family-code form. A wrong code: „Kodas netiko. Pabandyk
  dar kartą.“; a lock-out: „Per daug bandymų. Palauk 15 minučių ir pabandyk dar
  kartą.“ `{"error":"auth"}` from any call removes the token and returns here.
- **Header**: only the day's dots (one per task, on a task screen; a button
  back to the day's plan) and the star counter („⭐ N“, `stars.week`, or the
  day's points from a server without a week number), which opens „Mano
  žvaigždutės“. The switch between the children, the date row, the sound
  button and the parents' button are gone from the child's view; they are the
  address (14.1).
- **The way back** (brief `UNIFY-2-task-buttons`): every task screen and the
  stars screen show „← Šiandienos planas“ at the top left, above the task's
  first line. It goes to the day's path, as a press on the dots does; the
  dots stay as the progress row. It is a real button (keyboard, focus ring),
  at least 44 px high, in the page's accent colour in both children's themes.
- **What a day holds** (`PlanCore.dayTasks`), in order: (1) returned tasks —
  any lesson with a step `returned`, whatever its lane; (2) the day's own —
  `today` lessons in server order; (3) old tasks done on this day — `later`
  lessons with no open step whose latest `ticked_at` falls on the viewed day
  by the device's date; (4) every pool task put off on this day, in pool
  order; (5) more pool tasks, in pool order, while fewer than `extra` old
  tasks are in the list. A recording puts no lesson on the path (brief
  `DAY-2-page`, replacing the old lessons held by their recording of brief
  `UNIFY-4-recording-in-lesson`): the builder chooses the day a lesson with
  a recording stands on, and the recording is played in its lesson wherever
  that is. So a day with no press holds no open old task:
  catching up is the child's choice, after the day (brief
  `UNIFY-3-old-work-bonus`); the waiting work stays in the parents' view and
  the evening mail. `extra` is the number of presses of the end screen's
  button, kept on the device per learner and day; a press sets it to one
  more than before and never to less than one more than the old tasks
  already in the list (`PlanCore.extraAfterPress`), so the offered task is
  always added, and a place taken by a put-off task is not handed out again.
  `parent` lessons are never shown to the child.
- **The old pool** (`PlanCore.oldPool`, `PlanCore.oldRank`): the `later`
  lessons with an open step, ranked (decision #14, fourth amendment): a
  hand-in with a date, the most recent date first; a hand-in with no date or
  an Eduka task; `lietuviu`, `matematika`, `anglu`; the rest. Inside every
  rank but the hand-ins with a date the server's order stays. Missed maths
  lessons no longer lead the old work (brief `DAY-2-page`: maths is on the
  path every day; `IN_ORDER_SUBJECTS` and its rank are gone). The child
  never sees the pool or its size.
- **The day's plan** (at the start and after every task): the child's
  character sticker, „Šiandienos planas“ (and the date on another day), the
  tasks as a winding path of stops (subject sticker, subject — a trainer
  „KBL treniruotė · subject“ — with the lesson number when the lesson has
  one, „Matematika · 61 pamoka“ (`PlanCore.pathName`), and title; „Iš
  anksčiau“ before an old one's
  title; 🎧 before the second line of a stop whose lesson — of today or old
  — has a recording the child is offered and has not heard, hidden from
  screen readers, which hear „su įrašu“ there instead (`stopInfo(…).voice`);
  a done stop ticked, a skipped one „ne šiandien“ — put off on this visit,
  on the device (an old task) or on the server (`put_off`, on every visit and
  device; `PlanCore.skippedOf`) — and never the suggested one), the day's star
  („+10 ⭐ už visą dieną“, lit when the day is passed) after the returned
  tasks and the day's own, with
  the old tasks (taken from the end screen,
  done today, put off) after it (`PlanCore.finIndex`; brief
  `UNIFY-3-old-work-bonus`), and one button: „Pradėti“ before the first
  task, „Toliau“ after.
  **Any order** (ninth amendment): every stop whose task is not done is one
  button, ring and label, that opens that task (`PlanCore.stopInfo`); a stop
  put off („ne šiandien“) is taken back first, as „Daryti
  dabar“ does (on the server too when the server has it put off). A done stop and the day's star are not buttons. The path's
  order is only the suggestion: „Pradėti“ / „Toliau“ still open the first
  task not done, after any task the child lands on the day's plan, and
  `dayTasks`, the stars and the day's ten do not depend on the order. The
  suggested stop (`now`) keeps its ring highlight, the other open stops are
  in full colour, „ne šiandien“ stays quieter. A stop is as high as its row
  (never under 64 px for `h`, 76 px for `l`), has a visible focus ring, and
  its accessible name says the stop's name, „su įrašu“ when it carries 🎧,
  its second line and „atidaryti užduotį“.
- **A task**: the top line (subject, number, kind, „apie N min“; „Iš
  anksčiau“ first on an old task), the due date of a hand-in as a pill („iki
  šiandien“, „iki rytojaus“, „iki gruodžio 7 d.“; a past date is not shown),
  the sticker and title in one row, then by kind:
  - **the buttons of a lesson, a hand-in and an Eduka task** (brief
    `UNIFY-2-task-buttons`; `taskView(…).main`, `.second`, `.again`,
    `.skip`): before any of the task's links was opened on this visit, the
    main button opens the main link and „Padariau“ (a hand-in: „Įkėliau“)
    stands beside it as the second, quiet button. Opening **any** link of
    the task counts as opened: the main button, the title or one of the
    small link buttons. After that „Padariau“ / „Įkėliau“ is the main button
    and „Atidaryti dar kartą“ (the main link again) a quiet link under it. A
    task with no link shows „Padariau“ at once. „Ne šiandien“ (decision #16,
    second amendment, brief `SKIP-1-not-today`; `PlanCore.canPutOff`) is a
    small text link under the buttons, before and after, and puts the task
    off as before; its tap area is at least 44 px high and at least 16 px
    below „Padariau“ / „Įkėliau“, so a press does not land on the wrong one. It stands on a lesson, an Eduka task and a hand-in whose
    subject is not `lietuviu`, `matematika` or `anglu` (a missing or unknown
    subject counts as not main), of the day or old, and on an old hand-in of
    any subject, so the queue of old work still moves on; a day's own or
    returned task of the three main subjects has none, a hand-in included,
    and a trainer task never has one. A new screen holds taps for a moment (`S.holdUntil`), so
    a second tap never lands on a button that just appeared, the second
    button included. A child can so press „Padariau“ without opening
    anything: a parent confirms child steps, and a reader confirms or hands
    back hand-ins and Eduka tasks;
  - a lesson: its steps as a numbered list and its links as small buttons;
    main button „Atidaryti pamoką“ (the `post` link, or the first link) with
    „Padariau“ beside it;
  - a hand-in: the note (six lines; „Skaityti visą“ opens the rest in place)
    and its links; main button „Atidaryti Classroom“ (the `post` link, else
    the Classroom to-do list) with „Įkėliau“ beside it, and „Ne šiandien“ as
    a link under them when the rule above allows it;
    a hand-in a reader returned shows the character and „Classroom dar nemato
    tavo darbo. Įkelk dar kartą.“;
  - a trainer task: „Pradėti“ only opens the trainer's link, before and
    after it was opened; there is no „Padariau“. The stop follows the
    trainer's result (the trigger `plan_trainer_done`, 14.4) and nothing
    else: once the link was opened on this visit and a step is still open,
    one quiet line stands under the button, „Kai baigsi užduotis, sustojimas
    pasižymės pats.“ (`taskView(…).wait`); a trainer card with no link shows
    the title and that line, and no button. The page already reads the day
    again when the child comes back to its tab; when the trainer task on
    screen is done after that read (`PlanCore.finishedByRead`), the child
    moves on as after „Padariau“: „Puiku!“ with its points, then the day's
    plan, where its stop is ticked. A trainer step `ticked` before this
    change shows as before (done on the path);
  - an Eduka task: „Pradėti“ opens its link, with „Padariau“ beside it;
  - any task with a step a parent gave back (`returned_by: "parent"`) shows
    the character `back` and „Tėvai grąžino šį darbą. Pabaik jį ir pažymėk
    dar kartą.“ (`taskView(…).back`); on a hand-in a reader also returned,
    this line wins. Like any returned task it comes first in the day. No red,
    no word about checking.
  - **a lesson with voice** (decision #15, brief `VOICE-1-listen-button`):
    after the day is read, the page asks `plan_media_day` for the same
    learner and day (`PlanCore.mediaByLesson`: every recording that is on, the intros first; an address that is not
    https is left out). On every task screen of a lesson that has an entry,
    whatever the step, one button per recording stands under the title,
    above the steps, as large as the main button and in the page's own style,
    quieter in colour: „▶ Naujos temos paaiškinimas“ for an explanation of a
    new topic (`plan_media.kind` `intro`, brief `DAY-2-page`), „▶ Klausyk
    pamoką“ for a narration; a lesson with both shows both, the intro first
    (`PlanCore.listenViews`). Its press
    opens a player inside the page — a `<video>` with the browser's own
    controls, `playsinline`, as wide as the screen allows — started by that
    same press, with „Uždaryti“ under it; nothing opens in a new tab. A second
    press starts it again from the beginning; leaving the task stops it. When
    the recording reaches its end the page calls `plan_media_heard` once
    (`PlanCore.heardToSend`: once a visit, and never for one already heard; a
    failed call is tried again at the next end), and from then on the button
    reads „✓ Išklausyta · klausyti dar kartą“; it can be played again any
    number of times. A file that cannot be played: the calm line „Įrašo dabar
    atidaryti nepavyko.“ in place of the player; nothing else changes.
    **A failure leaves the day as it was**: a failed or refused
    `plan_media_day` counts as an empty list and shows nothing; the answer is
    kept apart from the day's, so no failure of the call, the file or the
    player changes the tasks, the steps, „Padariau“ or the stars.
    A recording a parent switched off (`off`) is not offered: no button for
    it; a second recording of the lesson that is on keeps its own button
    (`PlanCore.mediaByLesson`).
  - **A recording lives in its lesson** (brief
    `UNIFY-4-recording-in-lesson`, replacing the child's list of
    `VOICE-7-find-recordings`): the child plays a recording only on its
    lesson's task screen; there is no row „Pamokos su balsu“ on the day's
    plan or the end screen and no list screen. The builder chooses the day
    such a lesson stands on (brief `DAY-2-page`); an old one is old work like
    any other, offered by the end screen in pool order. Every stop of a
    lesson with a recording not heard carries 🎧 (any of its recordings).
    Once a recording is heard its button reads „✓ Išklausyta · klausyti dar
    kartą“ on its task screen; the mark goes when none is left unheard.
  Every link opens in a new tab (`rel="noopener"`, https only); after the main
  link was opened, „Atidaryti dar kartą“ stays as a small link. When the task
  has a main link (the address its main button opens: a lesson's `post` link
  or first link, a hand-in's `post` link or the Classroom to-do list, a
  trainer or Eduka task's link; `taskView(…).titleUrl`), the title (still
  the `h1`, underlined) is a link to it in a new tab and counts as opened
  exactly like the main button (so does a small link button of a task that
  is not a trainer); with no link the title is plain text. „Padariau“ /
  „Įkėliau“ calls `plan_tick` for every open step of the lesson, whatever its
  `confirm`, except a step of kind `trainer` (`PlanCore.stepsToTick`; only the
  trainer's result marks it); then the band „Puiku!“ with the next reward sticker and „+N ⭐“
  (the points just ticked, and the old-work bonus when the press finishes an
  old task, `PlanCore.donePoints`; a trainer task the re-read shows done the
  same through `PlanCore.finishedByRead`) for 1.3 s and a short sound made in code, then the
  day's plan. A failed save keeps the task open with the calm line „Nepavyko
  išsaugoti. Patikrink internetą ir paspausk dar kartą.“ „Ne šiandien“ moves
  on without a tick. On a task of the day that has it
  (`PlanCore.putOffOnServer`: not old, lane `today`, not a trainer task, not
  a main subject) it calls `plan_put_off(…, true)` (decision #16, third
  amendment): the task stays put off on every visit and device, and the
  stars and the day's star follow the answer's `day_passed` at once, as
  after a tick (`PlanCore.putOffSaved`), with the day's sound when the day
  just turned passed; then the day is read again. „Daryti dabar“ and a press
  on a put-off stop call it with `false` first (the page shows the task as
  taken back at once). When the function is not in the database yet (404),
  refuses or the call fails, nothing is shown and the task is put off for
  this visit only. On an old task it holds for the day on this device, also
  after the page is opened again (14.3); an old task is never sent.
- **The end of the day** (no task left): „Šiandienos užduotys padarytos!“ with
  the character, „Gavai +10 ⭐ už dieną.“ when the server says the day is
  passed, the row „Seni darbai šią savaitę“ (five boxes, a tick per old task
  done this week, from `stars.old_week`, else counted from the day's lessons),
  and one main button „Dar vienas senas darbas +N ⭐“ while the pool has a
  task not in the list; it opens the first such task, the one the press adds
  to the list, never one put off or done that day. N is the task's open
  points plus the old-work bonus (`PlanCore.oldReward`: `stars.old_bonus`, 5
  when the server does not send it). When `nextOld` gives nothing and no task
  was put off, a calm line stands in the button's place
  (`PlanCore.endLine`, brief `DAY-2-page`): „Planas šiandien dar
  neatnaujintas. Papildomos užduotys atsiras vėliau.“ when today's plan was
  not refreshed today (`PlanCore.notRefreshedToday`, below), else „Daugiau
  užduočių šiandien nėra. Gali ilsėtis!“; with tasks put off nothing is
  added (their list is there). Under it, always, the quiet link „Grįžti į
  dieną“ shows the day's path (the screen `path`: the path even when no task
  is left; its button then reads „Toliau“ and leads back to the end screen).
  The end screen comes when every task of
  the list is done or put off, so when the day's own (and returned) tasks
  are done; after an old task taken from it is done it comes again with the
  next offer. A day with no lessons of its own shows the end screen at once
  (no day's ten), with the offer. With tasks put off (`PlanCore.endView`):
  when the day's ten count (`stars.passed`), it is the finished day
  („Šiandienos užduotys padarytos!“, the character, „Gavai +10 ⭐ už
  dieną.“) and under it a quiet list „Atidėta:“ with each put-off task and
  „Daryti dabar“; when they do not count, „Beveik viskas.“ and the same list
  without the title. „Daryti dabar“ takes the task back (an old task off the
  stored put-off list, a task of the day on the server too) and opens it.
- **„Mano žvaigždutės“**: „⭐ N šią savaitę“, the week row Pr A T K Pn Š from
  `stars.passed_days`, the old row, „Atgal“, and a small grey line „Lipdukų
  autoriai: Surfsup.Vector, stickerfolio, MEDZ, Stickers, DinosoftLabs ir
  Valueinvestor, www.flaticon.com“: each author's name links to the author's
  Flaticon page (`planas/stickers/CREDITS.md`), „www.flaticon.com“ to
  `https://www.flaticon.com/`, all in a new tab.
- The day's ten depend on the day's own work only, as the server counts them;
  a task of the day put off on the server is left out (14.2).
  **The old-work bonus** (brief `UNIFY-3-old-work-bonus`): an old task done
  earns `stars.old_bonus` (5) on top of its own points, counted by the server
  (14.4); on the page `PlanCore.starsAfter` adds it to `today`, `week` and
  `old_week` when a press makes an old task done, and takes it away when one
  is made not done, so the counter is right before the next read; a server
  without `stars` (`PlanCore.starsOf`) counts it from the lessons.
  The child's view never says "waiting" or "we will check", and has no red
  counters or overdue numbers. A day with nothing for the child: „Šios dienos
  planas dar neparuoštas.“
- **Stickers**: `planas/stickers/`, 256 px PNG, shown at about 68 px (`h`) and
  84 px (`l`): `s-<subject>.png` (matematika, lietuviu, anglu, gamta, pasaulis,
  visuomene, daile, muzika, technologijos, fizinis, informatika, tikyba — also
  for etika —, klase, kita for any other), `<who>-hello`, `-end`, `-stars`,
  `-back` and `<who>-rew-1` … `-rew-5` (the band takes the next one each
  time). A picture that does not load is replaced by an emoji (an `error`
  listener), so the page works without the files. The trainer (`/` and
  `/l/uzduotys/`) shows none of them since brief `LOOK-B2-trainer-look` (§7).
- After every screen change taps on the day are ignored for 600 ms, so a
  double tap cannot land on what appeared under the finger. A `plan_day`
  answer sent before a tick, or before a tick's answer came back, is dropped
  and the day is read again.
- **The parents' view** (`#patvirtinti`; „Uždaryti“ or leaving the hash closes
  it): a view of its own. While it is open the page shows the panel and none
  of the child's screens: no header (dots, star counter), no day's plan, task,
  end or stars screen. Closing it brings the child's page back on the screen
  it was on. The family-code form, the no-connection and the stale-plan
  notices work in it as on the child's page (the notices stand above the
  panel). A parent's `#patvirtinti` on a device without a token opens the
  panel once the family code is in.
  - At the top: the title „Tėvams · H“ (or „L“, and „· gruodžio 4 d.“ when the
    day is not today), then two buttons „H“ and „L“, the shown child marked
    (`aria-pressed`), then „Uždaryti“, all on one line; under 520 px a long
    title (with the date) wraps inside its own space and never runs under the
    buttons. Under them, when today's plan was not
    refreshed today (`PlanCore.notRefreshedToday`, brief `DAY-2-page`), one
    calm line „Planas šiandien dar neatnaujintas, rodoma vakar sudaryta
    diena.“; the child's screens show nothing of it. The other child's button loads that
    child's panel for the same day (14.1); the parent-code field is emptied
    first and the page loads again, so nothing typed survives.
  - **Date labels** (`PlanCore.dueLabel`, on the device's date): every row of
    „Įkelti į Classroom“, and every row of „Laukia patvirtinimo“ whose lesson
    is a hand-in with a date, carries a label in front of the rest of its
    small line: past — „vėluoja nuo lapkričio 23 d.“ in red tones (the only
    red on the site; the child's screens have none); today — „iki šiandien“
    in amber; later — „iki gruodžio 9 d.“ plain; no date (uploads only) —
    „be termino“ plain. The words always carry it (contrast at least 4.5:1).
    In every list the late rows come first, the oldest date first; the other
    rows keep their order (`PlanCore.lateFirst`).
  - **A row names its lesson and links to it** (ninth amendment): the small
    line of a row of „Laukia patvirtinimo“ reads subject, the lesson number
    when there is one, title, points and who marks it („Matematika · 61
    pamoka · title · +2 · vaikas pažymėjo“; `PlanCore.rowSmall`; a row of a
    lesson the child put off today ends „· ne šiandien“), and of
    „Patvirtinta šiandien“ the same without who. A row whose lesson has a link
    (`PlanCore.rowLink`: its `post` link, else its first safe link) shows it
    as a small link beside the text: „Atidaryti Classroom“ for a `post` link,
    „Atidaryti pamoką“ otherwise; new tab, `rel="noopener"`, outside the
    row's `<label>`, so opening it never changes the checkbox. In „Įkelti į
    Classroom“ a row whose lesson is among the day's lessons gets the same
    link; the others stay as they are.
  - „Laukia patvirtinimo“, in three groups, in this order (a group with no row
    is left out), each row with its subject, lesson and points: every `ticked`
    step whose `confirm` is `child` or `parent`, from any lesson of the day
    whatever its lane (selected); the open `parent` steps of the `today`
    lessons (not selected); the open `parent` steps of the `later` and `parent`
    lessons, folded under „Iš ankstesnių dienų (n)“ (closed each time the panel
    opens; not selected, each selectable when unfolded; a row chosen there stays
    chosen when the group is folded again, and is sent with the others). When
    nothing waits: „Šiuo metu nėra ko tvirtinti.“ Then the parent code in a password field;
    „Patvirtinti pažymėtus“. The field is emptied on every press. Wrong code:
    „Kodas netiko. Pabandykite dar kartą.“; lock-out: „Per daug bandymų.
    Pabandykite dar kartą po 15 minučių.“
  - **„Grąžinti“** (ninth amendment; no code since the tenth, brief
    `USE-2-give-back-no-code`): every row the child marked (`ticked`) has a
    small button „Grąžinti“, outside the row's label; rows the child did not
    mark have none. It needs no parent code: it sends `plan_return` with the
    device token and the step only, and neither reads nor empties the code
    field, so a code typed there for approving stays. It shows „Grąžinama…“,
    then „Grąžinta vaikui.“, or „Šis žingsnis jau nebuvo pažymėtas.“ when
    nothing changed; a lost sign-in goes back to the family-code form as
    elsewhere; a failed request says „Nepavyko grąžinti. Patikrinkite
    internetą ir pabandykite dar kartą.“ The message stands under the list.
    Every button of the panel is off while a request runs.
  - „Įkelti į Classroom“: the `uploads` list, one line each with subject and
    title, then the date label and where; the `parent` lane ones folded under
    „Seni darbai (n)“. A hand-in whose steps are all confirmed is not in it
    (14.4; from a server without `uploads`, `PlanCore.uploadsOf` applies the
    same rule to the day's lessons).
  - **A lesson with voice** (brief `VOICE-1-listen-button`): the first row
    of that lesson in the panel (in the order „Laukia patvirtinimo“, „Iš
    ankstesnių dienų“, „Patvirtinta šiandien“) carries one line „Pamoka su
    balsu: išklausyta gruodžio 10 d. 18:40“ (the device's clock) or „Pamoka su
    balsu: dar neišklausyta“, and a small „Tekstas“ toggle that shows the
    narration and, under it, the reason (`PlanCore.mediaParentView`). A lesson
    with an entry and no row in the panel gets a row of its own under
    „Pamokos su balsu“ (its subject, title and link), shown only when there is
    such a lesson (`PlanCore.mediaPlaces`; every recording of the lesson, on
    or off, `PlanCore.mediaAllByLesson`). No code is needed for any of it.
    The block of an explanation of a new topic (`intro`) carries the line
    „Mūsų paaiškinimas, ne mokytojos.“ under the reason, and under the
    heard line while „Tekstas“ is closed (`mediaParentView(…).own`, brief
    `DAY-2-page`).
    Beside „Tekstas“ stands the switch (brief `VOICE-4-switch-off`,
    `PlanCore.mediaSwitch`): while the recording is on, a quiet „Išjungti“;
    while it is off, the line reads „Pamoka su balsu: išjungta“ and the
    button „Įjungti“. One press calls `plan_media_set` with the device token
    only — no question, no code; every button of the panel is off while it
    runs. On success the line changes at once and the short notice „Įrašas
    išjungtas.“ / „Įrašas įjungtas.“ stands under the recording's line
    (`PlanCore.mediaSetOutcome`); a lost sign-in goes back to the
    family-code form as elsewhere; any other failure says „Nepavyko. Bandyk
    dar kartą.“ and nothing changes. „Tekstas“ and the reason work the same
    on or off.
    Before „Tekstas“ stands a quiet „▶ Klausyti“ (brief
    `VOICE-7-find-recordings`, `PlanCore.parentListen`), on a recording that
    is on or off alike: its press opens the same player under that row and
    starts it; a second press on the same row starts it again; another row's
    press closes the first; „Uždaryti“ closes it. **The parents' listening
    does not count as heard**: „heard“ means the child heard it, so the
    parents' player has no "ended" listener at all (`PlanCore.endOf`) and
    never calls `plan_media_heard`. Like the child's player, it keeps playing
    whenever the view is drawn again („Tekstas“, „Išjungti“ / „Įjungti“ on
    any row, switching the playing recording itself off, approving, undoing,
    „Grąžinti“, the page's re-read on return): the same player is put back
    under its row. It stops only when the parents' view is closed or the
    learner is switched, when its recording has no row in the view any more,
    when another player starts, on „Uždaryti“, or when it fails.
  - „Taškai“: today, this week, and the points waiting for a check.
  - „Patvirtinta šiandien“: the day's steps approved today (on the device's
    clock), each with „Atšaukti“ (`plan_reopen`, the same code field; „Atšaukta.“).
  - **Two tabs** (decision #18, brief `PROGRESS-1-overview`): under the title
    and the switch, „Apžvalga“ (`#apzvalga`) and „Patvirtinimas“
    (`#patvirtinti`: everything above, as it was), links to the two hashes,
    the shown one marked (`aria-current`). The switch between the children,
    „Uždaryti“, the family-code gate, the notices and Back work on both; the
    switch keeps the tab. Leaving „Patvirtinimas“ empties the parent-code
    field and stops the parents' player. While „Apžvalga“ is shown the page's
    column widens (no sideways scroll from 375 to 1280 px).
  - **„Apžvalga“** is read (`plan_overview`, with the device's minutes east
    of UTC) when its tab opens and with every read of the day (on load and
    when the page comes back to the front). A failed read shows the last one
    under the notice „Nėra ryšio. Rodoma anksčiau įkelta apžvalga.“ with
    „Bandyti dar kartą“, or, with none, „Apžvalgos įkelti nepavyko.“ and that
    button; a database without the function (the REST layer answers 404)
    shows „Apžvalga dar neparuošta.“ and everything else works
    (`PlanCore.overviewOutcome`, `overviewView`). From top to bottom:
    1. the week card (`PlanCore.weekCard`): „Ši savaitė: 2 val. 55 min iš 7
       val. 30 min“, one bar, and „Šiandien 55 iš 95 min. Liko darbų: 4“
       („Šiandien viskas padaryta.“ with none left, „Šiandien užduočių nėra.“
       with no minutes; on another day its date, „Gruodžio 4 d.:“, instead of
       „Šiandien“). Week goals are one constant, `PlanCore.WEEK_GOALS`
       (minutes; maths, Lithuanian, English, the rest: H 150, 150, 60, 90; L
       90, 120, 45, 45). Lighter weeks (decision #17, second amendment):
       `PlanCore.LIGHT_WEEKS` (Monday of the week → share: 2026-12-21 0.3,
       2026-12-28 0.4); `PlanCore.weekGoals` gives a learner's goals for the
       week of the shown day, each subject × share rounded to 5 minutes (H
       45, 45, 20, 25 and 60, 60, 25, 35), any other week the normal ones;
       the week is the overview's own (`week.from`), else the Monday of the
       shown day (`overviewWeek`); the week card and the table both use it.
       A bar never passes 100 % (`barPct`); the numbers may.
    2. the table (`PlanCore.subjectRows`): Matematika, Lietuvių, Anglų, Kiti
       dalykai; „Laikas šią savaitę“ (bar and „60 / 150 min“), „Liko darbų“
       („2 iš 13“), „Temos“ (a chip per state with its count, or „dar
       nematuojame“). A row with topics opens them below it by a real button
       (`aria-expanded`, keyboard; a press anywhere on the row does the same);
       Matematika is open at the start. On a phone (under 600 px) it stays the
       same four-column table with one head row, compact (14 px, smaller
       cells, a bar of about 80 px; „Liko darbų“ and the chips wrap inside
       their cells), and the overview drops the outer frame's border and side
       padding; nothing scrolls sideways at 360 and 375 px, and the panel's
       head row (title, „H“, „L“, „Uždaryti“) stays on one line.
    3. a topic: its label and a chip (`PlanCore.topicState`): „✔ Moka · 98 %“
       (at least 85 % right at the first try, at least 10 tasks, on at least
       2 days), „◐ Mokosi · 70 %“ (at least 60 %, or 85 % on one day only),
       „✖ Dar nemoka · 43 %“, „? Per mažai užduočių“ (fewer than 10). Sign
       and word always; text contrast at least 4.5:1. The chip stays on the
       right; a long label wraps on the left.
    4. „Liko iš šios savaitės“ (`PlanCore.weekLeft`, brief
       `PROGRESS-3-week-left`), from `week_left`: the title „Liko iš šios
       savaitės: 3 val. 20 min“ (`hoursText` of the minutes of the elements
       with `later` false); a line per subject for the lessons, the name and
       its lesson numbers joined by `lessonNumbers` („Lietuvių 48–51“, only
       the name without a number), its minutes on the right („90 min“), the
       cards of one subject always one line, in the order maths, Lithuanian,
       English, the others by code; then a line per hand-in with `later`
       false, „Matematika: <title>, iki gruodžio 18 d.“ (no date: no „iki“;
       a `due` before today: „vėluoja, buvo iki …“), its minutes on the
       right, a long title wrapping on the left; then, quieter, under „Galima
       ir vėliau“, the hand-ins with `later` true, „Anglų: <title>, iki
       sausio 8 d.“, no minutes, not in the total. A hand-in's title is
       cleaned in both lists (`PlanCore.wlTitle`): a leading week label („15
       savaitė (gruodžio 14-20 d)“, „15savaitė (…)“), then a leading
       „Tema:“, and one trailing full stop are dropped („?“ and „!“ stay);
       nothing left: the title as it was. With no element of `later` false:
       the title „Liko iš šios savaitės“ and „Šios savaitės mokyklos darbai
       padaryti.“ (and the later ones, if any). An answer without
       `week_left` (the older function): no card. `?mock=` has made-up
       elements, `mock=empty` an empty list.
    5. „Artimiausios dienos“ (`PlanCore.outlookDays`, `dayLines`,
       `lessonNumbers`): the next five days of `outlook` after the viewed day,
       „Ketv. 17“, a line per subject with its lesson numbers (numbers and
       ranges such as „58–59“ or „58-59“ are read as numbers and merged: „81“,
       „82“, „83–84“ is „Lietuvių 81–84“, two in a row are a range too, only
       gaps give commas, „Gamta 13, 15“; anything else stays as given, placed
       by its first number), a test as
       „Matematikos kontrolinis“, all trainers as one „Treniruotė“ /
       „Treniruotės“, the minutes, and „+ 40 min mūsų užduočių“ when
       `missing` is at least 10. A day's `kind` is `study`, `saturday` or
       `rest`; a `rest` day without lines says „Laisva diena“. Five columns
       from 720 px, one below. Without
       an outlook: „Artimiausių dienų planas atsiras po kito atnaujinimo.“
    6. H only, „Iki testų“ (`PlanCore.testsView`, dates in
       `PlanCore.TEST_DATES`: practice tests 2026-12-22/23, 2027-01-27,
       2027-02-10, 2027-02-22; tests 2027-03-01 and 2027-03-03): one thin
       grey line from today to 1 March, a small dot per practice test placed
       by its date (filled once past), „Šiandien“ on the left, „Kovo 1
       skaitymas / Kovo 3 matematika“ on the right, and one sentence „Kitas
       žingsnis: pirmas bandomasis testas, gruodžio 22–23 d.“ (then the next
       one, then the tests). No countdown, no strong colour; hidden after
       the last test.
    2a. „Treniruotės“ (decision #18, brief `PROGRESS-4-practice-days`),
       right above „Bandomieji testai“ and built from its parts. Read
       (`plan_practice`, `p_day` = the page's day) with the overview. A row a
       finished practice set: the date, the subject, „teisingai 8 iš 10
       užduočių“ (`PlanCore.practiceScore`, the trainer's own two counts;
       „užduoties“ after a number ending in 1 but not 11), the bar, the
       minutes. A task is an item whose answer has a boolean `correct`,
       numbered in the set's order (`practiceTasks`): right (`attempts` 1, or
       missing and `stars` not 1), a later try (right, `attempts` above 1, or
       missing and `stars` 1: the older flow of `syllable_build` and
       `word_gap` saves no `attempts`) or „✗ neteisingai“; the last two are
       the slips. A later try's word: „✓ iš antro karto“, „iš trečio karto“,
       „iš ketvirto karto“, else „ne iš pirmo karto“. An opened row: „Suklydo“
       and one line counting the slips (`slipLine`), then every slip already
       open: the prompt, text and picture, „Atsakė“ (`first_answer`, else
       `answer`), „Antras bandymas“ (`answer`, at `attempts` 2; above 2
       „Paskutinis bandymas“; no line for what was not kept),
       „Teisingai“ and the steps. With no slip instead: „Visos užduotys
       išspręstos teisingai iš pirmo karto.“ Then „Visos užduotys (10)“, a
       press on which lists every task, closed. The line of a `quick_math`
       shows its sum, of a `word_gap` its sentence. An answer that cannot be
       fully said in words has no line; a type without words (`letter_hunt`,
       `letter_flash`, …) none of the three. „Rodyti senesnes“ under the
       list, while the last answer said `older`, asks with `p_day` 7 days
       earlier and adds the rows below, each once (`practiceAdd`,
       `practiceNext`). No set in the seven days but older ones: „Per
       paskutines 7 dienas treniruočių nebuvo.“ and the link; none at all, or
       a database without `plan_practice` (404): no card. Another failure: a
       calm line and „Bandyti dar kartą“ (`practiceCard`). `?mock=` gives
       both children three made-up sets and one older (`mockPractice`);
       `mock=empty` none.
    2b. „Bandomieji testai“ (decision #19, brief `TEST-2-parents-result`),
       under „Treniruotės“, only for a child with a finished test. Read
       (`plan_tests`) with the overview. Quiet: a row a test, „Gruodžio 22
       d.“, the subject, „21 iš 30 taškų“ (`PlanCore.scoreText`: „taško“
       after a number ending in 1 but not 11), a bar, the minutes used; a
       row is a real button (`aria-expanded`, keyboard) and its press opens
       the test: first „Temos“, the topics in the labels of the overview's
       `topics`, each „3 iš 6 tšk.“, weakest first (the lowest share, then
       the most points, then the label; tasks with no or an unknown topic
       together as „Kitos užduotys“; `PlanCore.testTopics`), then
       „Užduotys“, every scored task in order (`PlanCore.testTasks`): its
       number, the prompt's beginning (`promptShort`), ✓, ✗ or
       „neatsakyta“, „1 iš 2 tšk.“, the seconds. A press on a task (a
       button too) shows the whole prompt (and `data.text` under it unless
       it only repeats the prompt, spaces collapsed), the picture through `svg.js` as
       the trainer draws it (`../svg.js` is loaded by the page), „Atsakė“
       and „Teisingai“ as text (`PlanCore.answerText`: a number, the chosen
       option, „2340 < 2430“, „6 · 4 – 24; …“) and the steps under
       „Sprendimas“. A broken item or answer never breaks the card: it is
       left out or reads „—“. No finished test, or a database without
       `plan_tests` (404): no card and no error. Another failure: the last
       list with „Nėra ryšio. Rodomi anksčiau įkelti testai.“, or with none
       „Bandomųjų testų įkelti nepavyko.“, and „Bandyti dar kartą“
       (`PlanCore.testsOutcome`, `testsCard`). Nothing on the child's
       screens leads here. `?mock=` gives H two made-up tests
       (`PlanCore.mockTests`); L and `mock=empty` none.
    7. a small note: „Laikas apytikslis, skaičiuojamas pagal užduotis.
       „Moka“: bent 85 % teisingai iš pirmo karto per 30 dienų, bent 10
       užduočių, bent dvi dienos.“
- **`#setup`**: „Kodų nustatymas“ in place of the plan: the one-time setup
  code, the new family code twice and the new parent code twice, all password
  fields, then „Nustatyti kodus“. Every field is emptied on every press. A
  repeat that differs or an empty field is said before anything is sent; the
  server's answers each get a calm line: `weak` („Naujas kodas per trumpas arba
  abu kodai vienodi…“), `bad` („Nustatymo kodas netiko…“), `locked`, `closed`
  („Nustatymas dabar uždarytas…“). After `ok` the fields go away, the page says
  that every device was signed out, and „Atidaryti planą“ leads to the
  family-code form.
- **States**: „Kraunama…“; no connection („Nėra ryšio…“ with „Bandyti dar
  kartą“; a plan already on screen stays); a plan last written more than 36
  hours ago gets „Planas paskutinį kartą atnaujintas {day and time}…“.
  **Not refreshed today** (`PlanCore.notRefreshedToday(updatedAt, now,
  dayIso)`, brief `DAY-2-page`): true when the viewed day is the device's
  today, it is 08:00 or later on the device's clock, and the newest refresh
  (`updated_at`) is of an earlier date on the device's clock. It changes only
  the end screen's line and the parents' line; the 36-hour notice stays as it
  is.
- The plan is read on load, after every finished task (for the week's
  points), and again each time the page comes back into view (not within 5
  seconds of the last read, and not while a tick or a parent's call is on its
  way). A page left open overnight reloads itself on return.
- The page works against the database before and after
  `2026-12-09-plan-5-give-back.sql`: without it no step says `returned_by`
  (a returned hand-in reads as a reader's return), and „Grąžinti“ answers
  with the calm failure line („Nepavyko grąžinti. Patikrinkite internetą ir
  pabandykite dar kartą.“) because `plan_return` is not there.
- The page works against a database without `2026-12-11-plan-7-media.sql`:
  `plan_media_day` is not found, the call fails, and that counts as no
  recordings; nothing else changes. Against a database without
  `2026-12-11-plan-8-media-off.sql` no entry carries `off`, so every
  recording counts as on, and „Išjungti“ answers „Nepavyko. Bandyk dar
  kartą.“ because `plan_media_set` is not there.
- The page needs `2026-12-10-plan-6-give-back-no-code.sql` for „Grąžinti“:
  against a database without `plan_return(p_token, p_step)` the REST layer
  finds no function for `{p_token, p_step}` and „Grąžinti“ answers with the
  same calm failure line; everything else works as before. So the database
  change is applied before the page is published.
- The page works against the database before and after
  `2026-12-06-plan-3-stars.sql`: without it no step is `returned`, the week
  row is lit only for the viewed day when `stars.passed`, and the old row is
  counted from the day's lessons. From a server without the second migration
  every lesson is `today` and the stars and the upload list are worked out
  from the day's lessons (no week number).
