# Decisions register

Numbered, append-only. Amendments are dated `NOTE` lines under the
entry. Never rewrite an entry.

Entry format:

```
## #1 — <title> · <date> · decided by <who>
Decision: <what was decided>
Why: <the reason, in one or two sentences>
Verdict / revisit: <date and the rule that decides pass/fail, or "none">
Status: OPEN | PASS | FAIL | DROPPED | SUPERSEDED by #N
NOTE <date>: <amendment>
```

## #1 — Adopt the ledger process · 2026-10-18 · decided by operator
Decision: git is the one ledger; `docs/BRIEF.md` is the entry point; one
advisor chat owns the brief and this register; executors and side chats
report to it.
Why: separate chats and tools had no shared, trusted state.
Verdict / revisit: none
Status: OPEN

## #2 — Live DB is the source of truth for content · 2026-09-06 · decided by operator
Decision: `task_sets` content lives in the live Supabase DB; `seed/week1.sql`
and `seed/<old L>-day1.sql` are historical bootstrap files and are not kept
in sync.
Why: the weekly feedback loop writes the DB directly from other chats;
mirroring it into the repo would fight live edits.
Verdict / revisit: none
Status: OPEN
NOTE 2026-10-18: recorded at ledger init from project memory and the
2026-09-06 commit "Mark seed/week1.sql as a historical bootstrap".

## #3 — The items JSON contract is the API · 2026-09-05 · decided by operator
Decision: SPEC §5 item JSON is the stable interface between Claude and the
page; unknown `type` values and unknown fields render a safe fallback, so
new item types never break the page.
Why: content is generated without code changes (SPEC §1, §11).
Verdict / revisit: none
Status: OPEN
NOTE 2026-10-18: recorded at ledger init from SPEC §11.

## #4 — Static site, dedicated Supabase project, RLS · 2026-09-05 · decided by operator
Decision: vanilla JS static site on GitHub Pages, no build step; a
dedicated Supabase project `nmpp-trainer` accessed with the anon key under
RLS; `config.js` is gitignored and generated from repo secrets at deploy.
Why: zero-maintenance hosting, no backend; keep unrelated Supabase projects
separate (SPEC §1, §3).
Verdict / revisit: none
Status: OPEN
NOTE 2026-10-18: recorded at ledger init from SPEC §3 and README.

## #5 — Check live DB state before any write · 2026-09-06 · decided by operator
Decision: before inserting, updating or deleting `task_sets` / `results`
rows, query current state; never overwrite rows this session did not
create without asking; test rows are tagged in the title and cleaned up by
title match.
Why: other sessions edit the same DB concurrently (found 2026-09-05).
Verdict / revisit: none
Status: OPEN
NOTE 2026-10-18: recorded at ledger init from project memory.

## #6 — Stars once per set · 2026-10-18 · decided by operator
Decision: a task set credits stars at most once. The first completed
(non-interrupted) result that `record_progress` credits earns the set's
stars; later results of the same set (replays) earn 0 and the end screen
says the stars were already counted. Stars already credited by past
replays are not taken back.
Why: sweep 2026-10-18 #1 found replays re-credit stars, so a finished set
could be farmed; the chest was already once per set.
Verdict / revisit: after `FIX-stars-once-per-set` is live, replaying a
finished set leaves `progress.total_stars` unchanged.
Status: OPEN
NOTE 2026-10-19: live via PR #4 (b168b05) and migration `stars_once_per_set_2026_10_18`; interrupted-only sets also earn 0. Verdict check: replay of an old multi-row set returned 0 with total unchanged (rolled-back test as anon).

