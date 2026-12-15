# UNIFY-0 — the trainer becomes part of the plan page

Brief date: 2026-12-14 · Reviewed 2026-12-15 by the advisor (Fable) against
the page code, the database functions and the plan builder; corrected in
place, see "Review" at the end · Repo: **nmpp-trainer** (some parts also touch
**school-sync**) · Status: **a plan, not a build brief.** Each part becomes
its own brief; the first is `UNIFY-1-trainer-link`. Nothing else is approved.

## What the operator asked
"Can it be one system: the trainer moves into the new system, its design is
adapted, and so on." Asked on 2026-12-14 after H finished his trainer set and
the day's plan still showed the trainer stop as open.

## What happened on 2026-12-14 (the trigger)
- H's set „Mišrieji ir dešimtainiai skaičiai – 1 diena“ was saved to `results`
  at 20:01 UTC, 24/24, not interrupted.
- The plan's trainer step (`plan_lessons.ext_key = 'trainer:<set id>'`, step
  kind `trainer`, `confirm = 'auto'`) stayed `open`. The plan learns a set is
  done only when school-sync rebuilds the plan (`sync/plan.mjs` reads
  `results` with `interrupted = false` into `doneSets`). Rebuilds run four
  times a day and after the evening check; none ran in those minutes.
- At 20:04:41 UTC the step became `ticked` through „Padariau“ on the plan
  page. A child's tick on an automatic step is how the page is meant to work
  for hand-ins and Eduka tasks: the child says "done", a reader then confirms
  it (`auto_done`) or hands it back. The trainer card has no such check: the
  builder never hands a trainer step back, so a ticked trainer step with no
  result stays `ticked` and the day passes on it.

## Today: two apps that meet only in the database
| | Trainer (`/`, `index.html`, `app.js`) | Plan page (`/planas/`) |
|---|---|---|
| Code | `app.js` 2,607 lines, `games.js`, `svg.js`, `styles.css` 1,224 lines | `plan.js` 1,623, `plan-core.js` 1,368, `plan.css` 704 lines |
| Who is the child | page address (`window.NMPP_LEARNER`, `?date=`) | page address (`?who=`); the device token from `plan_login` only says the device is the family's |
| Writes | `results` (plain inserts with the public key), `progress` via `record_progress`; chest via `open_chest` | `plan_tick`, `plan_approve`, `plan_return`, `plan_media_*` |
| Rewards | stars per set, streak, treasure chest and avatar (SPEC §7.1, §7.4), weekly stats (§7.2) | stars per step and per day (§14) |
| Look | its own fonts and colours | the newer, calmer look |
| Special parts | ~15 item types (SPEC §5, §5.4–5.8, §13), anti-guessing retries (§7.3), reading timer, voice for L | day path, parents' view, recordings with voice |
| Other pages | `/h/`, `/l/` weekly timetables with „Atidaryti užduotis →“; `/l/uzduotys/`; `printables/` | — |

## The steps
Each step is one brief, one branch, one PR, and is useful on its own. The
advisor's recommendation is steps 1–3 and to stop there unless the children's
use shows a need for more.

### Step 1 — a finished set marks its plan stop done at once (S)
Build brief: `UNIFY-1-trainer-link`. In short:
- A database trigger on a new `results` row: a result that is not interrupted
  turns the set's trainer step from `open` or `ticked` into `auto_done` and
  then runs `plan_day_sync`, so the day's ten arrive with it. A problem in
  the trigger never loses the result.
- On the page a trainer stop has no „Padariau“; its button only opens the
  trainer. `stepsToTick` leaves out steps of kind `trainer` and nothing else:
  hand-in and Eduka steps keep the child's tick.
- The page already re-reads the day when the child comes back to its tab
  (`onReturn`), so the stop shows done without a reload.
- Known limit: `results` is writable with the public key, so anyone with the
  key could mark a trainer stop done by writing a result. That is true of the
  rebuild today too; step 3 is where it can be closed.

### Step 2 — one look (M)
- The trainer takes the plan page's fonts, colours and header style. No
  change to how any item type works.
- Because it changes the children's screens, it follows the standing rule:
  research → three mockups with real data → the operator's wife's look →
  build.

