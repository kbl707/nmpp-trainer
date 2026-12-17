# PROGRESS-1-overview — the parents' overview, one row per subject

Brief date: 2026-12-17 · decision #18 · Repo: **nmpp-trainer**, branch
`progress-1-overview` · Executor: Opus · Size: M · Stop at PR-open.

Read first: `docs/BRIEF.md`, decisions #5, #8, #14, #17, #18, SPEC §5, §7.3,
§14, `planas/` (all files), `supabase/schema.sql` (the `plan_*` part),
`tests/plan.test.js`. This file is the whole task; if the repo contradicts it,
stop and report. Work in a git worktree of your own.

## Why
The parents want to see at a glance, per child and subject: how many hours,
what is left from the school, what the child can and cannot do, what comes in
the next days, and for H a quiet line to the March tests. The family chose the
"table of subjects" drawing.

## Rules that do not bend
- Public repo and site: only `h`/`l`, „H“/„L“; no names, places or time zones;
  made-up numbers in mocks, tests, screenshots and the PR. No attribution
  lines in commits or the PR.
- You do not apply the migration. Test it in one rolled-back transaction on
  project `loccjeqdokzazmjgsyxj` (`begin; …; rollback;` in one query, made-up
  rows on days of 2099, no live row changed; decision #5). Print no real row.
  Type no code into the live site; use `?mock=`.
- The Content-Security-Policy stays: no inline script or style (a bar's width
  is set through `element.style`). Text goes in as text, never as HTML.
- The child's screens, `app.js`, `games.js`, `h/`, `l/`, `docs/BRIEF.md`,
  `docs/decisions.md`, `.claude/launch.json` are not touched. Nothing on the
  child's screens leads to the overview.

## 1. Database — `supabase/migrations/2026-12-17-plan-11-overview.sql`, mirrored in `schema.sql`
a. `plan_steps.done_at timestamptz`: when the step was first done. A BEFORE
   trigger on insert/update: state `open` → null; on an UPDATE from `open` to
   another state → `now()`; any other change keeps it. On INSERT of a step
   already done → null (done before the plan knew it; not counted in a week).
   Backfill: `coalesce(ticked_at, approved_at)` for steps not open; a trainer
   step still without one takes the first `submitted_at` of a finished result
   of its set (`ext_key = 'trainer:' || set id`). The backfill changes no
   other column and no `updated_at`.
b. `plan_topics (learner, subject, slug, label, sort, primary key (learner,
   slug))`, learner and subject checked (`matematika`, `lietuviu`, `anglu`,
   `kiti`). Seed, in this order:
   - h matematika: `daugyba` „Daugybos lentelė“, `rastu` „Skaičiavimas raštu“,
     `plotas` „Perimetras ir plotas“, `lygtys` „Lygtys su x“, `laikas` „Laikas
     ir trukmė“, `uzdaviniai` „Kelių veiksmų uždaviniai“, `trupmenos`
     „Trupmenos ir dešimtainiai“, `diagramos` „Diagramos ir lentelės“
   - h lietuviu: `tekstas` „Teksto supratimas“, `kalba` „Kalba: laikai ir
     linksniai“, `kurimas` „Teksto kūrimas“
   - l matematika: `daugyba` „Daugyba iš 2, 3, 4“, `atimtis` „Atimtis
     išardant dešimtį“, `sekos` „Skaičių sekos ir atimtis“, `palyginti` „Kiek
     daugiau, kiek mažiau“, `eile` „Veiksmai iš eilės“
   - l lietuviu: `tekstas` „Teksto supratimas“, `zodis` „Praleistas žodis“,
     `skiemenys` „Žodžių dėliojimas iš skiemenų“, `rasymas` „Rašymas“
c. `plan_outlook (learner primary key, days jsonb not null, updated_at)`:
   written by the builder (another brief); `days` = `[{day, kind, minutes,
   missing, stops:[{subject, lesson_no, kind, minutes}]}]`.
d. New tables: RLS on, no policy, nothing granted to anon or authenticated,
   like the other `plan_*` tables; `service_role` may read and write.
e. `plan_overview_build(p_learner text, p_day date, p_offset int) → jsonb`,
   executable by no API role but `service_role`; and
   `plan_overview(p_token text, p_learner text, p_day date, p_offset int
   default 0) → jsonb`, granted to anon like `plan_day`, which answers
   `{"error":"auth"}` for a bad token and otherwise returns the first one's
   answer. `p_offset`: the device's minutes east of UTC, held to ±840; it
   turns `done_at` and `submitted_at` into the device's date. Returns:
   - `today {done, total, left}`: minutes of the lane-`today` lessons of
     `p_day`; `left` = lessons among them with an open step.
   - `week {from, to, subjects: {matematika, lietuviu, anglu, kiti}}`: minutes
     done Monday to Sunday of `p_day` by the date of `done_at`, every lane.
   - minutes of a step: its lesson's `minutes` shared out over its steps by
     weight: `read`, `video` 5; `hand_in` 30 in a `test`, else 20; else 10.
     Round once, at the end of each sum. Null minutes count as 0.
   - `school {subject: {done, total}}`: lessons with source `classroom` or
     `eduka`. Done: no open step. Still to do: an open step and `day` ≥ the
     newest day that has a `later` lesson (or ≥ `p_day` when none has); an open
     row of an older day is a leftover and counts nowhere.
   - `topics [{subject, slug, label, n, right, days}]` in `sort` order: every
     row of `plan_topics`, with the scored answers (`correct` a boolean) of
     finished results (`interrupted = false`) of the 30 days up to `p_day`
     whose item has `"topic": slug` in `task_sets.items`. `right` = `correct`
     and `attempts` 1 (a missing `attempts` is 1). The same set done twice:
     the first finished result counts. The similar task (`again`) is not
     counted. A slug that is not in `plan_topics` is left out.
   - `outlook {updated_at, days}` from `plan_outlook`, or null.
   - `subject` codes other than the three leading ones are `kiti`.
f. Item field `topic` (optional slug) described in SPEC §5; nothing else reads
   it. You do not write topics into live sets.

## 2. The page
a. The parents' view gets two tabs under the title: „Apžvalga“
   (`#apzvalga`) and „Patvirtinimas“ (`#patvirtinti`, today's panel as it is).
   H/L switch, „Uždaryti“, the family-code gate, the notices and Back work in
   both; the switch between the children keeps the tab. Old bookmarks to
   `#patvirtinti` still open the approvals.
b. „Apžvalga“, from top to bottom (widths 375 to 1280 px, no sideways scroll):
   1. Card „Ši savaitė: 2 val. 55 min iš 7 val. 30 min“, one bar, and the line
      „Šiandien 55 iš 95 min. Liko darbų: 4“ („Šiandien viskas padaryta.“ when
      0 are left, „Šiandien užduočių nėra.“ when total is 0). When the viewed
      day is not today, the date stands instead of „Šiandien“.
   2. A table, rows Matematika, Lietuvių, Anglų, Kiti dalykai; columns
      „Dalykas“, „Laikas šią savaitę“ (bar and „60 / 150 min“), „Liko darbų“
      („2 iš 13“), „Temos“ (a chip per state with its count; „dar
      nematuojame“ when the subject has no topic). A row with topics is a real
      button (`aria-expanded`, keyboard) that opens its topics below it;
      Matematika is open at the start.
   3. A topic row: label and a chip: „✔ Moka · 98 %“ (≥ 85 %, n ≥ 10, on at
      least 2 days), „◐ Mokosi · 70 %“ (≥ 60 %, or ≥ 85 % on one day only),
      „✖ Dar nemoka · 43 %“ (< 60 %), „? Per mažai užduočių“ (n < 10). Sign
      and word always; text contrast at least 4.5:1.
   4. „Artimiausios dienos“: the next five days of `outlook` after `p_day`:
      „Ketv. 17“, a line per subject with lesson numbers joined („Lietuvių
      81–83“, „Gamta 13, 14“, a `test` „Matematikos kontrolinis“, trainers
      „Treniruotė“ / „Treniruotės“), minutes, and when `missing` is at least 10
      a line „+ 40 min mūsų užduočių“. Five columns from 720 px, one below.
      Without an outlook: „Artimiausių dienų planas atsiras po kito
      atnaujinimo.“
   5. H only: „Iki testų“, quiet: one thin line from today to 1 March with a
      small dot per practice test placed by its real date, „Šiandien“ on the
      left, „Kovo 1 skaitymas / Kovo 3 matematika“ on the right, one sentence
      „Kitas žingsnis: pirmas bandomasis testas, gruodžio 22–23 d.“ No
      countdown, no strong colour. Dates in one constant: practice tests
      2026-12-22/23, 2027-01-27, 2027-02-10, 2027-02-22 (the operator may
      change them); tests 2027-03-01 and 2027-03-03. Past dots are filled; the
      sentence names the next step; after the last test the card is hidden.
   6. A small note: „Laikas apytikslis, skaičiuojamas pagal užduotis. „Moka“:
      bent 85 % teisingai iš pirmo karto per 30 dienų, bent 10 užduočių, bent
      dvi dienos.“
c. Week goals in one constant in `plan-core.js` (minutes: h 150, 150, 60, 90;
   l 90, 120, 45, 45). A bar never passes 100 %; the numbers may („105 / 90“).
d. The overview is read when its tab opens and when the page comes back to the
   front; a failed read shows the last one with the page's usual notice, or a
   retry. When the function does not exist yet (the page published before the
   migration) the tab says „Apžvalga dar neparuošta.“ and all else works.
e. Every rule (chip state, day lines, number ranges, hours text, dot places,
   next step, outcome of a read) is a pure function in `plan-core.js` with
   tests. `?mock=` gains an overview for both children, made-up numbers, and
   one with no outlook and no answers. `?mock=real` stays possible: a mock
   answer may be put in from outside the way `plan_day` is today, if it is.

SPEC §14 and README follow the code.

## Tracer bullet first
`?mock=1#apzvalga`: both tabs, the week card and the table for H. Then the
migration's function, then the rest.

## Acceptance (paste in the PR)
1. `node --test tests/*.test.js` output, with new tests for 2e.
2. One rolled-back transaction: made-up lessons, steps, sets and results of
   2099; the expected and the got `plan_overview_build`; the trigger's four
   cases; a tick, a give-back and `plan_put_day` still answer as before;
   `plan_overview` with a bad token; anon cannot run `plan_overview_build` nor
   read the new tables; how many rows the backfill fills (counts only).
3. Screenshots of `?mock=` at 375×812 and 1280×800, H and L, one subject open;
   no console errors; keyboard opens a row.
4. What you could not check.

## Not in this brief
Writing the outlook (school-sync, `PROGRESS-2`), topics in live sets, entering
practice-test points, „Pradėti / Baigti“ time, the email, the child's screens.
