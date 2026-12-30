# FIX-eduka-no-card — an Eduka task still to do is never on no card because a lesson names it

Repo: the sibling repo (`school-sync`), one branch (`fix-eduka-no-card`),
one PR, from master at fcda06e or later. Follows decision #27 (Eduka tasks
not done are on the children's day plan) and `EDUKA-4-one-a-day`, which left
this case out.

Line numbers below are of `sync/lib/plan-build.mjs` (PB), from a read of the
code at 6ac95b0 on 2026-12-30; `EDUKA-4` has moved them by some lines.

## What is wrong

A lesson post can name an Eduka task by its title. The builder then keeps
the task inside the lesson card and gives it no card of its own:

- `claim()` (about PB:761) runs for every lesson post of the pool, before the
  builder knows whether the lesson is hidden, is a candidate, or is done. It
  looks at no step state and at no day.
- The skip in the Eduka loop (`namedByLesson`, about PB:870) then drops every
  task with a claimed title.

So a task Eduka still lists as not started is shown nowhere, or with nothing
to do, when the lesson that names it:

1. is finished and sits on a past day: a done lesson is sent again only when
   its day is today or later (about PB:773);
2. is hidden (the `hide` list): it is claimed before the hide check;
3. is sent, but its Eduka step is already `approved` or `auto_done` while
   Eduka says the task is not done (`allDone`, about PB:441, accepts a stored
   `approved`): the card shows no open step.

Seen: H, one maths task, not started in Eduka since 2026-12-14, on no card.
Its lesson step was approved by a parent before `EDUKA-1` went live, and the
state survived.

## What to build

**A task that is still to do is held by a lesson card only while that card
gives the child something to do for it.**

1. **Which tasks this is about.** Rows of the newest Eduka read with kind
   not `material` and status `nepradėta` or `pradėta` (`EDUKA_WAITING`). No
   other row changes its treatment: a finished row, a `material` row and a
   row with no status stay exactly as today, so old lesson material does not
   come back as cards.
2. **The claim holds** for such a task only when a lesson card that names it
   is sent in this build (on any written day, in any lane) and that card's
   Eduka step for it is `open` or `ticked`. A ticked step stays with the
   lesson: the child has said it is done and the mail's „Eduka dar nemato“
   line follows it.
   AMENDED 2026-12-30 (advisor, on the builder's stop report): a hidden
   lesson card that the plan keeps because it holds a tick or an approval
   (`plan_put_day` does not delete it; the builder's `hiddenKept`) holds the
   task the same way, while its day is today or later and its stored Eduka
   step is `open` or `ticked`. It is on the page and gives the child
   something to do, so releasing the task would show it twice.
3. **Otherwise the task gets its own card** (`eduka:<external_id>`, the same
   card as any Eduka task no lesson names), placed by the usual rules: by its
   due date when it has one; with none, `later` on today or the day's Eduka
   stop (`EDUKA-4`), by `first_seen` like every other. This covers the three
   cases above: the lesson not sent because it is finished on a past day, the
   lesson hidden and not kept on the page (or kept on a past day, or with
   that step not `open` or `ticked`), and the lesson sent with that step
   `approved` or `auto_done`.
4. A task hidden by its own `eduka:` key stays hidden.
5. The title matching (exact, the prefix of 12 characters or more, the
   21-day window) is not changed.
6. Lesson cards are not changed: no step is reopened, no stored state is
   touched, nothing is written that `plan_put_day` does not already take.

## Stop and report if

- the builder cannot know, where the Eduka loop runs, which lesson cards
  were sent and the stored state of their Eduka steps;
- one lesson step names several tasks and its state cannot be told apart per
  task (then say what the code can tell, and build the rule per step: the
  claim holds for all tasks of a step that is `open` or `ticked`);
- releasing a task would make the same task appear twice with an open step;
- anything else in the repo contradicts the above.

## Known limit, accepted (say it in SPEC.md)

When a lesson's step is `approved`, its task gets its own card; if the step
is later reopened (`plan_reopen`), the lesson holds the task again and the
own card is no longer sent. `plan_put_day` deletes a card only when its
source is in the call, so that card can stay on the day until the day
changes. Rare; master already has the same gap when a lesson posted later
names a child's only Eduka task. Not fixed here.

## Not in this brief

- Reopening or changing a lesson's step that is `approved` or `auto_done`.
- The mail, the Eduka reader, the plan page.
- The title matching itself (a task swallowed only because its title starts
  with a named title).

## Proof for the PR

- `npm test`: all tests pass (449 of 449 on master today, plus the new
  ones); paste the totals, and name every existing test whose expectation
  changed and why.
- New tests by name, at least: a task not started that a lesson finished on a
  past day names gets its own card; the same for a hidden lesson that is not kept on the page; a hidden lesson kept on today with a tick and its Eduka step open holds the task, so there is one card with an open step, not two; the same
  for a lesson that is sent with the step approved; with the step `open` it
  gets no card of its own, as before; with the step ticked it gets none; a
  finished task and a `material` row that such a lesson names get no card; a
  released task with no due date can be the day's Eduka stop, the oldest
  first; a released task with a due date sits by its due date; a task hidden
  by its own key stays hidden; no task has two cards with an open step.
- From a test with made-up rows: the cards of one build for a child with a
  lesson finished on a past day that names a task still not started, before
  and after the change.
- SPEC.md: the lines that say when an Eduka task gets no card of its own say
  what the code does.
