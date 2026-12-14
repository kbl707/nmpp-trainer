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

## Decisions the operator has to make
1. How far to go: step 1 only, steps 1–3, or further.
2. Rewards (step 4): keep the chest and avatar, keep only the plan's stars, or
   join them.
3. The old pages (`/h/`, `/l/`, `/l/uzduotys/`, `printables/`): keep or drop,
   and when.
4. „Padariau“ on a trainer stop: remove it (proposed) or keep it as a parent's
   override in the parents' view only.

## What the reviewer should check
- That the trigger cannot change a step of another learner, another lesson
  kind, or a step a parent has returned (`returned_at`, `parent_returned_at`).
- That `auto_done` is the right state for a trigger, and that the next
  school-sync rebuild keeps it (the writer keeps done steps).
- That removing `auto` steps from `stepsToTick` does not leave a lesson that
  can never be finished on the page (a lesson whose only open step is `auto`).
- That steps 2–4 are worth their cost compared with step 1 alone.

## Rules that always hold
- Decision #8: the children are H and L only; no names of people, schools or
  teachers in the repo; mock data made up.
- Any database change is applied only with the operator's yes; tried first in
  a rolled-back transaction.
- Never commit `.claude/launch.json`. Executors never edit `docs/BRIEF.md` or
  `docs/decisions.md`. Plain commit messages, no attribution trailers.
