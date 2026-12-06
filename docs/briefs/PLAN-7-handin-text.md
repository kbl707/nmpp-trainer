# PLAN-7-handin-text — a hand-in's own text, attachments and address

Brief date: 2026-12-06 · decision #14 (fourth amendment, 2026-12-06) ·
Repo: **school-sync** (private), branch `plan-7-handin-text` · Executor: Opus ·
Size: L · Stop at PR-open.

Start by reading, in `nmpp-trainer`: `docs/BRIEF.md`, decision #14 with all its
amendments in `docs/decisions.md`, `docs/briefs/PLAN-5-links.md` (this brief
does for assignments what that one did for lesson posts; its "difficulty, and
the way through" holds word for word). In `school-sync`: `classroom/README.md`,
`classroom/reader.js`, `classroom/make-local.mjs`, `classroom/TASK-STEP-2c.md`,
`supabase/classroom.sql`, `test/classroom-reader.test.mjs`,
`test/link-checks.test.mjs`. Then this file. This file is the whole task. If a
repo contradicts it, stop and report.

Work in a git worktree of your own (`git worktree add`), never in the main
checkout: another session builds `PLAN-8-builder` in the same repo.

## Why
A hand-in card on the plan page says only "do it and upload to Classroom": the
evening check reads an assignment's title, subject, date and state and never
opens it. The child has to find the task in Classroom to learn what to do. The
operator: "ideally, I want to stay in kbl page and see the task + all links
materials here", and then: "read each hand-in's task text and attachments".

## Rules that do not bend
- An address leaves the page only through the tool's own page reading
  (`read_page`, `tabs_context_mcp`). Do not encode, split, shorten or disguise
  an address to pass it through a script's output, and do not write addresses
  into the page to read them from there.
- Read only. Nothing in Classroom is submitted, changed, opened as a file or
  downloaded; the reader never presses a hand-in or "mark as done" control. If
  an account is signed out, stop; never sign in.
- Names: the text and the labels go through the reader's `MASK`, like titles.
  No name of a person, a school or a class, and no address or Classroom id, in
  the repo, the tests, the fixtures or the PR text (made-up ones in fixtures).
  Never print or commit the mask words.
- You do **not** apply SQL to the live project and you do **not** record a live
  read: the record functions run only inside rolled-back transactions. You do
  not change the scheduled task or anything under `~/.claude/scheduled-tasks/`,
  and you install nothing.
- Live trials in the operator's Chrome are allowed, read-only, **not between
  17:30 and 19:30 on the Mac's clock** on Monday to Saturday. Build a masked
  trial copy into your scratchpad with the mask words of the installed copy.
- Do not touch `sync/` (PLAN-8 is changing the builder and the mail there).

## What to build
**Database (`supabase/classroom.sql`).** On `school_classroom`:
- `todo text` — what the teacher asks, masked, at most 600 characters;
- `link_keys jsonb not null default '[]'`, `links jsonb not null default '[]'`,
  `link_tries`, `link_tried_on` — exactly as on `school_classroom_posts`: up to
  12 attachments in the assignment's order, then the assignment's own page
  (kind `post`, label „Classroom“), 13 at most.
- `school_classroom_record` stores `todo` and `link_keys` from an item that
  carries `"todo"` / `"links"`, and leaves both alone for an item that does
  not (the reader of today keeps working). Its answer gains what
  `school_classroom_posts_record` gives: which assignments still need their
  page opened.
- `school_classroom_links_record` matches an address against the keys of that
  learner's assignments as well as posts; its counts say which is which.
- Same access rule as now: no anon, service role only for the functions.

**This contract is fixed (PLAN-8 reads it):** `school_classroom.todo` (text or
null) and `school_classroom.links` (`[{"url","label","kind"}]`, the own page
last with kind `post`).

**Reader (`classroom/reader.js`).** For every assignment that is not handed in
and still accepted, it opens the assignment's own page in the same way the
links pass opens a post, reads the instruction text (cut to what the child is
asked to do, as `whatToDo` does for posts; 600 characters) and the attachment
keys, and gives the agent the moment to read the addresses. An assignment is
opened when it is new, when its text or attachments changed, or while a link
is still unmatched; otherwise the evening does not open it. Closed assignments
are not opened. At most 8 assignments an evening per child, the nearest date
first, then the newest.

**The agent's part.** Write the new text of step 2c in
`classroom/TASK-STEP-2c.md` (the advisor installs it), with what changes
against the step in use listed at the top, as the file does now. Budget per
child: an ordinary evening at most 3 more minutes and 6 more tool calls; the
first evening (about 10 open assignments a child) may take two evenings to
catch up. A failed assignment pass is never a failed read.

`classroom/README.md` (what is stored and what is not, the steps, the measured
cost) and `SPEC.md` follow the code.

## Tracer bullet first
One assignment of one learner: its page opened → text and keys from the reader
→ addresses read with the page reading → both record functions inside one
rolled-back transaction → the row holds `todo` and `links`. Then every open
assignment, then the limits.

## Acceptance (paste in the PR)
1. `node --test` output (`TZ=Europe/Vilnius`; the two older red tests may stay
   red). New tests: an assignment item with text and keys; masking in the
   text; the 600 limit; the 12 + 1 limit; an assignment with no attachment; an
   item without the new keys.
2. One rolled-back transaction: the new columns; a record with text and keys;
   a links record with a right address, one with a wrong character and one of
   something else; the same calls again change nothing; a record without the
   new keys leaves the columns alone; an assignment that becomes handed in
   keeps its row; the anon key cannot execute the functions. Made-up values.
3. One live, read-only trial per learner outside the evening window: how many
   assignments were opened, how many texts and keys came back, how many
   addresses matched (through the functions in a rolled-back transaction),
   tool calls and minutes used. Counts only.
4. `classroom/TASK-STEP-2c.md` and the reader's new version string.

## Not in this brief
The builder, the mail, the page, the scheduled task itself, Tamo. Do not start
them.