## #7 — Weekly aggregates stay readable with the anon key · 2026-10-19 · decided by operator (advisor recommended)
Decision: `weekly_stats(learner)` and `week_status(learner)` stay executable
by `anon`, so anyone holding the public anon key can read per-learner
aggregates (accuracy, seconds per item, WPM, done/missed per day). Raw
answers and `results` rows stay unreadable.
Why: the end screen and the `/h` `/l` timetables need them without a login,
and adding auth would break the zero-maintenance design (#4). The data is
less sensitive than what is already public: the repo is public and SPEC
names the children, ages and grade, and the timetables show the school week.
Verdict / revisit: revisit if surnames, the school's name or health details
get into the DB, or if the repo is made private.
Status: OPEN

## #8 — Anonymise public data: H and L · 2026-10-19 · decided by operator
Decision: nothing public names the children. Repo text, the live site, the
DB learner ids and the git history use H and L only. The children see
`👽 H` and `⭐ L`, the trainer URL `/<old L path>/` moves, the DB ids become `h` /
`l`, and the health detail in SPEC §7 is reworded generically. The repo is
replaced by a fresh-history repo of the same name, so the Pages URL stays.
Why: the repo and site are public. With the parent's GitHub identity and
author email, first names plus grade and a health detail identify the
children.
Verdict / revisit: done when `git grep -i -E "h[e]nris|l[i]lija|a[g]urkas|d[y]sgraph"`
on the new repo returns nothing, the live site shows no names, and
`select distinct learner` on every table returns only `h`, `l`.
Status: PASS
NOTE 2026-10-19: this decision overrides the append-only rule for the
anonymisation edit only. Old entries may have names replaced by H/L; nothing
else in them changes.
NOTE 2026-10-19: ids, site and docs done (PRs #6, #7, school-sync #1,
migration anon_ids_2026_10_20). `select distinct learner` returns only h/l
in all 8 tables. Still open: the docs/ ledger files and the fresh git
history (RUN-fresh-history).
NOTE 2026-10-19: PASS. The new public repo has one commit (noreply author);
the name grep on it and on the live pages returns nothing; `select distinct
learner` returns only h/l in all 8 tables. The old history is in the private
`kbl707/nmpp-trainer-archive`; deleting it is the operator's call.
NOTE 2026-10-23: L's emoji changed from ⭐ to 💍 at her request (PR #1 on the new repo, 2657add). Still emoji + letter, no names.

## #9 — school-sync goes into a private repo · 2026-10-19 · decided by operator
Decision: school-sync (launchd `lt.school-sync`, code in
`~/Library/Application Support/school-sync/app`) is versioned in place in a
private GitHub repo `kbl707/school-sync`, after a secret scan, and gets its
own ledger. nmpp-trainer's BRIEF links to it for the `school_*` tables.
Why: the only copy lived on one Mac with no history or backup.
Verdict / revisit: done when the repo exists, is private, has no secrets in
any commit, and launchd still runs at 07:00.
Status: PASS
NOTE 2026-10-19: it was already done. The source is
`~/Documents/python/school-sync`, a git repo pushed to the PRIVATE
`kbl707/school-sync` and up to date; `install-local.sh` rsyncs it into
Application Support, which is the copy launchd runs. Secrets live in the
macOS Keychain (service `school-sync`), not in files. The advisor's earlier
"not in git" claim came from looking only at the installed copy. Own ledger
for school-sync: optional, not started.

## #10 — Calendar task events track Eduka status daily · 2026-10-25 · decided by operator
Decision: the "<child's first name> · už 2 d." calendar events get a stable link to
the Eduka task, and a daily Claude routine marks the done ones. Convention:
every task event's description carries one line per Eduka task,
`eduka:<external_id>` (the `school_topics.external_id`, e.g.
`eduka:lm:61643044:trial`). Done = `school_topics.status` in
(`atlikta`, `peržiūrėta`). The routine prepends `DONE ✓ ` to the title of a
done event (the convention already used by hand), touches only events whose
description carries an `eduka:` tag, and never creates, moves or deletes
events. school-sync stays Google-free (its SPEC rules out Google access).
Why: the events were created once by the weekly review and never updated, so
finished tasks still showed as due. The daily sync already knows the status.
Verdict / revisit: after one week, every event for a task Eduka marks done
shows `DONE ✓`, and no event was changed wrongly.
Status: OPEN

## #11 — H: no eye-training items · 2026-11-01 · decided by operator
Decision: from 2026-11-02, H's `task_sets` contain no `eye_track`, `trace`,
`letter_hunt`, `letter_flash` or `line_find` as warm-ups, and no `pratimai`
eye/hand sets. The renderers stay (L still uses `letter_hunt` and
`letter_flash` for b/d). Past sets stay as history.
Why: the operator judged these exercises pointless for H; the minutes go back
to NMPP reading and maths.
Verdict / revisit: this returns 0 rows: `select scheduled_date from task_sets,
jsonb_array_elements(items) it where learner='h' and scheduled_date >=
'2026-11-02' and it->>'type' in ('eye_track','trace','letter_hunt',
'letter_flash','line_find');`. Revisit only if the operator asks. Open:
`line_find` as a reading skill ("rask eilutę", max 1 a day), and the "su tėčiu"
writing aids on printables.
Status: OPEN

## #12 — L: reading plan, parent-timed baseline · 2026-11-01 · decided by operator
Decision: adopt the plan in `docs/inbox/2026-11-01-l-reading-research.md`.
- Speed and accuracy come only from a parent-timed read on paper, scored from a
  private phone recording. Tablet taps are never reported as reading speed.
- Baseline in the break: three sittings on Tue 3, Thu 5 and Sat 7 Nov, three new
  100+ word passages each, plus word lists, with the median of each sitting as the
  number. Sheets: `printables/skaitymo-matavimas-tevams.html` and `-vaikui.html`.
- One read in the tablet with a parent present on Fri 6 Nov compares tap and oral
  rates. The parent read on Sat 7 Nov is replaced by the third sitting.
- From Mon 9 Nov: about 7 minutes a day with a parent on a new short text, up to
  three passes. Then passages on 21 Nov, 5 Dec, 19 Dec, 2 Jan, 16 Jan and 30 Jan,
  with list-only Saturdays between. Materials follow at weekly reviews.
- Weekly content: "lengva" is for mood and text choice only, never to advance.
  Syllable chunks come from the coming text. Not to build: speech recognition,
  forced pacing, child audio upload, stricter tap gates, overlays, special fonts,
  vision exercises.
- Tablet changes are briefs `READ-1` to `READ-6`, one PR each, not started until the
  advisor reviews them with the operator.
Why: oral speed is unknown, and taps can't measure it. The plan's minutes, rules and
Lithuanian adaptations are proposals, since no validated Lithuanian measure or
growth data exists. The research ran on Opus 5.5, and many sources were abstracts.
Verdict / revisit: three sittings scored by the 2026-11-08 review. About 2 Jan
(week 8) change one thing only if the signal is obvious. About 30 Jan (week 12): under
+6 correct syllables a minute with practice actually done, check dose, text difficulty,
passage drift and scoring first, then change the plan; +12 or more, continue. Talk to
the teacher or school specialist any time a parent is worried: no threshold is needed.
Status: OPEN

## #13 — School work reaches the operator in one daily email, Classroom in full · 2026-11-25 · designed by advisor at the operator's request
Decision: the operator learns about open school work from one daily email and
nowhere else.
- The email lists every open Classroom assignment for H and L in full, every day,
  not only what is new: overdue, this week, next week, later, no deadline; with the
  class, the due date and a note where late work is no longer accepted. Items first
  seen since the previous email are marked as new. Eduka stays in the same email.
- Zero means zero: the subject line counts Classroom and Eduka. If Classroom was not
  read since the previous email, the subject says so instead of showing a count.
- Every read checks itself: the class-by-class total must equal Classroom's own
  counters on „Reikia atlikti“ plus „Trūksta“; a mismatch is printed in the email.
- Chat reports, BRIEF rows and the ops log are records, not notifications.
- The daily check `kids-school-mail-daily` has no end date (operator, 2026-11-25).
Why: on 2026-11-25 the email, built from Eduka only since Classroom was removed
from school-sync, said „H: 0 neatlikta“ while H had 12 open Classroom assignments
and L had 8. The daily Chrome check had read them, but its report went to a chat
the operator does not open, so a new English test posted on 11-24 never reached him.
Verdict / revisit: the operator compares the new email with Classroom on two days
in its first week. Build: school-sync PR from the `classroom-in-digest` session.
Status: OPEN
Amendment 2026-11-25 (operator's question the same day): the email also carries a
section „this week from the teachers“ per child and subject, with the materials
and announcements of the current week and what they ask the child to do (pages to
read, exercises without a hand-in, crafts). Classroom keeps no done / not done
state for these, so they are listed, not counted.
Amendment 2026-11-26 (operator): the one daily email goes in the evening, right
after the daily Classroom check. There is no morning email. Design that follows
(advisor): if the check did not run, an email still goes that evening and says
Classroom was not checked. Operator, 2026-11-25: the email is a short to-do list
per child (to hand in, this week's lessons, Eduka), not a report.
Amendment 2026-11-26 (operator, second): the date in the email's subject is the
date on the Mac's own clock; deadlines (overdue, this week, next week) are judged
on the school's Vilnius date.
Amendment 2026-11-28 (operator): the lesson block keeps every subject. The
advisor asked whether to cut it to Lithuanian, maths and English after the first
live email (10 lines for H, 8 for L); the answer was "Keep all subjects".
Amendment 2026-12-15 (operator): the email follows the plan page. It called
confirmed work late, listed lessons already done and repeated old work every day,
so nobody read it. It now says, per child, what of the day's plan is done and what
is left, what waits for a parent, what is due in Classroom within a week, and what
is new. Old work (overdue by more than a week, closed for hand-in, or with no
deadline and not new) is not listed, only counted in one line with a link. This
replaces "every open Classroom assignment in full" and the lesson block for every
subject (2026-11-28). What stays: one email in the evening; when Classroom was not
read, the email says so. A self-check mismatch goes to the logs, not the email.
Brief `MAIL-1-from-the-plan`.

## #14 — Home-study plan page · 2026-12-03 · decided by operator (design by advisor)

Until mid-January 2027 the children attend only the live Lithuanian lessons of
the school's afternoon groups; every other subject is studied at home. The school
allows this as long as all tests and tasks are uploaded to Classroom.

- A daily plan page per child covers every subject: the teachers' lessons with
  their material links, Eduka tasks, the trainer's sets, homework and tests, with
  a progress bar and, for each hand-in, where and by when to upload it.
- Sources: Classroom (materials, hand-ins), Tamo (the day of each lesson,
  homework, test calendar, live timetable), Eduka (task status), the trainer.
  The class notice board is checked for extra tasks.
- Who confirms a step: Classroom hand-ins, trainer sets and listed Eduka tasks
  are automatic; the child may tick textbook reading and videos; workbook and
  notebook work needs a parent's approval.
- Access: a family code to see the plan, a parent code to approve and to record
  payouts, both checked on the server. Another sign-in method only if needed.
- Study hours: the first part of the day, about 09:00 to 14:00. Each school
  day's lessons are done the same day; steps left undone roll to the next day.
- The plan is prepared the evening before from Classroom and refreshed once in
  the morning from Tamo.
- Version one: both children, all subjects, tomorrow and the rest of the week,
  links, ticks, parent approval, progress bar. Points come in version two; the
  database is prepared for them from the start.
- Points: only confirmed steps pay; the advisor sets the first values and the
  operator calibrates them later; a parent converts points into rewards and
  records each payout.
- Hand-ins are uploaded by the operator from his own computer. H works on a
  laptop, L on a tablet; both are signed in to their Classroom and Eduka.
- The evening email shrinks to what needs a parent. The two timetable pages
  are kept as they are, archived, because live lessons resume in the second half
  of January 2027.
- The evening run stays on the operator's Mac (Eduka refuses cloud servers).
- Models: after this version is built, routine technical work (the evening run,
  building from briefs) moves to Opus; design, briefs, review before merge,
  security choices and the children's content stay with the advisor.
Amendment 2026-12-03 (operator, same day):
- Evaluation is part of the plan: the operator wants to see how the children
  were assessed and whether they are getting better. Sources found that day:
  Tamo's term page (per subject, the teachers' written comments with test
  results inside them; the grade diary itself is empty), marks on work returned
  in Classroom, Eduka task scores, the trainer's weekly numbers. The page gets a
  results block per subject; a trend is shown only where at least three
  comparable numbers exist.
- No separate parent's view: approvals and uploads happen in the child's own
  environment after the parent code is entered there; the hand-in list sits on
  the child's page.
- Tamo holds one signed-in account per browser. The advisor and the scheduled
  run never type a password: either each child's Tamo stays signed in in its own
  browser on the Mac, or both children are joined under one parent account.
Amendment 2026-12-04 (operator): builder sessions run on Opus from now ("Yes,
Opus from now"), before the rest of the model split. The evening run changes
model only after one compared evening.
Amendment 2026-12-04 (operator, second): the rule for models, in his words: "do
all analytics, insights jobs with fable. Opus for technical tasks". Technical:
builder sessions, the evening check, the calendar routine, fixes and tests.
Analytics and insights: the weekly review, the children's content, reviews of
pull requests, design and decisions. It takes effect at once, not after the
next version.
Amendment 2026-12-04 (operator, third) — the page is redesigned for the
children ("Nice ux … let's proceed", after a mockup and three articles on
design for children he asked the advisor to read):
- A day shows only that day's work, as a short path of stops in the order of
  the day's timetable, one stop open at a time. A stop is one subject.
- When the day's stops are passed the child sees the reward first; after it the
  postponed work is offered, the oldest first (operator: "I would show
  postponed tasks first in second step"), one at a time, and the child may
  stop for the day.
- Hand-ins leave the child's long list. The full upload list and the approvals
  sit behind a lock at the top of the page; approving still needs the parent
  code.
- Every lesson shows the links to its materials. The evening reader therefore
  keeps the addresses of a post and its attachments, which it used to drop; they
  are stored only in tables the anon key cannot read and shown only behind the
  family code.
- Points are shown now (per step, per day, per week); payouts and the ledger
  for automatic steps stay in version two. Points are given for doing the work
  and for finishing the day, never for marks; no minus points.
- A child may mark any step "done"; who confirms it does not change: a workbook
  step shows "waiting for a parent" until a parent approves it with the code.
- The builder gets a hide list and a rule for old work: an assignment more than
  30 days past its date that was never handed in goes to the parents' list.
- Sizes follow the articles: tap targets of about 2 cm, body text 18–19 px, no
  controls at the bottom edge, one screen without scrolling on the tablet.
Amendment 2026-12-06 (operator, fourth) — the children's page is rebuilt once
more, from a mockup made with real days ("Looks good as version #1 … go live").
The way to it was his: research first, three mockups with real data, a look by
the other parent, who is outside the project, then his choice.
- One task on the screen, one main button, in the manner of a language-learning
  app. One lesson is one screen and one button; its steps are a numbered list
  on that screen, never screens of their own ("steps inside steps" was refused).
- The day opens on the day's plan drawn as a path of stops that ends in the
  day's star; the child comes back to it after every task (the other parent:
  the child must understand the day's plan).
- More pictures, without crowding: one sticker a screen. A subject has its own
  sticker, each child has a character of their own for the day's plan, the end
  of the day, the stars screen and a returned task, and a different sticker
  comes with „Puiku!“. The stickers are from Flaticon packs the operator
  picked; the free licence needs a visible credit on the site.
- Nothing in the header but the day's dots and the star counter. The other
  child, another date and the parents' panel are reached by the address.
- Old work: one old task a day, inside the day and before the day's star, then
  as many more as the child asks for at the end of the day. The system picks
  it, the child does not choose. The order ("Order is right"): hand-ins a
  teacher waits for that Classroom still accepts, the most recent date first;
  then hand-ins and tests with no date, and Eduka tasks; then old lessons in
  Lithuanian, maths and English, the oldest first; then old lessons in the
  other subjects, the oldest first. The pile is never shown: the child sees a
  goal of five old tasks a week. Late work never earns more points.
- Every open Eduka task and every Classroom hand-in, tests too, is in that
  pool. Work Classroom no longer accepts goes to the parents, never to the
  child: the operator writes to the teacher.
- Stars ("ok, agreed"): given at once on the child's word. If the evening
  check does not find the upload, exactly the same stars go back to waiting,
  and the day's ten with them if the day depended on that task: never more, no
  red, no penalty. The task comes first the next day with one neutral line,
  „Classroom dar nemato tavo darbo. Įkelk dar kartą.“, the stars return when it
  is uploaded, and the parents see each case in the evening email.
- A stars screen behind the counter: the week's stars, six day-stars Monday to
  Saturday, the five old tasks.
- Words: the end of the day says „Šiandienos užduotys padarytos!“ and „Gavai
  +10 ⭐ už dieną.“, and its one main button offers another old task. The page
  never tells a child that it will be checked. The date a task is due stands
  in its top line. A trainer task is marked „KBL treniruotė“.
- A hand-in's main button opens Classroom, then „Įkėliau“. The evening check
  also reads each open hand-in's own text, attachments and address, so the
  child reads the task on the plan page and the button opens that very task.
  They are stored and shown under the same rule as the lesson links.
- No daily cap in minutes. Version two, as before: payouts, a control for the
  parents to hide a card.

**Amendment 2026-12-06 (operator, fifth) — the parents' view.** After the
first look at the new page the operator asked for three things in the parents'
panel (`#patvirtinti`): "a filter button between L and H", a "color label for
missed tasks with deadline", and "I do not need to see the part 'Šiandienos
planas'" there.
- The parents' view is a view of its own: while it is open the child's
  screens are not shown.
- It has a switch between the two children. The child's own screens still
  have none (fourth amendment).
- Work whose date has passed carries a coloured label in the parents' view.
  The rule "no red" stays for the child's screens only.
- A hand-in whose steps are all confirmed (a parent approved it, or a reader
  found it) is no longer listed as work to upload. Found the same day: two
  closed hand-ins the parents had sent to the teachers by email were marked
  done by the advisor on the operator's word, and still stood in that list.

**Amendment 2026-12-06 (operator, sixth) — old work put off.** The operator
saw it while the children used the page: H got an old task, pressed „Ne
šiandien“, pressed „Dar vienas senas darbas“, and the same task came back;
"the other old tasks should be proposed".
- „Dar vienas senas darbas“ always opens the next old task in the fixed
  order, never one already put off or done that day.
- An old task put off with „Ne šiandien“ stays put off for that day on that
  device, also after the page is opened again. It stays on the end screen
  with „Daryti dabar“. The next day it is offered again in its place in the
  order.
- For the day's own tasks „Ne šiandien“ stays as it was: for the visit only
  (fourth amendment).

**Amendment 2026-12-07 (operator, seventh) — maths in lesson order.** On the
first school day with the page the operator saw that H's plan gave him maths
lesson 72 while lessons 61 and 62 were still not done: "he does not know how
to do exercises in 72 because he lack some theoretical knowledge". The plan
put every day's newest lesson first and kept the missed ones in the old work,
one a day behind every hand-in. Proposed by the advisor, accepted ("Yes, build
it"), for maths only:
- A day's maths stop is the oldest maths lesson not finished, never a newer
  one while an older one is open. The day's own lesson waits in the old work.
- Once a maths lesson is begun on a day, it stays that day's stop; later runs
  of the builder the same day do not put another one in its place.
- In the old work, missed maths lessons come first, in lesson order, before
  the hand-ins; so the day's one old task and „Dar vienas senas darbas“ give
  the next maths lesson while a child is behind.
- Lithuanian stays as it is: it is attended live, the day's lesson is the
  live one. Other subjects stay as they are.
- H's revision lesson 58–59 for a test already handed in is taken out of the
  queue (hide list), so he starts at 61.
Known limit: the builder reads lesson posts of last week, this week and next
week only; a maths lesson left unfinished for longer drops out of the queue.


**Amendment 2026-12-07 (operator, eighth) — the lesson number in the day's
path.** After the seventh amendment went live the operator could not see the
change: the day's path names a stop by subject and lesson title only, so
lesson 61 in place of lesson 72 looked the same. Proposed by the advisor,
accepted ("add the lesson number to the path"):
- A stop of the day's path that has a lesson number shows it next to the
  subject, the way the task screen does: „Matematika · 61 pamoka“. All
  subjects, the day's own work and the old work alike.
- A stop without a number stays as it is. Nothing else on the path changes.


**Amendment 2026-12-09 (operator, ninth) — after two days of use: work can be
given back, the parents see which lesson a step belongs to, the child picks
the order.** Four things the operator saw in two days of real use, each asked
for directly:
- A parent who does not accept a step the child marked as done had no way to
  give it back. Now each such step in „Laukia patvirtinimo“ has „Grąžinti“
  (parent code): the step is open again, the child sees the task first, with a
  neutral line that the parents gave it back, and marks it again when it is
  done. The stars follow the rule of returned work already in force (the same
  stars go back to waiting, never more; a passed day's ten are held until the
  step is done).
- The parents' rows did not say which lesson a step belongs to („Vadovėlis,
  20–21 psl.“ could be any lesson). Now a row shows the lesson number next to
  the subject and a link that opens the lesson's own Classroom post.
- The children tap the names on the page and miss the one button. Now a stop
  of the day's path opens its task, and a task's title opens its lesson, the
  same as the main button.
- A child who does not want the first task now could not do another one
  first. Now every stop of the day that is not done can be opened in any
  order; the path's order and „Toliau“ stay as the suggestion. The day's ten
  and the stars do not depend on the order.


**Amendment 2026-12-10 (operator, tenth) — „Grąžinti“ needs no parent code.**
A day after the ninth amendment went live the operator asked that giving a
task back should not need the parent code. Accepted as asked:
- „Grąžinti“ works from any signed-in device without the parent code.
- „Patvirtinti pažymėtus“ and „Atšaukti“ keep the parent code: they give or
  take stars, giving back does neither.
- What this opens, named by the advisor: anyone on a signed-in device, a
  child included, can give a marked step back, their own or the other
  child's. It only takes a mark away; the step is marked again with one tap
  and no stars move. The operator sees this with the PR; his yes to the merge
  accepts it.
- The call with the code stays in the database, so a page loaded before the
  change keeps working.


**Amendment 2026-12-10 (operator, eleventh) — an Eduka step is confirmed by
Eduka only.** The operator found a lesson's Eduka step marked done by the
child for a task Eduka does not list. The step was copied from the teacher's
Classroom text; with no such task in Eduka's own list it had quietly become a
step the child marks and a parent approves, and it looked like any other.
Asked whether to show Eduka's real state in the parents' rows, he went
further: an Eduka step should not be marked by the child and approved by him;
the system should check Eduka itself, not Classroom. So:
- A lesson gets an Eduka step only when Eduka's own list has the task the
  teacher names (the exact name, as before). Eduka's state alone confirms it.
- When Eduka does not list the named task, or the teacher names none, the
  lesson gets no Eduka step. Its screen says in one line that Eduka does not
  show that task yet. Whatever Eduka assigns appears as its own card, as it
  already does, also when its name differs from the teacher's wording.
- No Eduka step is marked by a child and approved by a parent any more.
- Steps of the old kind already in the plan: open ones go at the next
  rebuild; approved ones stay approved with their stars; one marked and
  waiting stays until a parent gives it back or approves it.
Known limit: a name that differs by a word is not matched to the lesson; the
task then shows as Eduka's own card, not inside the lesson.

## #15 — Lessons with voice: made only where a gap exists · 2026-12-10 · decided by operator (design by advisor)
Decision: a lesson gets a spoken version only where the teacher's material and
what the child can do alone do not meet; everywhere else the lesson stays as
the teacher gave it.
- Form: the teacher's slides shown one at a time with a spoken retelling in
  plain words for the child's age, with pauses where the child answers aloud;
  no test inside such a lesson. Tried by hand on one lesson on 2026-12-10 and
  accepted.
- Voice: Google's `gemini-3.8-flash-tts`, voice Sola, told to speak as a warm
  primary-school teacher at a calm pace. The Mac's own Lithuanian voice was
  rejected (unnatural, accented, monotonous).
- Fully automatic. A route with manual steps for a parent is not accepted.
- Made in two cases:
  1. The lesson has the teacher's slides with theory (in practice religion):
     a narration from the slides, nothing added to them. For L and for H.
  2. A new topic with no explanation from the teacher but with textbook pages
     attached (in practice H's maths): a short introduction from those pages
     and 3–4 check questions.
- Not made: a new topic with no material at all (nothing to build from, at
  least in the first stage); a lesson where the teacher attached an explaining
  video or her own explanation; practice, problem solving, Eduka, homework,
  tests; PE, art, music, technology, English; L's Lithuanian reading texts,
  which she reads herself.
- When: at the evening check after the lesson appears, once per lesson, again
  only if the teacher's file changed. If making fails, the lesson shows as it
  does today.
- Parents see the text the child hears and the reason the lesson was made, and
  can switch one off or ask for one by hand.
- The teacher's files and the made lessons are kept in private storage only,
  never in a public repo. Decision #8 is unchanged.
Why: L reads slowly and a parent had to read the slides to her; H looked new
topics up on his own. In the plan since 2026-11-23 (L 36 lessons, H 28) slides
with theory are in 5 lessons, the teacher's own video in 17 of 28 (H) and 16
of 36 (L), and the PDFs are almost all textbook or workbook pages, so about
3–4 lessons a week are made for both children and the rest stays as it is.
Known limit: whether a video explains the topic and whether a topic is new is
judged by a model from the teacher's text and can be wrong; that is why the
reason is shown to the parents.
Status: nothing built. The operator's "do not program yet" of 2026-12-10 holds
until he says to build. Open: the Google key (the operator puts it into
Keychain himself), a slide converter on the Mac (the install needs his yes),
where the private storage lives.

**Amendment 2026-12-10 (operator, first) — build started.** The operator said
to build („Taip, statyk“). Order: (1) a file already made plays on the plan
page from private storage — briefs `VOICE-1-listen-button` (page and database)
and `VOICE-2-media-put` (the command that puts a file there); (2) the maker on
the Mac; (3) the evening check takes the files and makes lessons by the rules;
(4) introductions with questions for H. The private storage is a private
bucket in the project's own Supabase, reached through signed addresses kept in
a table the anon key cannot read. Each merge, database change and install
still waits for his yes.

**Amendment 2026-12-10 (operator, second) — the maker's shape (design by advisor).**
The operator approved installing a slide converter on the Mac (LibreOffice,
installed the same day). The maker is two commands in school-sync, brief
`VOICE-3-lesson-maker`: prepare (slide file → pictures and each slide's text)
and build (a written narration → voice, one call per part → one video). The
narration between them is written by a Claude session under the model rule
for children's content, not by an outside text model, so only narration text
leaves the Mac, to the voice service. The voice key is put into the Keychain
by the operator himself; until then the maker is built and tested with a
stand-in voice. Known limit: a slide whose items are animated onto the same
place is drawn with them on top of each other; the narration uses another
slide.

**Amendment 2026-12-10 (operator, third) — step 3's shape (design by advisor).**
The operator agreed to a separate nightly task that makes the lessons, after
the evening check and without changing it: it asks which lessons with a
teacher's slide file have no recording, takes each file from the child's
school account in the family's browser, writes the narration, has the video
made and put. Consequences he was told and accepted: files are taken from the
children's school accounts every night without a separate question, and a
recording reaches the child without a parent's prior look; the parents see
the text and the reason and can switch a recording off. The switch needs no
parent code (advisor's choice, as with giving a step back: it moves no
stars). What was made, skipped or failed is remembered in a state file on the
Mac. Briefs `VOICE-4-switch-off` (plan page) and `VOICE-5-lesson-queue` (the
commands the task calls); the task's own instructions are written by the
advisor afterwards, and creating the task, each merge, database change and
install still waits for his yes. Only decision #15's first case (teacher's
slides) is in this step.

**Amendment 2026-12-11 (operator, fourth) — the teacher's content whole; one unheard recording at a time.**
After the first run of the chain by hand the operator set two rules, the
first with emphasis. (1) A narration keeps the teacher's content: it adds
nothing and takes nothing away. In that run the advisor had used 23 slides of
a 48-slide lesson and had left out slides it judged too heavy for the child;
that was the advisor's mistake and is not done again. The advisor's reading,
which the operator may correct: every slide with content is narrated, in the
teacher's order; wording may be made simpler for the child's age, content may
not be chosen, shortened by judgment or softened; questions and pauses are
only those the slides themselves ask; the only words that are not the
teacher's are a one-line greeting and a closing line that points at the task.
Slides that only set or show an exercise (answers included), lists of sources,
blank slides and word-for-word repeats are not read out, and the parents'
view says which slides were left out and why. A long lesson therefore makes a
long recording. (2) No new recording is made for a child who still has one
they have not heard; a recording the parents switched off does not count.
This replaces the advisor's earlier "at most three a night". Both rules go
into the nightly task's instructions and into code: brief
`VOICE-6-whole-content` (school-sync). The three recordings of the first run
stay as they are until the operator says otherwise.

## #16 — The trainer becomes part of the plan page: the link and the four plan page fixes · 2026-12-15 · decided by operator (design by advisor)

The operator asked for one system and named four faults of the plan page
(plan `UNIFY-0-trainer-into-plan`). On 2026-12-15 he gave the merge word for
every part built so far, and with it accepted the advisor's two proposals:

- A finished trainer set marks its plan stop done at once (a trigger on
  `results`); a trainer stop has no „Padariau“.
- Every task screen has a way back to the day; „Padariau“ / „Įkėliau“ is
  always there, quiet until a link was opened; „Ne šiandien“ is a small link.
- Today's work earns the day. No old task is put on the day's path; after
  today's work the end screen offers old work, and each old lesson finished
  earns 5 stars more (`plan_day`'s `c_old`, the only place it is set).
  Catching up on old lessons is therefore the child's choice; the parents'
  view shows what waits. To be watched for a week.
- A recording is played in its own lesson; the child's list „Pamokos su
  balsu“ is gone. An old lesson with a recording not heard stands on the path
  before the day's star until it is done; the nightly queue takes today's
  lessons first.

Not decided: one look and one door for the trainer (steps 2–3 of the plan),
the rewards, the old pages, a parent's override for a trainer stop.

**Amendment 2026-12-15 (operator, first) — the day follows the school timetable.**
On the first day without old work on the path, L's day showed two stops while
her school day had five lessons: her teacher had not posted the new week, and
last week's unfinished lessons waited as bonus work. The operator's word: for
each subject on that weekday the child sees the next open lesson of that
subject, oldest first, one lesson per timetable slot, as maths already works
(brief `ORDER-3-day-by-timetable`, school-sync; `in_order` in
`config/plan.json` now lists every timetabled subject). Catching up therefore
happens on the path again, at the school's pace; what still waits beyond the
day's slots stays bonus work with its 5 stars.

**Amendment 2026-12-21 (operator, second) — „Ne šiandien“ on the other subjects, never on the main three.**
The operator asked for „Ne šiandien“ back so that a child can put a lesson
off, with one limit in his words: it holds only for the lessons that are not
the most important; Lithuanian, maths and English cannot be put off.
- A task of any other subject (a lesson, an Eduka task, a hand-in) has the
  small link „Ne šiandien“. A task of the day in Lithuanian, maths or English
  has none, a hand-in included; a trainer task never has one.
- An old hand-in keeps the link in every subject, so that the queue of old
  work still moves on (#14, sixth amendment); the advisor's reading, old work
  being the child's choice.
- What the link does is unchanged (#14, fourth and sixth amendments). Open,
  for the operator: whether a day with a lesson put off still earns its ten.
Brief `SKIP-1-not-today`.

**Amendment 2026-12-21 (operator, third) — a day with a lesson put off still earns its ten.**
SKIP-1 went live the same day; a day with a task put off earned no ten, as
before. Asked whether it should, the operator said: "Stars anyway, change it".
- The server knows that a lesson of the day was put off (it is no longer only
  on the page, for the visit), and the day's ten count without that lesson.
  Only what SKIP-1 allows can be put off, and the server keeps that rule too.
- Taken back („Daryti dabar“), the lesson counts again until it is done. Left
  open, it comes back on a later day as the plan builder places it.
- No limit on how many lessons of the other subjects are put off; the parents'
  view shows a put-off lesson as such (the advisor's addition).
- Old work stays put off on the device only, as before.
Brief `SKIP-2-stars-anyway`.


## #17 — A fixed amount of study every day, whatever the school posts · 2026-12-16 · decided by operator (design by advisor)

The operator could not see how much his children study, and a week with little
posted by the school left a day almost empty. His word: H 90 minutes, L 60
minutes a day, also when the school posts nothing new. Lithuanian, maths and
English lead; social studies must be there; music, physical activity and arts
are there too, as a really small part. New topics get an explanation with
voice, and the change after a mistake that came out of the research goes into
the same update.

Design (briefs `DAY-1-fixed-day`, `DAY-2-page`, `VOICE-8-new-topic`,
`TRAIN-1-learn-from-mistake`; merged together, on his yes):
- A day, Monday to Friday, is filled in this order: work with a deadline; one
  maths lesson; one Lithuanian lesson; the trainer; the day's third subject
  (English on Monday, Wednesday and Friday, social studies on Tuesday, nature
  science on Thursday); one small subject when there is room (music, physical
  education, art, technology, religion). Below the amount it is topped up with
  a second lesson of the leading subjects. This replaces "one stop per
  timetable slot" (#16, first amendment).
- A lesson every step of which the child has ticked no longer takes a place
  while it waits for a parent.
- A lesson not done stays in the pool until it is done; it no longer vanishes
  after a week. The pool starts with the week of 2026-11-30.
- Where the school's lessons do not reach the amount, our own sets do; the
  plan run says how many minutes are missing, so the weekly content round can
  write them.
- The day after today is stored too, so a failed morning update leaves a whole
  day, and a failed update is tried again every hour.
- Minutes are the plan's estimates; live lessons are not counted.
- Lessons with voice, decision #15 case 2, is built: a short explanation of a
  new maths or Lithuanian language topic that has no explanation from the
  teacher. It is our own content for the topic, not a retelling, and says so to
  the parents. Proposed with it, waiting for the operator's yes: an unheard
  recording holds back only recordings of its own kind (until now an unheard
  religion recording stopped everything else for that child).
- The trainer after a mistake: first wrong try, try again, and only then a hint
  can be opened; second wrong try, the solution step by step; then one similar
  task. Changes SPEC §7.3.

Next, as an update of its own: what the parents see (done, left, coming days,
progress) and H's path to the March tests with its measuring.

**Amendment 2026-12-16 (operator, first) — live, with corrections; models of
three makers.** The update went live without the explanations with voice.
- There are no live lessons now: the plan is all the children's study. The
  amounts stay H 90 and L 60 for the start.
- Corrections made while building: a dated maths or Lithuanian test takes that
  subject's place in the day; the third subject comes in only when the day has
  room; weeks posted long after their time stay out, except H's English; 24, 25
  and 26 December and 1 January are free days.
- Our own content, the explanations with voice and the trainer tasks, is
  checked by models of three makers: Claude writes, OpenAI's and Google's
  models check, each alone; the child sees nothing they disagree about until
  the operator decides (brief `CHECK-1-three-makers`). Explanations with voice
  start only when this check works; the nightly task keeps its old
  instructions until then. Trainer tasks are checked by a second Claude until
  then.

**Amendment 2026-12-17 (operator, second) — half the study in the Christmas
holidays.** From 2026-12-21 to 2027-01-03, the school's holidays, H has 45 and L
30 minutes a study day; maths and Lithuanian take turns when both do not fit; 24,
25 and 26 December and 1 January stay free. Briefs `DAY-3-light-days` (the
builder) and `DAY-4-light-weeks-page` (the week goals on the parents' page).

**Amendment 2026-12-21 (operator, third) — DeepSeek's model takes OpenAI's
place in the check.** The operator's word: drop GPT from the check. The check
keeps two readers who each read alone: Google's model and, in OpenAI's place,
DeepSeek's (the advisor's reading, so that a disagreement still means
something). Until the change is installed the check runs as before. Only task
text goes to the makers, as now. Brief `CHECK-3-deepseek-for-openai`.


NOTE 2026-12-27 (operator: „write a fix to include sundays“): besides today and the next study day, a day between them that holds a trainer set (a Saturday, a Sunday, a free day) is written too, with its trainer cards only, so the card is on the plan the evening before. Brief `docs/briefs/FIX-rest-day-sets.md`. Until it is installed, the advisor adds the card by hand when a set is loaded for such a day.

NOTE 2026-12-27 (operator: „carry unsolved sets forward too“): a trainer set of the last 14 days that was not solved comes back onto today, one a day (the oldest, after the day's own sets, inside the day's amount); any others wait in the later list. Same brief, Amendment 1.

NOTE 2026-12-27: both built and installed the same day (sibling repo PR 30, 50a6310). As built: the carried set counts in the day's amount just before the top-up, so a day that is already full goes over by it; a carried set solved on the day keeps that day's one place.

NOTE 2026-12-28 (operator: the next day's plan should be ready the evening before): the plan is written again every evening at 21:20 on the Mac's own clock, Sundays included, by a run that only writes the plan (no sync, no mail, no day state). Reason: the plan was last written at about 18:20 and never on a Sunday, so a set that reached the database later was on the page only after the next morning's first run. Brief `docs/briefs/FIX-evening-plan.md`; not built yet.

NOTE 2026-12-28: built and installed the same day (sibling repo pull request 31, 8cb0384). As built: a third launchd job starts every hour at :20 and the run itself leaves unless the hour on the Mac's own clock is 21; it starts from the old pull request 11 (`--plan`), now closed.

## #18 — The parents' overview: one row per subject · 2026-12-17 · decided by operator (design by advisor)

From three drawings with real data (kept out of this repo) the family chose the
table of subjects, with a much simpler and calmer line to the tests at its end.

- Per child: minutes of the week against a goal, a row per subject (Lithuanian,
  maths, English, the rest) with time, school work left and topics; the next
  five days; for H a quiet line to the tests of March.
- A topic is "can" at 85 % right at the first try over 30 days, with at least
  10 tasks on at least two days; "learning" from 60 %; below that "cannot
  yet"; under 10 tasks it says so. Tasks carry a `topic` from now on.
- Minutes stay the plan's estimates. Week goals per subject (H 150, 150, 60,
  90; L 90, 120, 45, 45) and the dates of the practice tests are the advisor's
  proposals and may change.
- It lives in the parents' view; nothing on the children's screens leads to it.
- Briefs `PROGRESS-1-overview` (page and database), `PROGRESS-2-outlook` (the
  builder stores the coming days). Later, each on its own: points of the
  practice tests, real time by „Pradėti / Baigti“.


NOTE 2026-12-28 (operator: wants to see, for a given day, which practice tasks a child got wrong): the parents' overview gets a card „Treniruotės“ above the tests: a row per finished practice set of the last 7 days (right of how many tasks, minutes), and opened, first the tasks whose first answer was wrong, with the child's answer, the second try, the right answer and the solution; a task right at the second try is listed too; all tasks behind one row; older days behind a small link. A drawing with real data (kept out of this repo) was approved by the operator the same day. Brief `docs/briefs/PROGRESS-4-practice-days.md`; not built yet.

NOTE 2026-12-28: built and live the same day (pull request 43, 889ad2d; migration `2026-12-28-plan-15-practice.sql`). As built: the mark says which try a later right answer was; the summary line says „teisingai ne iš pirmo karto“; where no count of tries was kept, the stars tell a later try.

## #19 — Full practice tests inside the trainer, written by us · 2026-12-17 · decided by operator

The operator wants H to take the practice tests without leaving the system and
the parents to see every answer. The official tests are not copied: they are
other people's work, and this repo, the site and `task_sets` are public.

- Our own test per subject in the shape of the official description of
  2026-11-05: maths 20 tasks, 30 points (ten of 1, ten of 2); Lithuanian 25
  points (reading two texts 15, composing 5, language 5); 60 minutes each. New
  tasks and texts on the same topics.
- A test mode in the trainer: one task a screen, free movement between tasks,
  no hint, no second try and no right or wrong until the end; then the points
  and the solutions.
- The parents see the points, the topics and every answer on their page; nobody
  types marks in.
- First tests on 2026-12-22 (maths) and 12-23 (Lithuanian), in place of the
  official 2025 ones, which are kept for February as the real measure; their
  result comes from a photo.
- Every test passes the three-maker check and the operator sees it before it
  goes live. Briefs `TEST-1-test-mode`, `TEST-2-parents-result`.

## #20 — The trainer takes the plan page's look; the Scoop button goes · 2026-12-21 · decided by operator (design by advisor)

The operator, with a photo of H's end screen: the trainer's look is outdated
(the background, the stickers, the icons), and the „Švęsk su Scoop“ button is
to be removed.

- The trainer takes the plan page's look: plain white paper without the squared
  grid, the same colours and main button, the plan page's stickers in place of
  the emoji characters and icons. Only the skin changes: tasks, words, sizes,
  counting and test mode stay (the advisor's reading of "outdated").
- The „Švęsk su Scoop“ link is removed from the end screens; nothing takes its
  place.
- Not part of it: the timetables `/h` and `/l` and the printables, which keep
  the squared paper.
- The operator sees the new screens before they go live. Brief
  `LOOK-1-trainer-look`.

## #21 — New sets are written through a chain of three models, on trial · 2026-12-21 · decided by operator

The operator saw a short video on working with several AI models at once and
wanted it applied. One set for L (what multiplication means) was written both
ways; he compared the two without knowing which was which, saw little
difference and chose the chain's. His word: go with it, and tell him in two to
three weeks whether it is worth it.

- New trainer sets are written through a chain: Gemini writes the first
  version from the advisor's brief, DeepSeek criticises it, the advisor
  (Claude) writes the final set from both.
- It applies to every new set from 2026-12-21 (the advisor's reading of "go
  with this"); sets already in the database are not rewritten.
- The three-maker check (decision #17) stays as it is and runs on the final
  set. Whether DeepSeek takes OpenAI's place in the check is not decided and
  not tested.
  Decided the same day: see decision #17, third amendment.
- Only the task text and the child's age and grade go to the models: no names,
  no recordings, nothing about the family.
- On trial: every set written this way is logged (cost, time, what the critic
  changed, what the check found), and the advisor gives a verdict on
  2027-01-11: keep it for every set, keep it only for sets that teach a new
  idea, or drop it. The first trial cost about $0.22 and 7 minutes for one set.
- The chain script, its prompts and the log are private, outside this repo.

## #22 — Act on the outside review of the app · 2026-12-21 · decided by operator (selection by advisor)

On the operator's word two outside models (Google's and DeepSeek's) each read
the public code, the spec and screenshots with made-up tasks, on four topics:
security, teaching, the screens, growing to about ten families. The advisor
compared it with the research of 2026-12-15. The operator: fix all.

- Pages: brief `REVIEW-1-small-fixes` (the line after a wrong try follows the
  subject; one try on a question with two or three choices; the rule card stays
  within reach; the week card no longer names the fastest day; larger buttons).
- Security: two changes are being built, one for how the trainer reads and
  writes and one for the pages and the publishing. Their briefs and the review
  itself stay outside this public repository until the changes are live.
- How sets are written, from the next sets on: about half of a set is the
  current topic and half older ones; a mistake comes back after about a day, a
  week and a month; every task with solution steps also has a hint; H's reading
  texts vary (notices, instructions, tables, texts that inform); a set's length
  is checked against the minutes the children really take; the day after a
  practice test is built from its mistakes; L reads the same text twice in a
  week.
- Not taken: dropping the adult from L's reading aloud (the research says the
  adult's correcting is what helps); changing the waiting lock (the two models
  disagree); the chest, the score on the test's result screen and how many days
  make a topic known wait for the operator's word.
- Growing to other families is not part of this: it is the path of the
  research, and the first security change is its first technical step.
- Every change is shown to the operator and goes live only on his yes.

## #23 — A free trial of the test practice for one class · 2026-12-21 · decided by operator (design by advisor)

The operator wants a viable case for the public part (the 4th-grade test
practice). An outside-style review of the idea and a look at what is sold
today said the same: nobody outside one family has used it, and nothing
measures a before and an after. The operator can give it to one class of
4th-graders to try for free and hear what they say.

- Ready by 2027-01-04, until the national tests of 2027-03-01 and 03-03. Free.
- No registering: one link for the class, and a child starts at once.
- A child is known by a random ID. The database holds only hashes of secrets
  made in the browser and a nickname picked by the server; no name, e-mail or
  address. The operator must not be able to tell which child is which.
- A parent sees only their own child, through a private link. The link holds
  the child's statistics and brings the child's work back on a new device.
- First everyone takes the same test. After it each child gets tasks of their
  own, by their result, to practise for the next test.
- The operator sees counts: how many got in, how many are active, how many
  gave feedback.
- A screen recording tool is to be connected later; parents are told first.
- Kept apart from the family's own data and pages.
- Briefs: `TRIAL-1-class-link` (link, first test, parent's link, counts), then
  the practice from results, then feedback and statistics. Each goes live only
  on the operator's yes.
- Open: whether a child's own tasks are written new for each child (the rule
  so far) or picked for the child from sets written once per topic.

**Amendment (2026-12-22), on the operator's word.** The trial is built as a
product of its own, not inside this repo: a private repository
(`nmpp-practice`), its own database and its own site on a domain the operator
owns. Nothing of it needs the operator's Mac; the Mac stays only for reading
the family's school accounts. The open point above is settled: after the
common test, tasks are written for each child from the result, then again
from the new results, until the next test, and the writing runs online. A
parent may add an e-mail to get back in by a link sent to it (optional, kept
only as a keyed hash). Later the operator's own 4th-grader joins it as one of
the children for the test practice. The brief `TRIAL-1-class-link` in this
repo is withdrawn; the decisions and briefs of the trial live in the new
repository from here on.

**Amendment (2026-12-22, later the same day).** A database of its own has to
wait: the free plan allows two active projects and both are in use. On the
operator's choice the trial's tables and functions go into this project's
database for now, every one prefixed `trial_`, defined in the trial's own
repository and touching nothing of the family's; they move out later. So
`supabase/schema.sql` here will not list them. 2027-01-04 means getting in
and the first tests; tasks written from results follow.

## #24 — The weekly timetable pages go; their addresses lead to the day plan · 2026-12-24 · decided by operator

A child's day was shown in two places: the old weekly timetable (`/h/`, `/l/`)
and the day plan (`/planas/`). Operator, 2026-12-24: remove the old weekly
calendar and redirect it to the day plan, nothing more.

- `/h/` and `/l/` become small pages that send the visitor to the day plan of
  the same child, carrying a `?date=` along. `l/uzduotys/` (L's trainer) stays.
- The lesson slots that lived in those pages as data are no longer in this
  repo. The sibling repo's `config/timetable.json`, generated from them once,
  is from now on the only copy and is edited by hand; its generator has no
  source any more.
- Brief `WEEK-1-timetable-pages-off`.

Amended 2026-12-24 (operator, on hearing that the lesson times would leave
this repo: the weekly plan with its times must be kept): the page goes, the
times stay as data. `timetable/h.json` and `timetable/l.json` hold each child's
week of lesson slots exactly as the old pages had them; they are not part of
the published site. The sibling repo's `config/timetable.json` is made from
these files (its generator is pointed at them in a brief of its own). The
second point above no longer holds.

## #25 — L: a daily reading session on screen, one sentence at a time · 2026-12-27 · decided by operator (design by advisor)

Operator, 2026-12-27: L needs 15 to 20 minutes of reading exercises on screen
every day, read a sentence, then the next one; he asked for research on how
children who already read are taught to read sentences. The research was done
the same day and is kept, with its sources, in the private content tools (not
in this repo). In short: a sentence alone on the screen is supported for
understanding; reading software used alone does little, and an adult who
listens carries most of the effect; no timers, no pictures beside the text
being read, larger type.

Decided, from his answers one question at a time and his look at the drawings
screen by screen:

- **The session.** Monday to Friday, about 16 minutes alone, built from one
  new short story a day: the story's long words; hear a sentence, then read
  it; read a sentence and show what it means; the story one sentence a screen
  with two questions; a missing word. Then 5 minutes with a parent every day,
  on her iPad: she reads the story aloud and retells it, the parent presses
  „Perskaitėme“ and picks „lengva“, „kaip tik“ or „sunku“.
- **It replaces L's present Lithuanian trainer sets.** Maths sets and school
  work stay. The letter and eye games (`letter_flash`, `letter_hunt`,
  `eye_track`, `line_find`, `trace`) are no longer written into her sets.
- **Voice.** The recorded voice of the lessons (decision #15), not the
  device's own. No player: one link replays the whole sentence, and each
  replay is counted.
- **Pictures as answers.** Ready pictures side by side first; drawn scenes are
  decided later.
- **The check of meaning.** On level 1 the sentence, the question in large
  type and the answers are on one screen. From level 2 the sentence comes
  first and the question follows without it, with a link back to the sentence.
  After a wrong pick among three she has one second try, then the answer with
  its reason. On the story questions she may open the text; each opening is
  counted.
- **How hard it is** is measured without asking her: the share of checks right
  at the first try, the time on sentences answered right, replays and looks
  back. The writer of the sets moves the level: up after three sessions at
  85 % or more, down under 70 % (a rule of thumb). The screen gives no speed
  figure; decision #12 stands, the parent-timed read on Saturday is the only
  one. Sunday is free.
- **Saturday's sheets by email.** They can't be printed for now, so each
  Saturday's sheets go to the operator's own mail in the morning (scheduled
  task `saturday-reading-mail`, ops log 2026-12-27); she reads from a screen.
- **A check by the parents** was prepared the same day (a story heard against
  a matched story read, four questions each). If the heard one is weak too,
  the question is one for a specialist; that is the parents' decision.
- **Briefs** `READ-7` to `READ-11`, one PR each: `READ-7` the sentence screens
  with text answers (the thinnest whole path), `READ-8` picture answers,
  `READ-9` the recorded voice and hear-then-read, `READ-10` the part with a
  parent, `READ-11` the parents' figures. `READ-5` and `READ-6` of decision
  #12, never built, are replaced by `READ-7` and `READ-9`.

Why: the tablet reading of decision #12 proved nothing about reading (a tap a
word), and the present sets spend most of their time on games with no evidence
as reading practice. What is built here has support only from single sittings
in other languages; no Lithuanian study exists, so it is a trial.
Verdict / revisit: with decision #12's look about 2027-01-30, then after 12
weeks of use: by the Saturday reads, not by the screen's own figures.
Status: OPEN

NOTE 2026-12-27 (operator, on reading the brief `READ-7`):
- The sentence screens are built in the new shared look, not in the trainer's
  present one. `READ-7` is on hold until the trainer has that look; the
  shared-look work comes first.
- `READ-5` and `READ-6` are not dropped. They were never built and are kept for
  later reuse; the point above that calls them replaced no longer holds.
- L's sets follow the reading plan from 2026-12-28, with the item types the
  trainer has today: the story's long words (`syllable_build`), sentences with
  „Taip“ / „Ne“ (`choice`), the story (`passage`) with two questions, a missing
  word (`word_gap`), then the story read aloud with a parent (`read_aloud`).
  The letter and eye games are left out from that day.

## #26 — The trainer takes the shared look of the practice site · 2026-12-27 · decided by operator (design by advisor)

Operator, 2026-12-27: he asked how everything can have one system, not only
the test practice but his children's pages too. He approved a plan for one
shared look, then drawings of the children's own screens in it („taip, viskas
dabar gerai“), and said „Write the brief“.

- **One source.** The look lives in the folder `site/look/` of the repo
  `nmpp-practice` (its decision #7). This repo holds a copy with a manifest
  test and never edits it.
- **What changes on the children's screens.** The shared colours, two
  typefaces and the square main button with a 3D lower edge. Right and wrong
  are shown by one set of marks, a ring and a word, in a task and in a list
  alike. A solution is a soft panel with no border. The place in a set is
  counted in tasks.
- **The end of a set** is the practice site's: the child's animal, first the
  count of tasks done right with the numbered circles, the stars as one small
  line, one main button, then every task with its mark and its solution. A
  test at home shows the count of tasks too; the points that are saved do not
  change.
- **An animal each**, of the child's own choice. No nickname at home.
- **The stars stay** at home, as decided before, small.
- **The stickers leave the trainer's screens.** The plan page keeps them
  until its own step.
- **L's larger sizes stay**, as one set.
- **Amends #20.** The trainer no longer has the plan page's values. Until the
  plan page's own step (`LOOK-C`, after its own drawings) the two differ.
- **How it was checked.** The design brief went through the UX tools before
  anything was drawn; the operator went through the drawings and changed
  three things (no edge on a solution, the count of tasks first, the same
  marks for a single task); an independent review in two passes found the
  drawings unified. The drawings hold the children's real tasks and are kept
  privately. The other parent's look, owed by the rule for the children's
  screens, is still to come and is due before this is published.
- **Briefs.** `LOOK-B1-shared-task-screens` in the source repo (the practice
  site gets the changed task screens first), then `LOOK-B2-trainer-look`
  here. After it `READ-7` (decision #25) can be built.

NOTE 2026-12-27 (operator): the other parent has looked at the drawings: all good. The look owed by the rule for the children's screens is done; what is left before publishing is the build, its review and the operator's yes.

## #27 — Eduka tasks not done are on the children's day plan, one undated task a day · 2026-12-29 · decided by operator (rule for undated tasks by advisor)

The operator found many graded tasks and many tasks not started in H's
Eduka that nothing had told him about, and gave rules the same day:

- **An Eduka task with no due date is never late. It is to do.**
- **Tasks not done in Eduka must be in the children's calendars.** Asked
  which calendar the children look at, he gave the address of the day plan
  page. So the place is the plan page, not a Google calendar.
- **A task with no due date gets a day** (his „one a day rule is ok“): one
  such task per child per study day, the oldest first, from the next study
  day on. When the day passes and Eduka still shows it not done, it moves to
  the next free study day. It is never called late. A task with a due date
  stays as the plan has it today, on its due day.
- **The morning job may create these entries** (his „let morning task
  create events“).
- Marks and tasks not started are part of the Sunday review, and graded
  tasks steer H's sets by what was wrong; nothing of this was urgent for
  him.

Why: on 2026-12-29 H had 7 Eduka tasks not started, none with a due date.
The plan page kept them in its waiting list behind a small link, the mail
said nothing, and the Google calendar events of decision #10 were made by
hand in the weekly review, only for tasks with a due date, the last one for
2026-11-02.

Open: whether Google calendar events are still wanted next to the plan
page. Until he says so, decision #10 stays as it is and nothing creates
calendar events.

Build: nothing yet. A brief for the home sync's plan builder comes first;
it is built only on his word.

Verdict / revisit: one week after it is live, every Eduka task of the
newest read that is not done is on a day of the child's plan.
Status: OPEN

Amendment to #27 · 2026-12-30 · decided by operator: when there is work not
done, the children do it on Saturdays too; Sundays are off. So for the
one-a-day rule a Saturday is a working day like Monday to Friday; a Sunday
and a free day get no task. Brief `EDUKA-4-one-a-day` is amended to say so.
