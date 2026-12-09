# USE-1-give-back-any-order — four changes after two days of use

Brief date: 2026-12-09 · decision #14 (ninth amendment) · Repo:
**nmpp-trainer**, branch `use-1-give-back-any-order` · Executor: Opus ·
Size: M · Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #14 with all its amendments in
`docs/decisions.md` (the ninth is this task), `SPEC.md` §14 (14.2 „Returned
work and the held bonus“, 14.4, 14.5), `planas/plan-core.js`,
`planas/plan.js` (`planScreen`, `taskScreen`, `actButton`, `renderParents`,
`onReopen`), `planas/index.html` (the parents' panel), the page's stylesheet
(`.dstop`, `.dlab`, `.check-list`, `.line-list`), the plan sections of
`supabase/schema.sql` (`plan_reopen`, `plan_step_json`, the returned-work
part of `plan_put_day`, `plan_day_sync`, `plan_day_held`), the newest files
in `supabase/migrations/` and `tests/plan.test.js`. Then this file. This file
is the whole task. If the repo contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
Two days of real use by both children and a parent:
1. A child marked a task as done without doing it. The parent can approve it
   or leave it; there is no way to give it back.
2. A parents' row reads „Vadovėlis, 20–21 psl.“ with subject and title; the
   parent has to open Classroom to find which lesson it is.
3. The children tap the names on the page (the stop's name, the task's
   title) and do not always see the one button.
4. A child who does not want the first task now cannot do another one first.

## Rules that do not bend
- The site and the repo are public. Children are `h` and `l` only. No names
  of people, schools or places anywhere.
- Do not apply anything to the database and do not publish. The database
  change is a file; the advisor applies it after the operator's yes.
- The page must keep working against the database as it is today (before
  the change is applied): nothing breaks, „Grąžinti“ then answers with the
  calm failure line.
- No change of the builder, the readers, `plan_put_day`, `plan_tick`,
  `plan_approve`, `plan_reopen`, `plan_day_sync`, the stars' arithmetic, the
  sign-in or the setup form.
- Never commit `.claude/launch.json`. Never commit real task texts.
- Commit messages plain, no attribution trailers; the PR text too.
- Build in the order below (the thinnest path first) and commit each part
  on its own.

## Part 1 — the child's page: tap a stop, any order, tap the title
1. `planScreen`: every stop of the path whose task is not done opens that
   task: the whole stop (ring and label) is one button, `go("task", id)`.
   A stop put off on this visit („ne šiandien“) is taken back first, the way
   „Daryti dabar“ does it. A done stop and the day's star are not buttons.
2. The order is a suggestion only. „Pradėti“ / „Toliau“ stay and still open
   the first task not done. After any task the child lands on the day's
   plan as now. Nothing in `dayTasks`, the stars or the day's ten changes.
3. A stop that can be opened must not look switched off: today the `next`
   stops are greyed. Keep the ring highlight on the suggested stop (`now`),
   show the other open stops in full colour, keep „ne šiandien“ quieter.
   Tap targets as §14.5 says (64 px for `h`, 76 px for `l`); a visible focus
   ring; an accessible name that says the stop's name, its second line and
   that it opens the task; nothing depends on hover.
4. `taskScreen`: when the task has a main link (the same address the main
   button opens: a lesson's `post` link or first link, a hand-in's `post`
   link or the Classroom to-do list, a trainer or Eduka task's link), the
   title is a link to it, opening in a new tab, and it counts as opened
   exactly like the main button (the button then reads „Padariau“ /
   „Įkėliau“). With no link the title stays plain text. The title must still
   read as a heading (`h1`), look tappable without shouting (for example an
   underline), and wrap as before.
5. Fit: both children at 375 px wide, 768 × 1024 and 1280 × 800: no stop
   runs into the next, nothing is cut off.

## Part 2 — the parents' rows: the lesson number and a Classroom link
1. `approvable`, `approvedOn` (and through them `approvalGroups`): each row
   also carries `number` (`lessonHeading(lesson).number`, empty when none)
   and `link`: the lesson's `post` link, else its first safe link, else
   null (`safeLinks`), as `{url, post: true|false}`.
2. The small line of a row reads subject, the number when there is one,
   title, points and who marks it: „Matematika · 61 pamoka · title · +2 ·
   vaikas pažymėjo“. The same in „Patvirtinta šiandien“.
3. A row with a link shows it as a small link beside the text: „Atidaryti
   Classroom“ for a `post` link, „Atidaryti pamoką“ otherwise; new tab,
   `rel="noopener"`. It is outside the row's `<label>`, so opening it never
   changes the checkbox.
4. „Įkelti į Classroom“: a row whose lesson is among the day's lessons gets
   the same link; the others stay as they are.

## Part 3 — „Grąžinti“: a parent gives a marked step back
Database (a new file `supabase/migrations/2026-12-09-plan-5-give-back.sql`,
and the same text as a new section at the end of `supabase/schema.sql`, the
way the earlier plan changes are kept; safe to run twice):
1. `alter table plan_steps add column if not exists parent_returned_at
   timestamptz;`
2. `plan_return(p_token text, p_parent text, p_step uuid) returns jsonb`,
   built like `plan_reopen` (device token, parent code with the same
   lock-out, `security definer`, the same `search_path`, the same grants as
   `plan_reopen`). A step with `state = 'ticked'` and `confirm` in
   (`child`, `parent`) goes back to `open`: `ticked_at` null, `returned_at`
   and `parent_returned_at` = `now()`, and `bonus_day` set exactly as the
   returned-work branch of `plan_put_day` sets it (once, to the lesson's
   stored day, only when its stored lane is `today`). Then the step's day is
   synced. Any other state: nothing changes. Returns `{"ok":true,
   "returned":0|1}` or `{"error":"auth"|"code"|"locked"}`.
3. `plan_step_json`: as now, plus `returned_by`: `"parent"` while the step
   is `open`, `returned_at` is set and `parent_returned_at >= returned_at`;
   `"reader"` while it is `open` with `returned_at` set otherwise; else
   null. `returned` stays as it is. (A later return by a reader moves
   `returned_at` forward, so the step reads `"reader"` again without any
   change of `plan_put_day`.)

Page:
4. `renderParents`: every row of „Laukia patvirtinimo“ that the child marked
   (`row.ticked`) has a small button „Grąžinti“. It works like „Atšaukti“:
   it takes the parent code from the field (emptied at once), asks for the
   code when the field is empty, shows „Grąžinama…“, then „Grąžinta
   vaikui.“ or, when nothing changed, „Šis žingsnis jau nebuvo pažymėtas.“;
   a wrong code, a lock-out and a failed request answer as they do for
   „Atšaukti“ („Nepavyko grąžinti. …“). The message appears next to the
   list it belongs to. Buttons are off while a request runs. Rows the child
   did not mark have no such button.
5. The child's side: `taskView` returns the line to show for a returned
   task. A step returned by a parent (any kind of task): the character
   sticker `back` and „Tėvai grąžino šį darbą. Pabaik jį ir pažymėk dar
   kartą.“ A hand-in returned by a reader keeps „Classroom dar nemato tavo
   darbo. Įkelk dar kartą.“ When both are true the parents' line wins.
   A returned task already comes first in the day (`dayTasks`); keep that.
   No red, no word about checking or cheating.
6. `mockDay`: one variant with a parent-returned step, so the screen can be
   looked at with `?mock=`.

## Also
- `SPEC.md` §14.2, §14.4 and §14.5: the new column, `plan_return` in the
  functions' table, `returned_by`, the parents' rows, „Grąžinti“, stops and
  titles that open, any order.
- Tests in `tests/plan.test.js` for every changed or new core function: the
  rows' `number` and `link` (post link, first link, none, unsafe link), the
  returned line of `taskView` (parent, reader, both, neither, a missing
  `returned_by` from an older server), and whatever part 1 moves into the
  core. Keep the existing tests passing.

## Acceptance (put the output in the PR)
- `node --test tests/*.test.js`: all pass; the count before and after.
- `git diff --stat master`: only `planas/`, `supabase/`, `SPEC.md`,
  `tests/plan.test.js`.
- The SQL of the migration file and of the new `schema.sql` section are the
  same text (say how you checked).
- From a local preview with `?mock=` data, for `who=h` and `who=l` at 375 px
  and at desktop width, described plainly or as screenshots: the path with
  open stops in full colour; a stop other than the first opened by a tap
  and done, the path afterwards; a task's title opening its link and the
  button turning to „Padariau“; the parents' view with numbers, links and
  „Grąžinti“; the child's screen of a parent-returned task.
- What `plan_return` does to each state, as a table in the PR (the advisor
  runs it in a rolled-back transaction before it is applied).

## Out of scope
The builder and the readers; approving a whole lesson before the child
marks it; „Ne šiandien“ for lessons; any change of points; the header; the
end screen; the stars screen.