### Step 3 — one door (M)
- The child opens only the plan page. The trainer stop opens the trainer in
  the same tab and „Atgal į planą“ returns to the day.
- The child and the date come from the plan page's address and the stop
  (the device token does not say which child). The two apps are served from
  the same site, so the trainer can read the device token the plan page
  keeps.
- To close step 1's known limit the trainer must save through a new
  token-checked server function, and the plain insert with the public key
  must be switched off. A check on the page alone closes nothing. After
  that, `/h/`, `/l/` and `/l/uzduotys/` save only from a signed-in device
  too; when to drop those pages is an operator decision.

### Step 4 — one reward system (M, needs a decision first)
- Today a child earns trainer stars, a chest and an avatar in one app and plan
  stars in the other; a finished set already earns in both. One of these has
  to win, or they are joined (for example: the chest opens on plan stars).

### Step 5 — one codebase (L, not recommended now)
- Rewriting the trainer's item types as part of the plan page. Every item type
  would be rebuilt and re-tested with the children mid-school-year, for little
  the children would notice. Listed for completeness.

## Plan page fixes the operator asked for (added 2026-12-14, from H's screens)
These do not depend on steps 2–5. They are direct, concrete asks from the
operator, so they are built from a brief without the three-mockup round; the
operator looks at them on the live page after.

### Fix A — today's work earns the day; old work is a bonus on top (S–M)
- **Seen:** H's path for 12-14 shows „Dailė · Iš anksčiau · Lapkričio mėnesio
  atlikti darbeliai“ as a stop between today's lessons and „+10 ⭐ už visą
  dieną“. To a child it reads as part of the day. The operator finds this
  demotivating.
- **What the code does today:**
  - The ten never waited for old work: `plan_day_sync` counts only
    `lane = 'today'` steps.
  - The page always puts one old task on the path (`dayTasks`: one place plus
    the presses of „Dar vienas senas darbas“), and the end screen
    („Šiandienos užduotys padarytos!“) comes only when every stop on the path
    is done or put off. An old lesson cannot be put off: „Ne šiandien“ exists
    only on hand-ins. So the day does not feel finished until the old task is
    done, which is what the operator saw.
  - The end screen already has „Dar vienas senas darbas +N ⭐“ (the task's own
    points) and the row „Seni darbai šią savaitę“ (five ticks, from
    `old_week` in `plan_day`).
  - `bonus_day` is something else: it holds a day's ten for work a reader or
    a parent handed back. It stays as it is.
- **What the operator wants:** the day's stars come from today's tasks only.
  Old work is offered after the day is done, as an extra: „Padaryk dar vieną
  seną darbą ir gauk +N ⭐“.
- **Build:**
  - no old task on the path by default; work that was handed back stays on
    the path as now;
  - the end screen comes when today's stops are done, and offers the next old
    task with its reward; an old task taken this way shows after the „+10 ⭐“;
  - the extra reward (proposal: +5 ⭐ per old task finished, on top of its
    own points) is counted by the server in `plan_day` from the old tasks
    done, in one constant like the day bonus. This is a database change.
  - hand-ins are offered like any other old task („Įkėliau“ works on them).
- **Cost to know:** today one old task a day is pushed onto the path; that is
  how a backlog shrinks (for example L's waiting maths lessons, beyond the one
  the day already holds). After this fix it shrinks only when the child takes
  the bonus. The waiting work stays in the parents' view and the evening mail.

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
    comes onto the path as a normal stop, with „▶ Klausyk pamoką“ first
    (decision 6);
  - a lesson whose recording is heard shows it only on its own screen
    („✓ Išklausyta · klausyti dar kartą“), nowhere else.
- **Also needed, in school-sync:** the nightly queue takes the soonest day
  first, and old lessons are re-dated to today at every rebuild, so it picks
  old lessons before tomorrow's new one. It should take the day's own and
  coming lessons first. Otherwise recordings keep landing on old lessons, and
  with one unheard recording at a time (decision #15) a child who skips it
  gets no new ones.

### Fix C — the buttons on a task's screen (S)
- **Seen:** the main button opens the lesson's Classroom post („Atidaryti
  pamoką“; on a hand-in „Atidaryti Classroom“). „Padariau“ / „Įkėliau“ appears
  only after that button or the title was pressed on this visit (`S.opened`,
  `markOpened` in `plan.js`); the lesson's other links do not count. Children
  often open those other links, so „Padariau“ never shows; to get it they
  open Classroom, come back, and only then can they finish. On a hand-in
  „Ne šiandien“ is a second big button.
