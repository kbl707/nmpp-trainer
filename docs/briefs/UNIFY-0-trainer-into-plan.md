# UNIFY-0 — the trainer becomes part of the plan page

Brief date: 2026-12-14 · Repo: **nmpp-trainer** (step 1 also reads
**school-sync**) · Status: **draft for the advisor's review** (Fable), not yet
for an executor. Written on Opus at the operator's request; the operator will
have it checked before anything is built.

## What the operator asked
"Can it be one system: the trainer moves into the new system, its design is
adapted, and so on." Asked on 2026-12-14 after H finished his trainer set at
14:01 (Mac clock) and the day's plan still showed the trainer stop as open.

## What happened on 2026-12-14 (the trigger)
- H's set „Mišrieji ir dešimtainiai skaičiai – 1 diena“ was saved to `results`
  at 20:01 UTC, 24/24, not interrupted.
- The plan's trainer step (`plan_lessons.ext_key = 'trainer:<set id>'`, step
  kind `trainer`, `confirm = 'auto'`) stayed `open`. The plan learns a set is
  done only when school-sync rebuilds the plan (`sync/plan.mjs` reads
  `results` with `interrupted = false` into `doneSets`). Rebuilds run at
  07:00, 12:00, 17:00 and 20:00 on the Mac's clock and after the evening
  check; the last one before was 12:00.
- At 20:04:41 UTC the step became `ticked` through „Padariau“ on the plan
  page: `C.stepsToTick` returns every open step, `auto` ones included, so a
  child can mark a trainer stop done without doing the set.

## Today: two apps that meet only in the database
| | Trainer (`/`, `index.html`, `app.js`) | Plan page (`/planas/`) |
|---|---|---|
| Code | `app.js` 2,607 lines, `games.js`, `svg.js`, `styles.css` 1,224 lines | `plan.js` 1,623, `plan-core.js` 1,368, `plan.css` 704 lines |
| Who is the child | page address (`window.NMPP_LEARNER`, `?date=`) | device token from `plan_login` with the parent code |
| Writes | `results`, `progress` via `record_progress`; chest via `open_chest` | `plan_tick`, `plan_approve`, `plan_return`, `plan_media_*` |
| Rewards | stars per set, streak, treasure chest and avatar (SPEC §7.1, §7.4), weekly stats (§7.2) | stars per step and per day (§14) |
| Look | its own fonts and colours | the newer, calmer look |
| Special parts | ~15 item types (SPEC §5, §5.4–5.8, §13), anti-guessing retries (§7.3), reading timer, voice for L | day path, parents' view, recordings with voice |
| Other pages | `/h/`, `/l/` weekly timetables with „Atidaryti užduotis →“; `/l/uzduotys/`; `printables/` | — |

## The proposal, in steps
Each step is one brief, one branch, one PR, and is useful on its own. The
operator chooses how far to go; the advisor's recommendation is steps 1–3 and
to stop there unless the children's use shows a need for more.

### Step 1 — a finished set marks its plan stop done at once (S)
Executor-ready once reviewed.
- A database trigger on `results` insert (`security definer`, fixed
  `search_path`): when `interrupted = false`, the plan step of kind `trainer`
  on the lesson with `ext_key = 'trainer:' || new.task_set_id` and the same
  learner goes from `open` to `auto_done` (the state the builder uses for
  `auto` steps). Nothing else is touched; a step already ticked, approved or
  auto_done stays as it is.
- „Padariau“ on a trainer stop no longer ticks it. The trainer stop's button
  opens the trainer for that day instead (the card already has the link
  „Atidaryti užduotis“). `plan-core.js`: `stepsToTick` leaves out `auto`
  steps; whatever other `auto` kinds exist (Eduka, hand-in) are checked for
  the same hole and named in the PR.
- The plan page re-reads the day when it becomes visible again (the child
  comes back from the trainer tab), so the stop shows done without a reload.
- Tests: pure tests for `stepsToTick` and the visibility re-read; the
  migration tried in a transaction that is rolled back (insert a result,
  see the step `auto_done`; an interrupted result changes nothing; a second
  result changes nothing).
- Known limit to state: `results` is writable with the public key, so anyone
  with the key could mark a trainer stop done by writing a result. That is
  true of the rebuild today too.

### Step 2 — one look (M)
- The trainer takes the plan page's fonts, colours and header style. No
  change to how any item type works.
- Because it changes the children's screens, it follows the standing rule:
  research → three mockups with real data → the operator's wife's look →
  build.

### Step 3 — one door (M)
- The child opens only the plan page. The trainer stop opens the trainer in
  the same tab and „Atgal į planą“ returns to the day; the trainer learns the
  child and the date from the plan's token and the stop, not from the page
  address.
