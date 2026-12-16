# MAIL-1-from-the-plan — the daily email says what the plan page says

Brief date: 2026-12-15 · decision #13, amendment of 2026-12-15 · Repo:
**school-sync** (private), branch `mail-1-from-the-plan`, cut from master ·
Executor: Opus · Size: M · Stop at PR-open.

This brief lives in the nmpp-trainer repo
(`docs/briefs/MAIL-1-from-the-plan.md` on `origin/master`); the work is in
school-sync. Read first, in school-sync: `SPEC.md` §1b, §3.3 and §4,
`sync/digest.mjs`, `sync/lib/digest-render.mjs`, `sync/lib/classroom.mjs`,
`sync/run.mjs`, `scripts/run-local.sh`, `test/upsert-focus-digest.test.mjs`,
`test/classroom.test.mjs`, `test/pipeline.test.mjs`, `test/fake-sb.mjs`; and in
nmpp-trainer `planas/plan-core.js` (`SUBJECTS`, `lessonHeading`, `taskDone`,
`approvable`, `approvalGroups`). This file is the whole task. If the repo
contradicts it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
The email is built from Classroom, the teachers' posts and Eduka only. It does
not read the plan page (`plan_lessons`, `plan_steps`), apart from returned
hand-ins. So on 2026-12-15 it called work late that a parent had already
confirmed, listed lessons of the week that were ticked or approved, repeated
months-old work every day, and said nothing of what was done that day. The
operator: nobody reads it; show what is done and what is missing, the same as
the system shows, and no old work.

## The email
One email a day, as now: same trigger, recipients, sender and second-mail
rule. Lithuanian, plain HTML with inline styles, readable on a phone, no
explanatory sentences. A block with nothing in it is left out.

**Subject:** `Mokykla · gruodžio 15 d. — H: 4 iš 4 · L: 2 iš 6`: stops done of
the day's stops. A child with no stops that day: `H: —`. When Classroom was
not read since the previous email (any state but `fresh`), add
` · Classroom nepatikrintas`.

**Top line:** `Mokykla · gruodžio 15 d. · būklė 18:33`: the date and the
time the email was built, both on the Mac's own clock.

**Per child, in this order:**

1. **Heading**, the child's display name as today, then `viskas padaryta,
   4 iš 4` (green) or `padaryta 2 iš 6`; no stops: `šiandien pamokų plane nėra`.
   The day's *stops* are the plan's cards with `day` = the mail day and lane
   `today`, in `sort` order, trainer sets included. A stop is *done* when none
   of its steps is `open` (the page's `taskDone`).
2. **Liko šiandien**: each stop not done, one line: short subject, lesson
   number, ` — `, title cut to 60 characters. A trainer set: `Treniruotė —
   {title}`. No step labels.
3. The done stops on **one** line: `✓ Visuomeninis 14 · Matematika 77–78 ·
   Treniruotė`; subject and number only, the title (40 characters) when a card
   has no number; several trainer sets as `Treniruotė (2)`.
4. **Įkelti į Classroom**: open assignments that are not old (below), soonest
   first: `iki gruodžio 18 d. — {title}, {subject}`; one overdue by at most 7
   days: `vėluoja nuo …` in red. Only those due within the next 7 days, plus
   the overdue ones just named.
5. **Laukia jūsų**:
   - `Patvirtinti 3 pamokas`: the number of the mail day's cards, any lane,
     with a `ticked` step whose `confirm` is `child` or `parent`; linked to the
     page's parents' view of that child (`…/planas/?who=h#patvirtinti`).
     Lithuanian number forms right for 1, 2–9, 10–20, 21.
   - `Classroom nemato darbo: „{title}“ (pažymėta kaip įkelta)`: a hand-in step
     returned by the reader (`returned_at` set, `parent_returned_at` not the
     same return) **since the previous email** and still open. Once, not daily.
   - `Eduka dar nemato: „{title}“ (pažymėta kaip padaryta)`: an `eduka` step
     with `confirm` `auto` that is `ticked` (not `auto_done`), ticked since the
     previous email. Once, not daily.
6. **Nauja iš mokyklos**: assignments first seen since the previous email
   that are not already in block 4 (with the due date when there is one), and
   teachers' announcements (kind `skelbimas`) first seen since then, cut to 120
   characters, at most 3. The existing "when everything is new, nothing is"
   rule stays.
7. One small grey line: `Senesni darbai (14) — sistemoje`, linked to the
   child's plan page: the number of the mail day's `later` cards with an
   `open` step that no line above names. Left out when it is 0.

