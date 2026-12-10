# USE-2-give-back-no-code — „Grąžinti“ without the parent code

Brief date: 2026-12-10 · decision #14 (tenth amendment) · Repo:
**nmpp-trainer**, branch `use-2-give-back-no-code` · Executor: Opus ·
Size: S · Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #14 with its ninth and tenth
amendments in `docs/decisions.md`, `docs/briefs/USE-1-give-back-any-order.md`
(part 3, which this task changes), `SPEC.md` §14 (14.2 „Given back by a
parent“, the table of where the codes live, 14.4 the functions' table, 14.5
the parents' panel), `planas/plan.js` (the header comment about the parent
code, `rpc`, the mock answers, `renderParents`, `takeCode`, `codeAnswer`,
`onReopen`, `onGiveBack`), `supabase/migrations/2026-12-09-plan-5-give-back.sql`,
the same section of `supabase/schema.sql`, and `tests/plan.test.js`. Then
this file. This file is the whole task. If the repo contradicts it, stop and
report.

Work in a git worktree of your own, never in the main checkout.

## Why
The parent gives a marked step back with „Grąžinti“. Today that needs the
parent code typed into the field every time. Giving back moves no stars; the
operator asked that it should not need the code. Approving and undoing an
approval keep the code.

## Rules that do not bend
- The site and the repo are public. Children are `h` and `l` only. No names
  of people, schools or places anywhere.
- Do not apply anything to the database and do not publish. The database
  change is a file; the advisor applies it after the operator's yes, before
  the page is merged.
- Nothing changes for `plan_approve`, `plan_reopen`, `plan_tick`,
  `plan_put_day`, `plan_day_sync`, `plan_step_json`, the stars, the sign-in,
  the setup form, the builder or the readers.
- Never commit `.claude/launch.json`. Never commit real task texts.
- Commit messages plain, no attribution trailers; the PR text too.
- Never edit `docs/BRIEF.md` or `docs/decisions.md`.

## Part 1 — the database (thinnest path first)
A new file `supabase/migrations/2026-12-10-plan-6-give-back-no-code.sql`, and
the same text as a new section at the end of `supabase/schema.sql`, the way
the earlier plan changes are kept; safe to run twice.
1. `plan_return(p_token text, p_step uuid) returns jsonb`: the device token
   check, then exactly what `plan_return(text, text, uuid)` does to the step
   today (a `ticked` step whose `confirm` is `child` or `parent` back to
   `open`, `ticked_at` null, `returned_at` and `parent_returned_at` =
   `now()`, `bonus_day` as now, then the day is synced; any other state:
   nothing changes). No parent code, no lock-out. `security definer`, the
   same `search_path`. Returns `{"ok":true,"returned":0|1}` or
   `{"error":"auth"}`.
2. `plan_return(text, text, uuid)` stays and answers as today (device, the
   parent code with its lock-out), so a page loaded before the change keeps
   working. To keep one copy of the step logic it may call the new function
   after its own checks. Its grants do not change.
3. Grants of the new function: revoke from `public`, `anon`,
   `authenticated`, then `grant execute … to anon`, as for the old one.
4. Both functions are called through the REST layer by named arguments
   (`{p_token, p_step}` and `{p_token, p_parent, p_step}`); say in the PR
   why the two do not clash there.

## Part 2 — the page
1. `onGiveBack` sends `plan_return` with `p_token` and `p_step` only. It
   does not read, ask for or empty the parent-code field: what a parent has
   typed there for approving stays.
2. The messages stay: „Grąžinama…“, then „Grąžinta vaikui.“ or „Šis
   žingsnis jau nebuvo pažymėtas.“; a lost sign-in answers the way the page
   already answers `auth` elsewhere; a failed request (also a database that
   does not have the new function yet) gives the calm line „Nepavyko
   grąžinti. Patikrinkite internetą ir pabandykite dar kartą.“ Buttons are
   off while a request runs.
3. The mock answer of `plan_return` follows (no code).
4. The header comment of `plan.js` about where the parent code lives, and
   any hint text that says „Grąžinti“ needs the code, say what is true now.
   The hint for approving stays.

## Also
- `SPEC.md` §14: 14.2 „Given back by a parent“, the table of where the codes
  live (give-back no longer takes the code), the functions' table (both
  signatures, which one the page calls), 14.5 „Grąžinti“ in the parents'
  panel, and the note about a database without the function. Name the tenth
  amendment and this brief.
- Tests in `tests/plan.test.js` for anything that changes in the core; keep
  the existing tests passing.

## Acceptance (put the output in the PR)
- `node --test tests/*.test.js`: all pass; the count before and after.
- `git diff --stat master`: only `planas/`, `supabase/`, `SPEC.md`,
  `tests/plan.test.js`.
- The SQL of the migration file and of the new `schema.sql` section are the
  same text (say how you checked).
- What each of the two `plan_return` functions does to each state and to a
  bad token, as a table (the advisor runs both in a rolled-back transaction
  before the change is applied).
- From a local preview with `?mock=` data, described plainly or as
  screenshots: „Grąžinti“ pressed with an empty code field gives the step
  back; text typed in the code field is still there afterwards; approving
  still asks for the code.

## Out of scope
Approving or undoing without the code; a parent's own device or role;
removing the old function; an undo for „Grąžinti“; anything on the child's
side.