- The trainer checks the plan token with a new `plan_*` function before
  saving a result, so a result can only come from a signed-in device (this
  also closes step 1's known limit).
- `/h/`, `/l/` and `/l/uzduotys/` keep working as before during a transition
  period; when to drop them is an operator decision.

### Step 4 — one reward system (M, needs a decision first)
- Today a child earns trainer stars, a chest and an avatar in one app and plan
  stars in the other. One of these has to win, or they are joined (for
  example: the plan's stars count the trainer; the chest opens on plan stars).

### Step 5 — one codebase (L, not recommended now)
- Rewriting the trainer's item types as part of the plan page. Every item type
  would be rebuilt and re-tested with the children mid-school-year, for little
  the children would notice. Listed for completeness.

## Plan page fixes the operator asked for (added 2026-12-14, from H's screens)
These do not depend on the steps above and can go first. They are direct,
concrete asks from the operator, so they are built from a brief without the
three-mockup round; the operator looks at them on the live page after.

### Fix A — today's work earns the day; old work is a bonus on top (S–M)
- **Seen:** H's path for 12-14 shows „Dailė · Iš anksčiau · Lapkričio mėnesio
  atlikti darbeliai“ as a stop between today's lessons and „+10 ⭐ už visą
  dieną“. To a child it reads as part of the day that has to be done before
  the ten. The operator finds this demotivating.
- **What the code does today:** the server's `plan_day_sync` counts only
  `lane = 'today'` steps, plus any step whose `bonus_day` is that day
  (`plan_day_held`). On 12-14 the day was open because today's „Dailė 15“ was
  open, not because of the old task. So the rule is close to what the operator
  wants; what misleads is where the old task stands and how it looks.
- **What the operator wants:** the day's stars come from today's tasks only.
  Old work is offered after the day is done, as an extra: „Padaryk dar vieną
  seną darbą ir gauk +N ⭐“.
- **Build:**
  - on the path, the old task moves below „+10 ⭐ už visą dieną“, shown as a
    bonus stop with its own reward, and is offered only when today's stops
    are done (before that it is not on the path);
  - an old task never holds the day's ten (check every place that sets
    `bonus_day` and say in the PR whether it is still needed);
  - the bonus amount is one number the operator can change (proposal: +5 ⭐
    per old task, on top of the task's own points);
  - an old task that a child cannot finish on the page (a `hand_in` with
    `confirm = 'auto'`, like the photos of November's art works) is not
    offered as a bonus to the child; it stays in the parents' view.

### Fix B — a recording lives in its lesson, not in a separate list (S)
- **Seen:** the row „🎧 Pamokos su balsu“ under the path (brief `VOICE-7`).
  The operator asks why it is there: a recording should be inside its
  lesson. On H's page the list also shows recordings already heard.
- **Why the row exists:** the four first recordings belonged to old lessons
  that a child could not reach from the path; the list was the way in.
- **Build:**
  - remove the row and its list screen from the child's page; the parents'
    view keeps „▶ Klausyti“;
  - a lesson with an unheard recording is never hidden: if it is old work it
    comes onto the path as a stop (or as Fix A's bonus, if the operator
    prefers — decision 6 below), with „▶ Klausyk pamoką“ as its first step;
  - a lesson whose recording is heard shows it only on its own screen
    („✓ Išklausyta · klausyti dar kartą“), nowhere else.

### Fix C — the buttons on a lesson's screen (S)
- **Seen:** the main button is „Atidaryti Classroom“; „Padariau“ appears only
  after that button (or the title) was pressed on this visit
  (`S.opened`, `markOpened` in `plan.js`); „Ne šiandien“ is a second big
  button. Children often open the lesson's own document links in our page
  instead of Classroom, so „Padariau“ never shows; to get it they open
  Classroom, go back, and only then can they finish.
- **Build:**
  - the main button stays „Atidaryti Classroom“;
  - „Padariau“ is always on the screen as the second button (proposal: it
    becomes the main one once any of the lesson's links was opened, and opening
    any link of the lesson counts as opened, not only the Classroom one);
  - „Ne šiandien“ becomes a small text link under the buttons;
  - the same for „Įkėliau“ on hand-in lessons.
- **Trade-off to state in the PR:** the gate was there so a child does not
  press „Padariau“ without opening anything; a parent approves child steps
  anyway, so the gate is not the only check.

### Fix D — a clear way back to the day (S)
- **Seen:** on a lesson's screen there is no visible way back to
  „Šiandienos planas“. The way back today is the row of dots at the top
  (`#dots`, aria-label „Dienos planas“), which does not read as a button.
- **Build:** a visible „← Šiandienos planas“ link at the top left of every
  task screen, the same on the recordings, stars and trainer screens; the
  dots may stay as the progress row.

## Decisions the operator has to make
1. How far to go: step 1 only, steps 1–3, or further.
2. Rewards (step 4): keep the chest and avatar, keep only the plan's stars, or
   join them.
3. The old pages (`/h/`, `/l/`, `/l/uzduotys/`, `printables/`): keep or drop,
   and when.
4. „Padariau“ on a trainer stop: remove it (proposed) or keep it as a parent's
   override in the parents' view only.
5. Fix A: how many extra stars an old task gives (proposal +5), and how many
   old tasks a day may offer (proposal: one at a time, the next after it).
6. Fix B: an old lesson with an unheard recording comes onto the path as a
   normal stop, or only as Fix A's bonus.
7. Order of work. Proposal: Fix D, C, B, A (smallest and most visible first),
   then step 1, then steps 2–3 if wanted.

## What the reviewer should check
- That the trigger cannot change a step of another learner, another lesson
  kind, or a step a parent has returned (`returned_at`, `parent_returned_at`).
- That `auto_done` is the right state for a trigger, and that the next
  school-sync rebuild keeps it (the writer keeps done steps).
- That removing `auto` steps from `stepsToTick` does not leave a lesson that
  can never be finished on the page (a lesson whose only open step is `auto`).
- That steps 2–4 are worth their cost compared with step 1 alone.
- Fix A: that removing old tasks from the day's ten cannot be used to skip
  them forever (they stay in the parents' view and in the evening mail).
- Fix C: that an always-visible „Padariau“ does not make the parents' view
  fill up with unfinished work ticked as done.
- Whether Fixes A–D should be one brief each (proposed) or two.

## Rules that always hold
- Decision #8: the children are H and L only; no names of people, schools or
  teachers in the repo; mock data made up.
- Any database change is applied only with the operator's yes; tried first in
  a rolled-back transaction.
- Never commit `.claude/launch.json`. Executors never edit `docs/BRIEF.md` or
  `docs/decisions.md`. Plain commit messages, no attribution trailers.