- **Build:**
  - the main button stays as it is;
  - „Padariau“ / „Įkėliau“ is always on the screen as the second button; it
    becomes the main one once any of the task's links was opened, and any
    link counts;
  - „Ne šiandien“ becomes a small text link under the buttons;
  - a trainer stop is the exception: it has no „Padariau“ (step 1).
- **Trade-off to state in the PR:** the gate was there so a child does not
  press „Padariau“ without opening anything. A parent confirms child steps,
  and a reader confirms or hands back hand-ins and Eduka tasks, so the gate
  is not the only check.

### Fix D — a clear way back to the day (S)
- **Seen:** on a task's screen there is no visible way back to „Šiandienos
  planas“. The way back today is the row of dots at the top (`#dots`,
  aria-label „Dienos planas“), which does not read as a button.
- **Build:** a visible „← Šiandienos planas“ link at the top left of every
  task screen and of the stars screen; the dots may stay as the progress row.

## Order of work (advisor's proposal)
1. Step 1 (`UNIFY-1-trainer-link`): it fixes the bug that started this, and
   Fix C would otherwise make a false tick on a trainer stop easier.
2. Fixes D and C in one brief: the same screen and the same functions.
3. Fix A.
4. Fix B, with the queue change in school-sync as its own small PR.
5. Steps 2–3 if the operator wants them. Steps 4–5 are not planned.

## Decisions the operator has to make
1. How far to go: step 1 only, steps 1–3, or further.
2. Rewards (step 4): keep the chest and avatar, keep only the plan's stars, or
   join them.
3. The old pages (`/h/`, `/l/`, `/l/uzduotys/`, `printables/`): keep or drop,
   and when.
4. „Padariau“ on a trainer stop: removed in step 1. Whether the parents get a
   way to mark a trainer stop done by hand is open; not built.
5. Fix A: whether catching up may become voluntary (proposal: yes, and look
   again after a week); how many extra stars an old task gives (proposal +5);
   how many old tasks a day may offer (proposal: one at a time, the next
   after it).
6. Fix B: an old lesson with an unheard recording comes onto the path as a
   normal stop (proposal), or only as Fix A's bonus. As a bonus it may never
   be heard, and then no new recordings are made for that child.

## Review (2026-12-15, advisor on Fable): what was corrected
- Step 1 said `stepsToTick` leaves out every `auto` step. That would have
  broken „Įkėliau“ and Eduka tasks, where the child's tick is the design.
  Only steps of kind `trainer` are left out.
- Step 1's trigger did not run `plan_day_sync`, so the day's ten would not
  have arrived with the last stop; and it left a `ticked` step as it was,
  though a real result is better proof than a tick.
- Step 1 listed a re-read on return as work to do; the page already has it.
- Step 3 said the trainer learns the child from the device token and that a
  check on the page closes the open write. The token names no child, and only
  a server function plus switching off the plain insert closes it.
- Fix A told the executor to review `bonus_day`; that rule belongs to
  handed-back work and must stay. It said an old hand-in cannot be finished
  on the page; it can. It did not say that the end screen is what old work
  holds back, that the bonus button already exists, or that the extra stars
  need a database change.
- Fix C named the buttons of a hand-in as if every task had them.
- Fix D listed the recordings screen, which Fix B removes, and the trainer's
  screens, which belong to step 3.
- The order put Fix C before step 1.
- One line gave an event's time on two clocks; removed.

## Rules that always hold
- Decision #8: the children are H and L only; no names of people, schools or
  teachers in the repo; mock data made up.
- Any database change is applied only with the operator's yes; tried first in
  a rolled-back transaction.
- Never commit `.claude/launch.json`. Executors never edit `docs/BRIEF.md` or
  `docs/decisions.md`. Plain commit messages, no attribution trailers.
