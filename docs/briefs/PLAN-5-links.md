# PLAN-5-links — the links of a lesson, from Classroom to the plan

Brief date: 2026-12-04 · decision #14 (third amendment of 2026-12-04) ·
Repo: **school-sync** (private), branch `plan-5-links` · Executor: Opus,
effort high · Size: L · Stop at PR-open.

Start by reading, in `nmpp-trainer`: `docs/BRIEF.md`, decision #14 with all its
amendments in `docs/decisions.md`, `docs/briefs/PLAN-4-builder.md` point 6 (the
builder already carries a post's `links` into the plan; that code is another
session's). In `school-sync`: `classroom/README.md`, `classroom/reader.js`,
`classroom/make-local.mjs`, `supabase/classroom.sql`,
`test/classroom-reader.test.mjs`. Then this file. This file is the whole task.
If a repo contradicts it, stop and report.

## Why
The operator's first remark on the plan page: "I do not see any links for
exercises and materials", so that "me or kid wouldn't have to go to classroom
and search for it". A lesson card must open its own material in one tap. The
evening reader sees every post and its attachments but was built to keep no
address at all. This brief makes it keep them, safely.

## The difficulty, and the way through
The browser tool does not let a script hand an address back: that is its
output filter, and the reader must not get around it. What the tool does give
is the page itself: `read_page` and `find` show a link's address, because that
is what reading a page means. So:
- **the reader** (script, in the page) returns for each post a list of
  **keys**: a short hash of each address, with a label and a kind. No address;
- **the agent** reads the addresses from the page Classroom shows, with the
  tool's own page reading, and passes them to a database function as they are;
- **the function** hashes each address the same way and keeps it only if a
  post of that learner expects that key. A mistyped address matches nothing
  and is dropped and counted; an address of something else matches nothing.
The key is what makes copying safe. It is not a way to carry an address.

## Rules that do not bend
- An address leaves the page only through the tool's own page reading. Do not
  encode, split, shorten or disguise an address to pass it through a script's
  output, and do not write collected addresses into the page to read them from
  there. The reader does only what a person could do with clicks: open, expand,
  scroll, go to another page.
- Read only. Nothing in Classroom is submitted, changed, opened as a file or
  downloaded. If an account is signed out, stop; never sign in.
- Names: labels go through the reader's `MASK` like titles do. No name of a
  person, a school or a class, and no address or Classroom id, in the repo, the
  tests, the fixtures or the PR text (made-up ones in fixtures).
- You do **not** apply SQL to the live project and you do **not** record a
  live read: `school_classroom_*_record` and the new function run only inside
  rolled-back transactions. You do not change the scheduled task or anything
  under `~/.claude/scheduled-tasks/`, and you install nothing.
- Live trials in the operator's Chrome are allowed, read-only, **not between
  17:30 and 19:30 on the Mac's clock** (the evening check uses the same
  browser). For a trial build a masked copy into your scratchpad with the mask
  words taken from the installed copy; never print or commit them.
- Do not touch `sync/lib/plan-build.mjs` or `sync/plan.mjs` (PLAN-4 is
  rewriting them in another worktree).

## What to build
**Database (`supabase/classroom.sql`).**
- `school_classroom_posts`: `link_keys jsonb not null default '[]'` (what the
  reader expects: `[{"k", "label", "kind"}]`, at most 13 per post) and
  `links jsonb not null default '[]'` (what was matched:
  `[{"url", "label", "kind"}]`, same order). `kind` is one of `video`, `pdf`,
  `doc`, `post`, `other`; a label is at most 60 characters.
- `school_classroom_posts_record` stores `link_keys` from an item's `"links"`
  and removes from `links` whatever is no longer expected. A reader that sends
  no `"links"` leaves both columns alone.
- `school_classroom_links_record(p_learner, p_urls jsonb)`: an array of
  strings. Each is normalised, hashed, and matched against the `link_keys` of
  that learner's posts; a match is written into `links` at the key's place.
  https only. Returns and records (one `sync_runs` row, source
  `classroom_links`) how many keys are expected, how many are matched now, how
  many addresses matched nothing. Service role only, like its neighbours.
- **One normalisation, written down once and tested on both sides**: lower-case
  scheme and host; the `/u/<number>` path segment removed; the `authuser`
  parameter and the fragment removed; nothing else touched. The key is the
  first 12 hex characters of the sha256 of that text. The reader (JavaScript)
  and the function (SQL) must give the same key for the same address: one
  fixture file of made-up addresses with their keys, checked by the node tests
  and by a query in the acceptance.

**Reader (`classroom/reader.js`).** For each material post it already keeps: the
post's own page (kind `post`, label „Classroom“, last in the list) and up to 12
attachments in the post's order, each with a masked label from the attachment's
title and a kind from where it points. Returned in the post's item as
`"links": [{"k","label","kind"}]`. Keep the parts small enough for one tool
result, as now.

**The agent's part.** Find the cheapest dependable way for the agent to read
the addresses of the posts that still lack links, and write it as the new text
of step 2c of the scheduled task, in `classroom/TASK-STEP-2c.md` (the advisor
installs it). Budget on an ordinary evening, per child: at most 15 more tool
calls and 3 more minutes; a Monday with the week's posts may take twice that.
Only posts with unmatched keys need reading; a function or a query may tell the
agent which.

If attachments cannot be read within the budget, deliver the post's own page
alone (one link per lesson) and say so with the numbers: that already opens the
right lesson in one tap. If even that does not fit, stop and report.

`classroom/README.md` (the table of what is stored and what is not, and the
steps) and `SPEC.md` follow the code.

## Tracer bullet first
One class of one learner, one post of this week: the reader's key for the
post's own page → the address read with `read_page` → the function inside a
rolled-back transaction → the row's `links` holds it. Then attachments, then
every class.

## Acceptance (paste in the PR)
1. `node --test` output (`TZ=Europe/Vilnius`; the two older red tests may stay
   red). New tests: keys from the fixture addresses; link items of a post;
   masking of a label; the 12 + 1 limit; a post with no attachment.
2. One rolled-back transaction: the new columns and functions; a posts record
   with keys; a links record with the right addresses, one with a wrong
   character and one of something else → matched, dropped and counted as
   expected; the same call again changes nothing; a posts record without
   `"links"` leaves both columns alone; a key that disappears takes its link
   with it; the anon key cannot execute the new function. Made-up addresses.
3. One live, read-only trial per learner outside the evening window: posts
   read, keys expected, addresses read, how many matched (through the function
   in a rolled-back transaction), tool calls and minutes used. Counts only.
4. `classroom/TASK-STEP-2c.md` and the reader's new version string.
5. What a plan link can now contain, and why that is acceptable under decision
   #14's third amendment (stored where the anon key cannot read, shown behind
   the family code).

## Not in this brief
The builder, the page, the scheduled task itself, the mail, Tamo. Do not start
them.