**"The previous email"** is `prev` of `loadLastDigest` (the last one of an
earlier day), as for Classroom's new marks today.

**Old work is never listed.** Old = an assignment overdue by more than 7 days,
one closed for hand-in (`closed`), or one with no due date that is not new. An
assignment whose plan card has no `open` step (ticked, approved or
`auto_done`) is not listed in blocks 4 and 6 either, whatever Classroom says;
nor is one on the builder's hide list (no such card in the plan, in `hide` of
`config/plan.json`). "Today" for due dates stays the school's Vilnius date.

**Gone from the email:** the full list of open assignments, „Šios savaitės
pamokos“, the Eduka block, the self-check line with its titles, the ✅ lines
with the read times. At the very end only what failed, one short line each in
red: `Classroom šiandien nepatikrintas (H)`, `Eduka nuskaityti nepavyko (L)`,
`Plano nuskaityti nepavyko (H)`. A self-check mismatch is written to the log
(`log.warn`, numbers only, no titles), not to the email: the evening check
already records it in the ops log.

## How
- `sync/digest.mjs`: a loader for the plan, read only, per child: the cards
  and steps of the mail day, and the cards of `assign:` keys with their steps
  (for the rule above). It must never stop the email: on an error the section
  carries it, the heading says only the name, blocks 4 and 6 still go out from
  Classroom, and the last line names the failure. Time of ticks, returns and
  first sights is compared with the previous email's `sent_at`.
- `sync/lib/digest-render.mjs` stays pure: data in, `{subject, html,
  shouldSend, keys, failed}` out. Put the new grouping in a pure module of its
  own if that keeps it readable. Delete the code the new email no longer uses
  (the old layouts included) and its tests; keep `assertSafe`, the escaping
  and the display names.
- `keys` / `shouldSend`: what makes a second email go out the same day stays
  as it is (Classroom's state, open and overdue sets, Eduka's overdue set, a
  failed or recovered run). A child's tick or a parent's approval never causes
  a second email.
- `scripts/run-local.sh --dry-run-mail`: new. Like `--dry-run-plan`: only the
  two database Keychain items, no Eduka sync, no plan write, no email, no day
  state, no run lock. It builds the email of now from the database and writes
  it to `$SUPPORT/digest-preview.html`, printing the subject and the path. An
  optional `SCHOOL_SYNC_PREVIEW_PATH` overrides the path. It must treat the
  email as the day's (as `--daily` does) without needing `RESEND_API_KEY` or
  `DIGEST_TO`.
- The plan page's address is a constant in one place.
- `SPEC.md` §1b, §4 and the note in §3.3 that names the returned block:
  rewritten to what is true after this change. `README.md` if it names the old
  parts. The outdated note in `config/plan.json` that still describes one stop
  per subject a day: one corrected line. Do not touch its `hide` lists and do
  not print them.

Not in this change: the plan builder's rules, the Classroom reader, when the
email goes, the weekly focus, anything in nmpp-trainer.

## Rules
- The database is read only for you. Do not run `run-local.sh` without
  `--dry-run-plan` or `--dry-run-mail`: every other form syncs and may send an
  email. Never run `sync/run.mjs` by hand. Do not read, list or print Keychain
  items; the script reads its own.
- Do not install, do not touch launchd, do not merge.
- No child's, teacher's or school's name in the PR text, commit messages or
  new test data. The preview file has real names: it stays on the Mac, never in
  the repo or the PR.
- Commits and PR: plain messages, no attribution trailers.

## Acceptance (put the output in the PR)
1. `node --test`: no new failure against master (six date-dependent tests fail
   there; name them and show the same six).
2. New tests, made-up rows: all done; some left; no stops; no plan (error);
   ticked waiting for approval with 1, 2, 10 and 21 cards; an assignment
   approved in the plan and still missing in Classroom is not in the email; a
   closed one is not; one overdue 7 days is, 8 days is not; no due date and not
   new is not; a hidden one is not; returned and Eduka lines once and not again
   the next day; a parent's own return is not a „Classroom nemato“ line; an
   announcement cut and capped; every failure line; HTML escaping; a tick does
   not change `keys`; the dry run sends nothing and writes nothing to the
   database.
3. `--dry-run-mail` on the real database from your worktree: the counts in the
   subject equal a separate read of `plan_lessons` / `plan_steps` for that day.
   In the PR give only numbers. Leave the preview file and report its path.
4. The length of the email's text before and after, in characters, for the
   same day.
