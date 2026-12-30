# nmpp-trainer — brief

As of: 2026-12-21. Rewritten in place; history lives in git.
Entry point for any chat. Read this first, then the last 7 days of
`docs/ops-log.md`.

## What this is
A tiny static web app for one family: each day a child opens one URL and
sees only that day's tasks. H (4th grade, profile in SPEC as
a personal handle) preps for the Lithuanian 4th-grade NMPP: **reading
(lietuvių kalba ir literatūra) Mon 2027-03-01, maths Wed 2027-03-03**;
L (7, 2nd grade, iPad) practises syllable blending and reading
comprehension at `/<old L path>/`. Claude reads `results` and writes future
`task_sets` straight into Supabase — new content needs no code change.
"Working" = today's set loads on the child's device, answers save as a
`results` row, and the weekly loop keeps the next days filled.
All UI copy is Lithuanian; the child has a named diagnosis (SPEC §7).

## Where things stand
- Live: https://kbl707.github.io/nmpp-trainer/ (GitHub Pages, deployed by
  `.github/workflows/deploy.yml` on every push to `master`; last deploy
  2026-10-18 20:33 UTC, green).
- Shipped (git log, 2026-09-05 → 2026-10-18): daily trainer, passages,
  printables, stars/streak/badges, Saturday weekly stats, anti-guessing
  retry flow, treasure chest, catch-up `?date=`, the old timetable addresses
  `/h` `/l` (since 2026-12-24 they only lead to the day plan, decision #24), L trainer with tap-to-advance reading,
  adaptive think-lock, inline SVG, five eye/letter item types
  (`letter_hunt`, `letter_flash`, `eye_track`, `line_find`, `trace`),
  cache-busting version stamp.
- Content: the weekly feedback loop (SPEC §11) runs from other Claude
  chats via the Supabase MCP connector and edits the live DB directly.
- CI: a `check` job (per-file `node --check`, `py_compile`, `node --test`
  on `tests/games.test.js`) gates every deploy since 2026-10-18 (PR #1).
  supabase-js is pinned to 2.118.0 with SRI (PR #2).
- DB grants are least-privilege since 2026-10-18 (PR #3, migration
  `supabase/migrations/2026-10-18-anon-grants.sql`, applied live). New RPCs
  need an explicit `grant execute … to anon`.
- Stars once per set since 2026-10-19 (PR #4, decision #6): replays and
  interrupted-only sets earn 0; `record_progress` returns `replay`.
- An unfinished today no longer resets the streak (PR #5, 2026-10-19), so
  catch-up via `?date=` keeps it.
- Anonymised on 2026-10-19 (decision #8, PRs #6, #7, school-sync #1): DB
  learner ids are `h` / `l`, the site shows 👽 H / 💍 L, and L's trainer is at
  `/l/uzduotys/`. Every writer must use `h` / `l`, because the old ids now fail
  the checks.
- Fresh history since 2026-10-19: this public repo has one root commit
  (860918d). The archive repo was deleted on 2026-10-19. The old history and
  the PR threads #1–#8 cited in `docs/` exist only in the operator's local
  backup (`~/Documents/python/nmpp-trainer-archive-backup`, private, holds
  names) and in the local tag `pre-fresh-history`.
- First weekly sweep 2026-10-18 (`docs/sweeps/2026-10-18.md`): no incidents,
  7 findings, decisions recorded there.
- Nothing known broken (operator, 2026-10-19); sweep 2026-10-18 found no
  incidents and all five of its fixes are live.

## Numbers that matter
Read 2026-11-29 from the live DB; "this week" = scheduled 2026-11-23 → 11-28.
| | H | L |
|---|---|---|
| Sets completed | 7 / 7 (was 5): Mon on Mon, Tue's reading on Wed morning, Wed, Thu on the day, Friday test and Saturday long session both on Sat | 10 / 10 (was 4): Tue and Wed on the day, Mon's on Wed, Thu's and Fri's on Sat, Sat's on Sun |
| First-attempt accuracy | 73% (was 73); quick_math 19/19; number_input 61/89; choice 14/21. Time gaps across the hour 9/18 first try (10.35–12.00 → 125; 17.45–19.00 → 115; 2 h 15 min → 175); equations: adds where it should subtract (90 − x = 52 → 142; 80 − x = 35 → 115); borrowing at the end of a word problem (400 − 260 → 340; 208 − 59 → 142); perimeter → side: stalled 22 min, typed 555; future tense wrong first 3/3; "what first?" wrong on first tap 3/3 | 79% (was 84); text questions 19/20; word_gap 11/12; syllable_build 19/24 (long words, order: balionų → banųlio); b/d flash 33/48 trials (69%, was 14/16); maths 20/20 in the end, 13/18 first try (50 − 7 → 34; 30, 27, 24, 21 → 19), 3–5 min a set |
| Reading speed (L) | — | no marked sheets or photos received (decision #12); tablet not reported |
| Friday test | 19/22 in 39 min, done Sat 11-28 | — |
| Streak · total stars | 6 · 2045 ⭐ | 6 · 913 ⭐ |
| Runway | to 2026-12-05 | to 2026-12-05 |
- days to NMPP: 92 to reading (2027-03-01), 94 to maths (2027-03-03)
- H gaps: time gaps that cross the hour (the largest); equations with x after the minus; two-digit subtraction with borrowing; perimeter → side; verb tenses, future above all; types a guess or leaves the device when stuck (555, −48, 1225). Column multiplication and long division in the notebook hold. Week of 11-30: time jumps daily, a "which operation finds x?" step before each equation, perimeter in three steps, "which plan is right?" instead of "what first?", the school topic speed × time, reading with a dialogue, rules and an instruction.
- L week of 11-30: maths follows the school (multiplication as repeated addition, × 2), three animal descriptions as models for the school task due 12-09. Paper copies of the 12-02 and 12-03 sets exist for both children, for days without internet; answers can be typed in later from the timetable.
- School: both children attend their previous in-person school through November (its programme is the same, 2–3 units behind); the online school (the main one) resumed 2026-11-09 and runs alongside. Trainer in the evenings. The in-person school's teachers agreed to give the children time for online-school tasks; the advisor prepares the weekly list; after 2026-12-02 online school only, with no gap.

## Decisions in force
- #1 Ledger process (2026-10-18)
- #2 Live DB is the source of truth for content; `seed/*.sql` are
  bootstrap only (2026-09-06)
- #3 The items JSON contract (SPEC §5) is the API; unknown types render
  a safe fallback (2026-09-05)
- #4 Static site, no build step, dedicated Supabase project, RLS +
  anon key, `config.js` from repo secrets at deploy (2026-09-05)
- #5 Other sessions write the live DB: query state before any write,
  never overwrite rows this session didn't create (2026-09-06)
- #6 Stars once per set: replays earn 0, past extra stars are kept
  (2026-10-18)
- #7 `weekly_stats`/`week_status` aggregates stay readable with the anon
  key; revisit if sensitive data enters the DB (2026-10-19)
- #8 Anonymise everything public to H / L, including DB ids and git
  history (2026-10-19)
- #9 school-sync in a private repo `kbl707/school-sync` (2026-10-19)
- #11 H: no eye-training items from 2026-11-02 (2026-11-01)
- #10 Calendar task events carry `eduka:<external_id>` in the description;
  a daily routine marks done ones `DONE ✓` (2026-10-25)
- #12 L: reading speed comes only from parent-timed reads on paper; tablet taps
  are never reported as speed; baseline in the break, then the research plan (2026-11-01)
- #13 School work reaches the operator in one daily email, sent in the evening
  after the Classroom check. Since the amendment of 2026-12-15 it follows the
  plan page: done, left, waiting for a parent, due within a week, new; old work
  is only counted (brief `MAIL-1-from-the-plan`, installed
  2026-12-16 UTC; the first real email from it is not checked yet). The daily Classroom check has no end
  date (2026-11-25, evening confirmed 2026-11-26)
- #14 Home-study plan page: until mid-January 2027 only the Lithuanian lessons
  are attended live, everything else is studied at home from a daily plan page
  (Classroom, Tamo, Eduka, trainer); family and parent codes; all hand-ins go
  to Classroom (2026-12-03); the page is redesigned for the children: a day is
  a short path of stops in timetable order, reward first, postponed work after
  it, uploads and approvals behind a lock, lesson links, points shown
  (2026-12-04); rebuilt from a mockup with real days: one task a screen, the
  day's plan as a path, stickers, one old task a day picked by a fixed order
  and a weekly goal of five, stars at once and back to waiting when no upload
  is found, hand-in text and attachments read every evening (2026-12-06);
  the parents' panel is a view of its own with a switch between the children
  and a coloured label for late work, and confirmed work leaves the upload
  list (2026-12-06, fifth amendment); old work put off with „Ne šiandien“ is
  not offered again that day and the button opens the next one (2026-12-06,
  sixth amendment); maths goes in lesson order: the day's maths stop is the
  oldest unfinished lesson and missed maths lessons lead the old work
  (2026-12-07, seventh amendment); a stop of the day's path shows its lesson
  number next to the subject (2026-12-07, eighth amendment); a parent can
  give a marked step back to the child, the parents' rows name the lesson
  number and link to its Classroom post, a stop of the path and a task's
  title can be tapped, and the day's stops can be done in any order
  (2026-12-09, ninth amendment); „Grąžinti“ needs no parent code, approving
  and undoing keep it (2026-12-10, tenth amendment, brief
  `USE-2-give-back-no-code`, live 2026-12-10); an Eduka step is
  confirmed by Eduka's own list only, never marked by a child and approved by
  a parent (2026-12-10, eleventh amendment, brief `EDUKA-1-own-word`,
  merged as school-sync PR 12 and installed on the Mac 2026-12-10; the plan
  changes at the next scheduled run)
- #15 Lessons with voice: made only where a gap exists — a narration of the
  teacher's theory slides (L and H), and a short introduction with 3–4 check
  questions for a new topic that has textbook pages but no explanation (H's
  maths); nothing made elsewhere; voice Sola (`gemini-3.8-flash-tts`); fully
  automatic; files kept privately, never in a public repo (2026-12-10;
  build started the same day; step 1 live 2026-12-11: brief
  `VOICE-1-listen-button` merged as PR 19 with migration plan-7 applied,
  brief `VOICE-2-media-put` merged as school-sync PR 13, and one lesson put
  by hand, L's religion lesson of that week; step 2, the maker, is brief
  `VOICE-3-lesson-maker`, merged as school-sync PR 14 after the real-voice
  check with the operator's key (run by hand from the checkout, not
  installed); step 3, the nightly task: brief `VOICE-4-switch-off` live 2026-12-11
  (PR 20, migration plan-8: the parents switch a recording off and on, no
  code), brief `VOICE-5-lesson-queue` merged as school-sync PR 15 (run by
  hand from the checkout, not installed; the whole chain run by hand once
  on 2026-12-11, three religion recordings made and put), the nightly task
  `nightly-lessons-with-voice` created 2026-12-11 (Mon–Sat 20:30, on Fable;
  school-sync master a507443 installed on the Mac the same day; first own
  run 2026-12-12 made nothing, as the rule asks, about two hours late);
  brief `VOICE-7-find-recordings` live 2026-12-12 (PR 21: the child's row
  „Pamokos su balsu“ with a list of recordings, the parents' „▶ Klausyti“
  that never counts as heard; no database change); the four recordings
  were heard by the family from the files and marked heard by hand on
  2026-12-12, voice and narration confirmed by ear; H's
  introductions are not built). Two rules from 2026-12-11: a narration keeps
  the teacher's content whole, nothing added and nothing taken away (wording
  may be simpler, content may not be chosen); no new recording for a child
  who still has an unheard one — brief `VOICE-6-whole-content` puts both
  into code (merged as school-sync PR 16, installed)
- Eduka rows (brief `FIX-EDUKA-2-rows-of-the-newest-read`, school-sync PR 17,
  installed 2026-12-12 as master 4996530): only rows of the learner's newest
  Eduka read count, and a lesson's Eduka name matches only a task first seen
  within 21 days before the post. Known limit: a read that lists fewer rows
  than Eduka holds drops the rest until the next good read. Live plan
  changes at the next scheduled run; not yet seen there.
- Publishing (brief `FIX-DEPLOY-1-whole-publish`, PR 22, merged 2026-12-13 as
  eee2707): a deploy on master is never cancelled midway, a newer push waits;
  after each deploy `scripts/verify-live.py` compares every live file with
  the build and the run goes red on an empty or different file, after one
  automatic second deploy. Why: on 2026-12-13 the live site served empty
  files for about four and a half hours after two pushes ten seconds apart.
  The second deploy has never run. Ledger pushes still deploy the site each
  time, so several ledger changes go in one commit where possible.
- #16 The trainer becomes part of the plan page: a finished set marks its
  stop done at once; a way back and „Padariau“ always there; today's work
  earns the day and old work is a bonus of 5 stars; a recording is played in
  its lesson (2026-12-15); first amendment the same day: the day follows the
  school timetable, the next open lesson of every timetabled subject, one per
  slot; second amendment 2026-12-21: „Ne šiandien“ on tasks of the other
  subjects, never on Lithuanian, maths or English (brief `SKIP-1-not-today`,
  PR 34, live 2026-12-21); third amendment the same day: a day with a lesson
  put off still earns its ten (brief `SKIP-2-stars-anyway`, PR 35, migration
  plan-14, live 2026-12-21; no limit on how many lessons a child puts off;
  not yet seen on a real day or on the children's devices)
- #17 A fixed amount of study a day, H 90 and L 60 minutes, also when the
  school posts nothing new: maths and Lithuanian every day, English three times
  a week, social studies and nature science once, one small subject when there
  is room; unfinished lessons stay until done; explanations with voice for new
  maths and Lithuanian topics; after a second mistake the solution in steps and
  a similar task (2026-12-16; briefs `DAY-1-fixed-day`, `DAY-2-page`,
  `VOICE-8-new-topic`, `TRAIN-1-learn-from-mistake`). Live 2026-12-16 (PRs 27
  and 28, school-sync PRs 21 and 22) except the explanations with voice: they
  wait for a check by models of three makers (first amendment, brief
  `CHECK-1-three-makers`, installed 2026-12-16 as school-sync PR 23; not yet
  tried with the real models, needs an OpenAI key from the operator).
  The next update is `PROGRESS-0-parents-and-test`
  Second amendment 2026-12-17: half the time in the school's holidays,
  2026-12-21 to 2027-01-03 (H 45, L 30); live 2026-12-17 (school-sync PR 25
  `DAY-3-light-days`, PR 31 `DAY-4-light-weeks-page`)
- #18 The parents' overview, one row per subject (time, school work left,
  topics), the next five days and H's quiet line to the March tests. Live
  2026-12-17 (PR 29; school-sync PR 24): `PROGRESS-1-overview`,
  `PROGRESS-2-outlook`. Every new trainer set carries a `topic` (a slug of
  `plan_topics`) on each scored item. The list of this
  week's undone school work is live too (PR 30, `PROGRESS-3-week-left`).
- #19 Our own full practice tests inside the trainer, in the official shape
  (maths 20 tasks / 30 points; Lithuanian 25 points; 60 min each), written
  fresh, checked by the three makers and shown to the operator before they go
  live. A set whose first item is `test_start` runs in test mode (PR 33,
  `TEST-1-test-mode`); the parents' overview shows points, topics and every
  answer (PR 32, `TEST-2-parents-result`, migration plan-13). Live
  2026-12-18 UTC. First tests: H 2026-12-22 maths, 2026-12-23 Lithuanian; the
  official 2025 tests are kept for February, result by photo. Operator,
  2026-12-23: H's maths result of 12-22 is not counted in any review; he sits a
  second form on 2026-12-24 (same shape, new numbers; loaded on the operator's
  word without a preview, after the code check and the blind check). Operator,
  2026-12-24, after the second form: H does a 20-minute maths set every day
  until 12-31 on the task types missed in both forms, and sits a third form on
  2027-01-02. The sets for 12-25 → 12-27 and the third form are in the database
  since 2026-12-24 (written through the chain, checked by both outside makers,
  loaded without a preview); the sets for 12-28 → 12-31 are in the database
  since 2026-12-24 too: on the operator's word they replaced the four regular
  maths sets of those days (none had a result; copies kept in the private
  content tools). The
  Lithuanian result of 12-23 stands (20 of 25). The trainer's
  header holds only the stars: no switch between the children, no sound
  (operator, 2026-12-17).
- #20 The trainer takes the plan page's look (plain paper, its colours, main
  button and stickers; only the skin changes) and the „Švęsk su Scoop“ link
  goes (operator, 2026-12-21; brief `LOOK-1-trainer-look`, PR 36, live
  2026-12-21). The end screen shows three lines: the title, one „+N ⭐“ (set
  and chest stars together) and the score; no chest, total or streak line
  (the operator's word on the first screens). Not yet seen on the children's
  devices.
- #21 New sets are written through a chain, on trial: Gemini writes, DeepSeek
  criticises, the advisor writes the final set; the three-maker check stays
  as it is (operator, 2026-12-21). Every such set is logged privately; verdict
  due 2027-01-11 (scheduled task `chain-writing-verdict`). No set written this
  way is in the plan yet.
  In the check DeepSeek's model takes OpenAI's place (decision #17, third
  amendment, operator 2026-12-21; brief `CHECK-3-deepseek-for-openai`):
  installed on the Mac 2026-12-21, the check now runs with DeepSeek and
  Google. DeepSeek keeps its input in a cache for hours to days and its
  policy allows training on it; only task text goes out.
- #22 Act on the outside review of 2026-12-21 (operator: fix all): page fixes
  (brief `REVIEW-1-small-fixes`), two security changes (briefs kept private
  until live), and new rules for how sets are written (older topics mixed in,
  mistakes returning, hints, varied texts). Built and reviewed 2026-12-21.
  Live since 2026-12-22: PR #38 (page fixes), PR #37 (page policy and
  publishing) and PR #39 (the trainer behind the signed-in device, with
  migration A `trainer_1_device` applied; a single-change security review
  found nothing blocking, two small tightenings went in as commit e021740,
  106 cases passed in a rolled-back run on the live project). Still open:
  migration B (`2026-12-21-trainer-2-close.sql`), which closes the older
  access, on the operator's yes; until then the outside review's main
  finding is not closed.
- #23 A free trial of the test practice for one class of 4th-graders, ready by
  2027-01-04: one link, no registering, a child known only by a random ID the
  operator cannot trace, a private parent's link with the child's statistics,
  one common test first and then tasks written from each child's result.
  Amended 2026-12-22: it is built as a product of its own (private repo
  `nmpp-practice`, own database and site, no Mac); the brief in this repo is
  withdrawn and the trial's ledger lives there. Until it has a database of its
  own, its objects will sit in this project's database, prefixed `trial_`
  and not listed in this repo's `schema.sql`; applied 2026-12-22 (migration
  `trial_1_class_link`: 7 tables and 15 functions, no rows yet; and
  `trial_fix_1_nicknames`, which changed one of those functions).
- #24 The weekly timetable pages (`/h/`, `/l/`) go; their addresses lead to
  the day plan of the same child; the week's lesson times stay in the repo as
  data, `timetable/h.json` and `timetable/l.json` (operator, 2026-12-24). Brief
  `WEEK-1-timetable-pages-off`: live 2026-12-24 (PR 41, 993a7a4; both
  addresses checked on the live site). Follow-up `WEEK-2-timetable-reader`
  (the sibling repo's generator reads the data files): merged 2026-12-24
  (sibling repo PR 28, c675f4a); its output equals the lesson order in use,
  nothing to install. The one test of the sibling repo's suite that failed
  on its master (it read the real date) is fixed the same day, brief
  `FIX-focus-test-date` (sibling repo PR 29, cbbcdc1): 370 of 370 on master;
  the installed copy gets the one-line change with the next install.
- #25 L gets a daily reading session on screen in place of her Lithuanian
  sets (operator, 2026-12-27): one new short story a day, a sentence alone on
  the screen with a check of its meaning, the recorded voice of the lessons,
  then 5 minutes aloud with a parent every day; Monday to Friday, Saturday
  stays the parent-timed read (#12), Sunday free. The research behind it is
  kept privately. Briefs `READ-7` to `READ-11`; `READ-7` is written and on
  hold: the screens are built in the new shared look, so the shared-look work
  comes first (operator, 2026-12-27). Until then her sets follow the plan with
  the item types the trainer has, from 2026-12-28. `READ-5` and `READ-6` are
  kept for later reuse.
- #26 The trainer takes the shared look of the practice site (operator,
  2026-12-27, on drawings of the children's own screens): a copy of the
  source folder with a manifest test, one set of right and wrong marks, a
  solution without an edge, the place in a set counted in tasks, and the
  practice site's end of a set (the child's animal, the count of tasks done
  right first, stars one small line, every task with its solution). The
  stickers leave the trainer; the stars and L's larger sizes stay. Amends
  #20: until the plan page's own step the two differ. Briefs `LOOK-B1` (in
  the source repo) and `LOOK-B2-trainer-look`, written 2026-12-27; nothing
  built. The other parent looked at the drawings the same day: all good.
- #27 Eduka tasks not done are on the children's day plan (operator,
  2026-12-29): a task with no due date is never late, it is to do; the
  children's calendar is the plan page; one undated task per child per
  study day, the oldest first, moved on when not done; the morning job may
  create the entries. Open: Google calendar events next to it (#10 stays
  as it is). Nothing built; a brief for the home sync comes first.

## Open items
| Item | Owner | Due | Where |
|---|---|---|---|
| Eduka tasks not done must be in the children's calendars (operator's rule, 2026-12-29; `docs/CHECKS.md` gap 14). Seen 2026-12-29, read-only: nothing puts them there today. The task events were made by the weekly review in the chat project, 2 days before a due date, on the operator's own calendar: 7 events tagged `eduka:`, all L's, made 10-14 → 10-25, the last on 11-02, none since. H's Eduka tasks have no due dates, so the rule never made one for him. The morning task `calendar-eduka-done` only marks events done (decision #10: it never creates or moves), and the new Sunday review task is read-only. No calendar of a child is among the calendars the connector lists (the operator's, a second adult's, a shared family one). **Decided 2026-12-29 (decision #27):** the children's calendar is the day plan page; one undated task a study day is accepted; the morning job may create the entries. Still open: whether Google calendar events are wanted too. Brief `EDUKA-4-one-a-day` for the plan builder written 2026-12-30 on his „write the brief for the plan builder“ and built on his „Build it“: sibling repo pull request 36 reviewed by the advisor, 449 of 449 tests, merged as fcda06e and installed on the Mac 2026-12-30 03:22 UTC on his „Merge and install“, after that evening's plan job had finished. Checked with `scripts/run-local.sh --dry-run-plan` (reads only): H gets one Lithuanian task as a stop of the day, 10 minutes on top, the day's lessons unchanged; L gets none (no task not started). **Still to check:** the first written plan with the rule (the 07:00 build of 2026-12-30 on the Mac's own clock). H's two oldest tasks not started are not chosen because lesson cards name them; the maths one is the task on no card (FIX brief below). The rule: per child, a working day (Monday to Saturday, not a free day; Saturdays added on the operator's word of 2026-12-30, Sundays off) holds one undated Eduka task in the day's own stops, oldest first; the day's stop keeps its place all day; one not done is the next working day's again; on top of the day's lessons; the rest stay behind the link of older work. Left out of it: a task a finished or hidden lesson card names is on no card at all (H, one maths task). Brief `FIX-eduka-no-card` written 2026-12-30 on his „Write the brief“, amended once on the builder's stop report (a hidden lesson still on the page keeps its task) and built on his „Build it“: sibling repo pull request 37 reviewed by the advisor, 461 of 461 tests, merged as 282efc6 and installed on the Mac 2026-12-30 03:58 UTC on his „Merge and install“. Checked with `scripts/run-local.sh --dry-run-plan` (reads only): exactly one new card, H's maths task not started since 2026-12-14, now the day's Eduka stop ahead of the Lithuanian ones; L unchanged. **Still to check:** the first written plan (the 07:00 build of 2026-12-30 on the Mac's own clock). The rule: a task still not started is held by a lesson card only while that card is sent with its Eduka step open or ticked; otherwise it gets its own card. **The proposal as it was brought, nothing built:** (1) the morning task also creates the events, so no weekly hand step is needed; the home sync stays without Google access. (2) A task with a due date: an event 2 days before it, as before. (3) A task with no due date: one such task per child per study day, the oldest first, from the next study day on; an all-day event that says to do, never late; when the day passes and Eduka still shows it not done, the task moves it to the next free study day. H today: 7 tasks, one a day from Mon 2027-01-04 to Tue 01-12. (4) The plan page puts the same task on the same day, so the calendar and the plan do not disagree (a brief for the home sync). (5) `įvertinta` counts as done for the mark (gap 12). Needs his word on three things: which calendar the children look at; the one-a-day rule; that the morning task may create and move events (amends decision #10) | advisor | Sun 2027-01-03 review | `docs/decisions.md` #27 and #10, `docs/CHECKS.md` |
| Eduka marks and tasks nobody was told about (operator's question, 2026-12-29): H's Eduka holds 13 graded tasks with no mark stored and 7 not started, and the mail says nothing. Cause: Eduka gives a mark only after the child has opened the graded task (status `peržiūrėta`); for `įvertinta` the list has no points, so no mark and no per-task results are read (`sync/eduka.mjs` line 398 needs the mark first), and the mail has no line for Eduka's state. Brief `EDUKA-3-told-in-the-mail` written 2026-12-29 (the mail gets a block „Eduka“: graded and not opened, new marks, not started); rewritten 2026-12-30 for the live reader (new marks told once, graded with no mark yet, not started) and built on the operator's „build the Eduka block for the mail“ (2026-12-30): sibling repo pull request 34 (head 5319cf4, two commits) reviewed by the advisor, 427 of 427 tests, merged as 12fdd69 and installed on the Mac 2026-12-30 01:45 UTC on his „Merge and install“. Checked 2026-12-30 01:48 UTC with `scripts/run-local.sh --dry-run-mail` on his „Build the preview“ (sends nothing, writes nothing): the block is in both children's parts between „Laukia jūsų“ and „Nauja iš mokyklos“ and agrees with the database (H: 5 new marks with their wrong task numbers, 8 graded with no mark, 7 not started; L: 6 graded with no mark, none not started). **Found:** a „nuo“ date is the Vilnius date of the change, so a task the evening read finds graded shows the next day's date in a mail of today (L: five lines „nuo gruodžio 30 d.“ in the mail of December 29); brief `FIX-eduka-mail-dates` built on his „Fix the date“ (2026-12-30): sibling repo pull request 35 reviewed by the advisor, 434 of 434 tests, merged as 6ac95b0 and installed on the Mac 2026-12-30 02:45 UTC on his „Merge and install“; verified with a second mail preview (sends nothing, writes nothing): L's five lines now read „nuo gruodžio 29 d.“, the mail's own date. **Still to check:** the first real mail with the block (the evening mail of 2026-12-30 on the Mac's own clock) and `marks` in its digest record. The brief was amended once on the builder's report (a mark is new for seven days until a mail has told it, so a day whose mail has no block loses none). The first mail after install lists every mark of the last seven days once; earlier the operator (2026-12-29, relayed by the practice-site chat) had said it is not urgent and can land in the review of Sunday 2027-01-03, and gave a rule: an Eduka task with no due date is never late, it is to do. The code already holds that rule (late needs a due date in `focus-build.mjs`; an undated task goes to the plan's waiting list), and the brief's lines for tasks not started say „nuo“ a date, never late. 2026-12-29, later: the operator pointed at a graded task's own page, which shows every task's points; brief `FIX-eduka-graded-page` written the same day (the reader opens the page of a graded task with no mark and stores the mark and the per-task points); built on the operator's „Build it“: sibling repo pull request 33 (head eaf13e5) reviewed by the advisor, 412 of 412 tests, merged as 96a8f3e and installed on the Mac 2026-12-30 01:08 UTC on his „Merge and install“ (he knows that Eduka may then show the tasks as seen by the child). Seen the same evening, before the install: 5 of the 13 had been opened in Eduka during the day, and the old reader then stored their marks and per-task points (H: 10 `peržiūrėta` with a mark, 44 per-task rows on 9 tasks), which confirms the cause; 8 are left `įvertinta` with no mark. **Still to check:** the first Eduka read with the new reader (the morning run of 2026-12-30 on the Mac's own clock): `marksFound` / `marksMissing` in the run's detail, and marks on those 8; a plan step for the child; H's next sets use the marks once they are stored. Found on the way: one maths task of H, not started since 2026-12-14, is on no plan card (its lesson step was approved before `EDUKA-1`) | advisor | Sun 2027-01-03 review | `docs/briefs/EDUKA-3-told-in-the-mail.md` |
| Handed-in work that stays „late“ on the plan (operator's report, 2026-12-29): a task L handed in late still shows as late and waiting. Cause: when a child has nothing missing, Classroom's „Trūksta“ page has no groups and the evening reader takes it for a page that has not loaded (sibling repo `classroom/reader.js`, line 367), so the whole read is recorded as failed and no row changes; L's last good read is of 2026-12-20 UTC. One row is wrong (L's, status `trūksta`); her six open rows equal Classroom's own list of 2026-12-29; H has none. Brief `FIX-empty-missing-page`, built 2026-12-29 as sibling repo pull request 32 (head bfd5903), not merged. Reviewed by the advisor: whole diff read, 403 of 403 tests pass locally (the repo has no CI), the rule checked read-only on L's real empty page (the tab is selected before Classroom's line appears, so the line is what tells an empty page from a loading one). Live since 2026-12-29 on the operator's „Merge and install“ (merged as 8ae0105, installed on the Mac, the evening task's reader copy rebuilt as version 4a1acb68 and named in the task's step; ops log). The row is not corrected by hand: it turns done with the first good read. Verified live 2026-12-30 00:32 UTC: the evening check of 2026-12-29 recorded a good read for L (6 open, 0 missing, self-check OK), the row is `atlikta`, and on the plan its hand-in step is `auto_done`. Done. Known limit: if Google changes the wording of its empty page, L's read fails again, with an error that says so | advisor | done 2026-12-30 | `docs/briefs/FIX-empty-missing-page.md` |
| The shared look in the trainer (decision #26): brief `LOOK-B2-trainer-look` written 2026-12-27 on the operator's „Write the brief“. `LOOK-B1` is live in the source repo since 2026-12-27; the copy is to be made from its commit 65231e7 or later. The brief also carries the operator's change of the same day: a wrong answer turns soft red itself, with one line under it. Not built: it waits for the operator's yes. The other parent looked at the drawings 2026-12-27: all good. Before it is published: the advisor's review of the builder's pictures of every screen, and after it a look on L's iPad. The children chose their animals: H `penguin`, L `flamingo`. Built 2026-12-27 as pull request 42 (head b6cddbb), not merged. Reviewed by the advisor: CI green, 236 page tests and 18 Python tests pass locally, the copy of the look equals its manifest (source 85b5d70), what is saved is unchanged in the diff, no private detail in the change, all 100 pictures looked at on overview sheets and three at full size. Comes with the source's code: a wrong answer stays in the field until it is changed; three more task types show the solution after the last wrong try. Left for a clean-up: the check mark on „Padariau“, the chest's lid cut at the top (as before), „du dalykai“ with three sets (as before). Not checked: Safari, L's iPad, the listen button on the tablet. The operator then asked for a cleaner chest (amendment 1): built as de0db66 and reviewed the same way (237 page tests, the chest's pictures at three sizes): the picture whole, no rays, no ring on the chosen number or on „Toliau“, the reward in ink. Live since 2026-12-27 (merged as 1a02447 on the operator's word; live check in the ops log). Still owed: a look on L's tablet in Safari; then `READ-7`. Then `READ-7`; `LOOK-C` (the plan page) after its own drawings. | operator (yes to build), then builder | after `LOOK-B1` | `docs/briefs/LOOK-B2-trainer-look.md` |
| L's reading session (decision #25): brief `READ-7-sentence-screens` written 2026-12-27 after the operator went through the drawings; held until the trainer had the new shared look, and started 2026-12-28 on his word („Build READ-7“) with amendment 1: the screens use the look's own right, wrong and solution, the trainer's place line instead of dots. Live since 2026-12-28 (pull request 44 merged as dab529a; live check in the ops log); no set uses the type yet. Reviewed by the advisor before the merge: CI green, 264 of 264 page tests pass locally, no change under `look/`, `docs/` or the database, the rules and the renderer read, the pictures of L's screens seen at tablet and phone width (level 1, level 2, a wrong pick, the solution, the story with „Atgal“, a question with the text open). As built beyond the brief: the Saturday week card names the type „Sakinių skaitymas“; a line is never broken, so the set's writer keeps a line to about 32 characters on the tablet; the item reaches the look's builders through `NMPPGames.lookItem` (the cleaner fix, the type's name in the look's source list, is a later small job in the source repo). A first set of the new type is written and checked (2026-12-28, kept privately); it was loaded for 12-29 under the subject `pratimai` and taken out a minute later, because the home sync's plan builder stops a child's whole plan on a set of that subject (ops log). Found by this: one set of a subject the plan does not know breaks the plan of that child — a FIX candidate for the sibling repo (know `pratimai`, and skip an unknown subject with a warning instead of stopping). The set is loaded as her Lithuanian set of 2027-01-01 (operator's word, ops log 2026-12-28 22:05 UTC). Still to do: see the card for 01-01 on her plan once the plan's window reaches it (the evening run of 12-31), and a look at the set on her iPad in Safari; the parents' plan page has no words for this type yet (READ-11). To write after it: `READ-8` picture answers, `READ-9` recorded voice (where the sentence recordings are kept is to be decided in that brief), `READ-10` the part with a parent, `READ-11` the parents' figures. Her sets follow the plan with today's item types from 2026-12-28 (his word): the sets for 12-28 to 12-31 are loaded (ops log 2026-12-27); the sets for the week of 2027-01-04 are due by 01-03. The parents' check (heard story against read story) was sent 2026-12-27; result not known. Saturday's sheets go by email (task `saturday-reading-mail`): first send 2027-01-02, to check that day | advisor | build on the operator's word; mail check 2027-01-02 | `docs/briefs/READ-7-sentence-screens.md` |
| Practice days for parents (decision #18, NOTE of 2026-12-28): live since 2026-12-28 (pull request 43 merged as 889ad2d, migration `2026-12-28-plan-15-practice.sql` applied; live check in the ops log). The parents' overview has a card „Treniruotės“: each day's finished practice sets and, opened, the tasks whose first answer was wrong. Seen by the operator with real data 2026-12-28 („Looks right“). Known limits: where the trainer's older two-try flow keeps no count, a later try shows only the right answer and a wrong one shows the last answer; a set sits under its scheduled date, not the day it was solved. Not seen in a browser: the failure line, a week with only older sets | advisor | — | `docs/briefs/PROGRESS-4-practice-days.md` |
| Evening plan run (decision #17, NOTE of 2026-12-28): live since 2026-12-28 (sibling repo pull request 31, 8cb0384, installed on the Mac the same day; the old pull request 11 closed as replaced). The plan is written again every evening at 21:20 on the Mac's own clock, Sundays included, by a run that only writes the plan. **First real 21:20 run checked 2026-12-28:** it ran and ended with exit code 0 in twelve seconds, loaded only its two database items, wrote both children's plan (`[plan:h]` and `[plan:l]` lines, two days each; two `sync_runs` rows of source plan, both ok), with no school reader, no digest and no mail in it, and the day state file untouched; the next day's cards are on both plans. The only warning is the known `in_order is no longer read`. Nothing left to check here. Known limits: a Mac asleep through that hour skips the evening write and the morning run covers it; a set written after 21:20 waits for the morning; a carried set comes with the day's own first run | advisor | 2026-12-29 | `docs/briefs/FIX-evening-plan.md` |
| Trainer sets on the plan (decision #17, two NOTEs of 2026-12-27): live since 2026-12-27 (sibling repo PR 30, 50a6310, installed on the Mac the same day, with PRs 28 and 29). A day between today and the next study day that holds a set is written ahead with its trainer cards; an unsolved set of the last 14 days comes back onto today, one a day, the rest in the later list. The first real run (the morning of 2026-12-28) was checked the same day: finished without errors, the day's own sets on both plans, one unsolved set carried onto today, nothing in the later list. Still to check: the first written-ahead day, and a day with two unsolved sets (one on today, the other in the later list). Known gaps: a set removed after its day was written ahead leaves its card there; a day already full goes over its amount by the carried set | advisor | 2026-12-28 | `docs/briefs/FIX-rest-day-sets.md` |
| One system (trainer into the plan page, decision #16): live 2026-12-15. Migrations plan-9 (trigger `plan_trainer_done` on `results`) and plan-10 (`plan_day` with the old-work bonus) applied and verified; nmpp-trainer PRs 23, 24, 25, 26 merged with merge commits (briefs `UNIFY-1` to `UNIFY-4`), published, live check passed; school-sync PR 18 (`UNIFY-5`, today's lessons first in the nightly queue) merged and installed on the Mac. Not yet seen: a real finished set turning its stop done, real devices, the queue's new order on real data. First amendment the same day: school-sync PR 19 (`ORDER-3-day-by-timetable`, every timetabled subject in lesson order, one stop per slot) merged and installed; it shows in the plan from the next rebuild. To watch for a week: whether the longer day (L: 6 stops instead of 2 on the first day) is done, and whether the waiting lessons shrink. Open with the operator: steps 2–3 of the plan (one look, one door), rewards, the old pages, a parent's override for a trainer stop. Found on the side: six school-sync tests of the daily mail and focus fail on master since 2026-12-15 with no code change (date-dependent), needs a FIX brief; the end screen has no way back to the day's path. | operator → advisor | — | `docs/briefs/UNIFY-*.md` |
| Trainer sets: the school holidays 2026-12-21 → 12-31 are written and in the database since 2026-12-17 (16 sets: H 11, L 5; H's 12-22 and 12-23 are our own practice tests since 2026-12-18 UTC, decision #19; 13 sets got wording corrections from the three-maker check the same day; H's maths after the tests: daily 20-minute sets 12-25 → 12-27 and a third test form for 2027-01-02 loaded 2026-12-24, four more for 12-28 → 12-31 loaded the same day in place of the regular maths sets of those days, on the operator's word, see #19; nothing written from 2027-01-04 on). Before that: the week of 2026-12-14 → 12-19 is written and in the database since 2026-12-13 (16 sets: H 7, L 9; eight are the sets of 12-02 → 12-05 that were never opened, re-dated as new rows; H's new ones follow the school's mixed numbers and decimals, L's the multiplication by 2–5). No sets exist for 12-06 → 12-13 and no result since 12-03; no `weekly_reviews` rows for the weeks of 11-30 and 12-07. Next round: after H's tests of 12-22 and 12-23, then the sets from 2027-01-04 by Sunday 2027-01-03 (generator `gen_week16.py` in the private content tools) | advisor + operator | 2026-12-24 | `task_sets`, `results`; SPEC §11 |
| Home-study plan page (decision #14): first piece live 2026-12-04 (PR #7 merged, database change applied and verified, page at `/planas/`): one day behind a family code and a parent code, lesson cards with links, the child's ticks, parent approval, hand-in card, setup form at `/planas/#setup`. One real day seeded by hand (H, 2026-12-04, maths). The operator set the two codes on 2026-12-04; setup form fixed the same day (PR #8: visible one-time code field). Second piece live 2026-12-04 (school-sync PR #4 merged and installed): every sync rebuilds day plans for both children and all subjects from the rows the database already holds, spreads a backlog over the coming days (caps in school-sync `config/plan.json`), keeps open hand-ins on today. Third piece, after the operator's review of the first real days ("Nice ux … let's proceed"): the redesigned page (`PLAN-3-page`, PR #9) and the builder that feeds it (`PLAN-4-builder`, school-sync PR #5) are live since 2026-12-04 (database change applied, both merged, builder installed, first build verified; reviewed by the advisor and once more by an Opus review pass, brief `REVIEW-1-plan-prs`); not yet seen on the children's devices. Two fixes from the first real day went live the same day (PR #10, brief `FIX-plan-page-lists`): the parents' approval list folds the open steps of postponed work, and stops say what is in them. The advisor looks at the page with real rows in a local read-only copy, without a code (a supervisor code was considered and not built). The lesson links from the evening reader (`PLAN-5-links`, school-sync PR #6) are installed since 2026-12-04 on the operator's yes ("Now"): database change applied, PR merged and installed on the Mac, new reader copy and new step 2c in the evening task. Verified live on the first evening run (2026-12-05 00:12–00:38 UTC, also the first on Opus): both reads good with self-check OK, links matched H 33/33 and L 41/41 for the 10 posts sent per child, plan links 5 → 71, the email sent. The reader sends 10 posts' links a read, so the rest (H 5, L 21 material posts) fill in over the next evenings. Not yet looked at: the link buttons on the children's own screens. A failed links pass never fails the read; the previous task text and reader copy are kept on the Mac to put back. Left for later from the reviews: the builder keeps 12 links where the reader stores 13; a day older than yesterday cannot get its bonus back; path markers and header controls are 48 px. Fourth piece, on the operator's "go live" of 2026-12-06 (decision #14, fourth amendment): the children's page rebuilt from the approved mockup (`PLAN-6-page`: one task a screen, the day's plan as a path, stickers, one old task a day, a stars screen, and the database change for returned work), the evening check reading each open hand-in's text, attachments and address (`PLAN-7-handin-text`, school-sync), and the builder holding the whole old-work pool, closed work for the parents and returned work (`PLAN-8-builder`, school-sync). Live since 2026-12-06 on the operator's "Yes, go live": the page (PR #11) with its database change, and the builder (school-sync PR #7, installed, first build checked). Live since 2026-12-06 on the operator's "Yes, both": the stickers (PR #12, 32 pictures from Flaticon with the credit line on the stars screen; since 2026-12-25 UTC the line names the six authors with links, on the plan page and at the trainer's end, brief `CREDIT-1-sticker-authors`, PR 40, 4fc039c), and the reading of hand-in text (school-sync PR #8 after a second review, its database change applied, the reader copy and step 2c of the evening task replaced; the previous copy and task text are kept on the Mac to put back). The check was run once by hand on 2026-12-06 and verified: good reads and self-check OK for both children, and every hand-in card a child can see now opens its own Classroom page and carries the teacher's text where Classroom has one, except two leftovers the operator left for the evening check of 2026-12-07 (one attachment link of h, one old task of l over the limit of 8 a read). Not verified yet: those two leftovers, a returned hand-in in real use, and the page on the children's devices. The parents' view (`PLAN-9-parents-view`, PR #13, fifth amendment) is live since 2026-12-06 on the operator's "Yes, both", with its database change (`plan_day.uploads` leaves out a hand-in whose steps are all confirmed); looked at with the day's real rows before the merge and with mock data on the live page, not yet by the operator through his own sign-in. Two closed hand-ins the parents sent to the teachers by email were marked done by the advisor on the operator's word and put on the builder's hide list. Fixed 2026-12-06 (school-sync PR #9, installed): a closed hand-in whose parents' step is confirmed is not built again and stays on its day with its stars; the two hide entries made by hand are gone. Fixed the same day (PR #14, live): „Dar vienas senas darbas“ offered the same old task again after „Ne šiandien“; now each press opens the next one and a put-off old task stays put off for the day on the device (sixth amendment). Not yet seen in real use: the first morning build with the new builder rule, the old-task fix on the children's devices. Live 2026-12-07 (PR #15 and school-sync PR #10, installed, today's plan rebuilt): maths in lesson order (seventh amendment) — h's maths stop is lesson 61 with 62 and 72 waiting, l's is 47 with 48–49 and 50–51 waiting; known limit: lesson posts older than last week are not read. Live 2026-12-07 (PR #16): a stop of the day's path shows its lesson number next to the subject (eighth amendment). On 2026-12-07 the Eduka read was refused twice (403 from the site's edge protection, both learners) and was good again at 17:09 UTC; watch whether it comes back. Live 2026-12-09 (PR #17 with its database change, ninth amendment) on the operator's "Yes publish": „Grąžinti“ in the parents' view gives a marked step back to the child, the parents' rows show the lesson number and a link to the lesson's Classroom post, a stop of the path and a task's title can be tapped, and the day's stops can be done in any order; not yet seen on the children's devices, „Grąžinti“ not yet used through a real sign-in. A plain manual `run-local.sh` also sends the day's email; a run that writes the plan only is being built (brief `RUN-plan-only.md`); until then `--dry-run-digest` syncs and writes the plan without mailing. Known and accepted: the day's ten depend on the day's own work only; a returned step that is later removed from the plan frees its day's ten. The mockup with real tasks stays outside this repo. After it: Tamo (days, homework, tests), morning refresh and shorter email, results block, payouts. Known limits: one shared sign-in lock for everybody, no undo control on the page, Eduka steps of H need a parent's approval because his tasks are not in his Eduka list; Tamo keeps one signed-in account per browser | advisor, operator | 2026-12-06 | `docs/decisions.md` #14, `docs/briefs/PLAN-3-page.md`, `PLAN-4-builder.md`, `PLAN-5-links.md`, `PLAN-6-page.md`, `PLAN-7-handin-text.md`, `PLAN-8-builder.md`, `PLAN-9-parents-view.md`, `FIX-closed-confirmed.md`, `FIX-old-task-put-off.md`, `ORDER-1-builder.md`, `ORDER-2-page.md`, `PATH-lesson-number.md`, `USE-1-give-back-any-order.md`, `REVIEW-1-plan-prs.md`, SPEC §14 |
| H's YouTube: long live streams with open chat (3–6 h, Rivals/Fortnite customs) — consider YouTube supervised account / chat off | operator | — | YouTube settings |
| L's reading baseline: sitting 1 done (Mon 2 Nov, median 12 wcpm); sittings 2 and 3 moved to Sat 14 Nov 11:20 (Ž2, N1, b/d) and Sun 15 Nov 11:20 (Ž3, NŠA); reprint child pages Ž2, N1, Ž3 (arrows); send photos of all marked sheets (decision #12) | operator | 2026-11-15 review | `printables/skaitymo-matavimas-tevams.html` |
| After the baseline: compute the numbers; the next passages and lists; take `READ-1` to `READ-6` to the operator. (`READ-5` and `READ-6` are on hold and kept for reuse, decision #25's NOTE of 2026-12-27.) Daily parent read started 2026-11-09 as the tablet text read first by the parent | advisor | 2026-11-15 review | `docs/briefs/READ-*.md` |
| H's Classroom (11-25 evening, all classes read, 11 open = Classroom's own counters): maths „Ar jau moku?“ due 11-27; Lithuanian dialogues check test, art and technology November works due 12-01; social studies business plan due 12-08; no deadline: English Unit 6 Test, dictation „Pati saldžiausia vietelė“, Lithuanian chapter check test (posted 11-22); overdue: English writing task (11-20, closed), art September works (10-01), a notice-board greeting (09-03). Social studies check test Nr. 2 (due 11-24) and English „Progress test 2“ (handed in 11-25) show as handed in | operator | this week | Classroom |
| L's Eduka (11-23): 15 tasks open, 5 overdue or due now: „Sprendžiame uždavinius“ (due 11-10, not started), „Ką vaikai pasakojo apie gyvūnus?“ and „Kaip schema pavaizduoti, kiek mažiau?“ (due 11-23), two more due 11-24; sequences, „įdomusis kvadratas“ and the photo texts due 11-30 | operator | this week | Eduka |
| L's Classroom (11-25, all classes read, 8 open = Classroom's own counters): English Unit 3 word test due 11-30 and body-parts test due 12-07; Lithuanian „Gyvūno aprašymas“ (a wild animal) due 12-09 — the trainer texts „Voverė“ and „Ežys“ are models; Lithuanian check test Nr. 2 due 12-11; maths check test Nr. 2 due 12-18; no deadline: reading „Bailusis Liūtas“; overdue: English Unit 2 test (11-23, closed), project „Kur aš gyvenu? Mano gyvenamoji vietovė“ (11-07, needs a presentation in any form) | operator | this week | Classroom |
| Daily mail and Classroom check runs as scheduled task `kids-school-mail-daily` (Mon–Sat 18:00, no end date since 2026-11-25); a weekly list of the online school's Lithuanian, maths and English tasks goes to the in-person school's teachers, who agreed to help | advisor | ongoing | scheduled task, scratchpad `nuotolines-mokyklos-savaite-*.md` |
| New school email (decision #13): school-sync PR #3 merged (1e9743c) and installed on the Mac 2026-11-26 after that evening's check passed (operator's go-ahead the same day). One email a day in the evening: sent by the 18:00 check's `--mail` step, or by the hourly job `lt.school-sync.mail` from 19:00 if the check did not send it; no 07:00 email any more. First live email checked 2026-11-26 (sent 19:50 by the hourly job, agrees with the database). The first one sent by the 18:00 check itself went out 2026-11-27 18:35 (no stopgap, no duplicate). Operator, 2026-11-28: the lesson block keeps every subject. The stopgap email and steps 2b / 2d were removed from the daily check 2026-11-28 (operator: "Yes, remove them"); the trimmed check's first run that evening worked (17 minutes, one email at 18:28). Left: review points 4–8 and the two red tests are open | advisor, session `classroom-in-digest` | 2026-11-28 | school-sync master 1e9743c, `kids-school-mail-daily` |
| Sweep 2026-11-25 (code review, PR #6): 14 findings, none against PR #5 worth a revert. To turn into FIX briefs, one PR each: a future-day or today's load throws away a half-done set (findings 2, 3); stars, streak and chest lost when the credit call fails once (4); reload resets the attempt counter or records an item twice (5, 6); timetable refresh gaps (8–10); the site deploy also publishes `docs/`, `supabase/`, `seed/` (improvement 8). Fill in the sweep's 'Advisor decisions' section | advisor | 2026-11-29 review | `docs/sweeps/2026-11-25-code-review.md` |
| Public history still holds the children's first names (4 commits, also reachable through GitHub's pull-request refs, so a force-push alone does not remove them). Operator approved removing them on 2026-11-25, after open PRs are merged and the `classroom-in-digest` session is finished. Route: the repo swap in `docs/briefs/RUN-fresh-history.md` (old repo renamed and made private, new public repo with one clean commit), each GitHub step confirmed by the operator | advisor + operator | after the school-email work lands | `docs/briefs/RUN-fresh-history.md` |
| Save fix live (PR #3, c1b5ff3): a failed save no longer shows 'atlikta' or loses work (kept on the device, retried); two-subject days offer 'Dar liko'. L's 9–14 Nov: Wed and Sat maths, all of Thu and Fri never reached the server; she can redo them from the timetable. Known leftovers: a lost-response retry can insert a duplicate results row (weekly_stats by_day counts raw rows); one chest marker per device | advisor | 2026-11-15 review | `app.js` |
| App: a finished day can be replayed from the timetable (L did Mon's set again on Tue instead of Tue's); show 'atlikta' and open the next unfinished day instead | advisor → FIX brief | 2026-11-15 review | `app.js`, `l/index.html` |
| Trainer has no offline mode: paper copies of the 12-02 and 12-03 sets were made on 2026-11-29 from the same set data (generator `gen_print.py` in the private content tools, files sent to the operator to print); make them again for any day without internet; keep sets running with no gap through the winter | advisor | each weekly review | private content tools |
| Trainer tested 2026-11-02 in a time zone far behind Vilnius (device dates, real `record_progress` and `open_chest` in a rolled-back transaction): sets and streak correct. Known and accepted: a chest opened late in the local day gives its double day two days later, and can overwrite a double day still pending | — | — | `open_chest` |
| L's paper reading sheets for December and January (decision #12): made and published 2026-11-29 on the operator's word. Nine Saturdays, 12-05 → 01-30: three new passages and one word list every second Saturday (12-05, 12-19, 01-02, 01-16, 01-30), a word list and a made-up-word list on the Saturdays between; 15 passages T10–T24 (105–112 words, 2.06–2.30 syllables a word, like the baseline), lists Ž4–Ž12 and N2–N5, the NŠA list again on 01-30. The operator prints both files by 2026-12-01 and sends photos of the marked sheets; the baseline photos of sittings 2 and 3 are still missing | operator | 2026-12-01, then each Saturday | `printables/skaitymo-matavimas-gruodis-sausis-tevams.html`, `…-vaikui.html` |
| Confirm with the online school that H sits the NMPP remotely on 2027-03-01 and 03-03 (expected), and the start time; the preparation plan stays as it is | operator | before 2026-12-02 | online school |
| Decide: `line_find` for H as a reading skill? Keep 'su tėčiu' writing aids? (decision #11) | operator | next review | `docs/decisions.md` |
| Calendar routine's done rule misses Eduka status `įvertinta` (new, seen on H) | advisor | next sweep | `docs/briefs/ROUTINE-calendar-eduka-done.md` |
| H's account: Google security alert 10-29, new sign-in from an Apple iPhone: confirm it was family | operator | now | H's school mail |
| Timetable: show a day with no set as grey 'Užduotys neparuoštos', not red 'Praleista'; morning digest warns when fewer than 2 days of sets are left | advisor → briefs | — | `h/`, `l/`, school-sync |
| Verify the first scheduled run of `calendar-eduka-done` (Mon 2026-10-26 07:30) did the right thing | advisor | Mon 2026-10-26 | Scheduled tasks pane, `docs/ops-log.md` |
| Desktop review instructions: add 'each task calendar event description carries `eduka:<external_id>` lines (decision #10)' | operator | before tonight's review | Claude Desktop project |
| Add first-attempt accuracy by type + L WPM to Numbers | advisor | next weekly review (2026-10-25) | this file |
| First school-sync day on the new schedule: check the logs for a retry or catch-up line (WARN … retrying once, or 'catch-up run') | advisor | Sat 2026-10-24 evening | `~/Library/Logs/school-sync/` |
| A flush insert that always fails (e.g. a deleted set) now retries on every load (review of PR #7, low) | advisor | next sweep | `games.js` `flushAbandoned` |
| school-sync: two tests fail on master (the digest dry-run test since 2063da0 and the focus test: real clock with October fixtures), confirmed 2026-11-26; the repo has no CI. The review of PR #3 asks to fix both | advisor | with PR #3 | school-sync `test/pipeline.test.mjs` |
| `weekly_reviews` has no schema in any repo (the `school_*` tables are in school-sync `supabase/school.sql`) | advisor | with ANON-ids-site | `supabase/` |
| `progress.streak` never decays after missed days (it's only recomputed on completion), and the interrupted-only path returns the stored streak (review of PR #5, low) | advisor | next sweep | `record_progress` |
| The external generator of the old timetables must not be run into this repo again: `/h/` and `/l/` are redirects since 2026-12-24 (decision #24); the lesson slots are edited in `timetable/h.json` and `timetable/l.json` | operator | standing | README "Pages" |

## Map
- `SPEC.md` — full design; §5 item JSON contract, §6 RLS, §7 UI rules,
  §8 routes, §11 feedback loop, §13 L
- `README.md` — setup, deploy, per-feature notes
- `app.js` (renderers, flow), `games.js` (pure game logic), `svg.js`
  (SVG sanitiser), `index.html`, `styles.css`, `<old L path>/index.html`
- `supabase/schema.sql` — tables, RLS, RPCs (`record_progress`,
  `open_chest`, `weekly_stats`, `week_status`)
- `h/`, `l/` — redirects to the day plan (`to-plan.js`); `timetable/` — the
  week's lesson slots as data, not published; `printables/`
- `scripts/stamp-version.py` — cache-busting stamp run at deploy;
  `tests/` — node tests run by CI; `supabase/migrations/` — applied migrations
- Writers outside this repo: (1) weekly review in Claude Desktop chat
  ("nmpp-trainer" project) writes `task_sets` and `weekly_reviews`;
  (2) **school-sync**, private repo `kbl707/school-sync` (source
  `~/Documents/python/school-sync`), installed by `scripts/install-local.sh`
  into `~/Library/Application Support/school-sync/app` and run by launchd
  `lt.school-sync` Mon–Sat 07:00, with catch-up slots at 12:00/17:00/20:00 that
  redo only what is missing (state in `…/school-sync/today.json`) (log `~/Library/Logs/school-sync/
  launchd.log`, secrets in Keychain). It syncs Eduka into `school_*`/
  `sync_runs` (schema in its `supabase/school.sql`, Classroom tables in
  `supabase/classroom.sql`) and sends one email a day in the evening
  (decision #13): the 18:00 check ends with `run-local.sh --mail`; a second
  job, `lt.school-sync.mail`, runs every hour at :50 and sends it from 19:00
  on the Mac's clock if the check has not.
- External: GitHub `kbl707/nmpp-trainer` (public) (Pages + secrets
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`); Supabase project `nmpp-trainer`,
  id `loccjeqdokzazmjgsyxj`
- `docs/ops-log.md` — what changed outside git, append-only
- `docs/decisions.md` — numbered decisions register
- `docs/inbox/` — results from side chats (L reading research 2026-11-01); `docs/sweeps/` — sweeps;
  `docs/briefs/` — executor briefs, one file per PR

## How we work
Which chat does what:
- **Claude Desktop project "nmpp-trainer"** (it reads `docs/`): the weekly
  review and daily content. It reads `results`, writes `task_sets` (learner
  `h` / `l`) and answers "how is it going?". It never changes the schema,
  RPCs or app code. A content idea that needs a new item type or an app
  change becomes a markdown request, which the operator pastes into the
  advisor chat. **Calendar events for school tasks** (titled with the child's first name in capitals,
  then ` · už 2 d.: …`): the description must contain one line per Eduka
  task, `eduka:<external_id>` (from `school_topics.external_id`), so the
  daily routine can mark it done (decision #10).
- **Advisor (Claude Code, this repo)**: app and DB changes, briefs,
  executors, reviews, deploys, sweeps, and this file. `/ledger sync` files a
  pasted Desktop result under `docs/inbox/`.
- **Executors** (Opus since 2026-12-04): one brief = one PR, started by the advisor.
- **Models** (operator, 2026-12-04): analytics and insights on Fable (weekly
  review, children's content, PR reviews, design, decisions); technical tasks
  on Opus (builder sessions, the evening check, the calendar routine, fixes).
Process: `~/.claude/skills/ledger/SKILL.md` (copy in `.claude/skills/ledger/`).
Summary in `CLAUDE.md`. Local preview: `python3 -m http.server 8123`
(launch config `static`).
