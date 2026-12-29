# Checks: what is looked at, when and how

Draft of 2026-12-29 for the operator to correct; not a decision yet. It lists every regular check of
H's and L's school sources, who runs it today, and the rules for judging what it finds.
Where the ledger has no rule, this file says so instead of making one up.

Sources per child: Classroom, Tamo (the school diary), Eduka, the trainer's sets, the day's plan
page, the daily mail to the parents, the school inbox. All times are on the Mac's own clock.

## 1. The calendar

### Each morning, Monday to Saturday
- **Home sync** — job `lt.school-sync`, 07:00; again at 12:00, 17:00, 20:00 for what the day still misses.
  Looks at: Eduka for both children (tasks, status, due date, score, points per task); then rebuilds
  the week's focus list and the day's plan. Data: `school_topics`, `school_item_results`, `school_focus`,
  `plan_lessons`; a row per child in `sync_runs`; the day's log on the Mac. Wrong when: a `sync_runs` row
  says not ok, or the day has none. Operator is told: a failure line at the end of the evening mail only.
- **Calendar marks** — scheduled task `calendar-eduka-done`, early morning. Looks at: calendar events tagged
  `eduka:<id>` against `school_topics.status`; marks finished ones `DONE ✓`. Operator is told: nothing.

### Each evening
- **Evening check** — scheduled task `kids-school-mail-daily`, Monday to Saturday 18:00, in the browser.
  Looks at: both school inboxes (new tasks, teachers' messages, marks, comments, security alerts);
  Classroom's "to do" and "missing" lists; this week's teacher posts; an Eduka read; Eduka tasks that
  are open **and have a due date**. Data: `school_classroom`, `school_classroom_posts`, `sync_runs`.
  Wrong when: an account is signed out, the browser cannot be reached, the reader ends in an error
  (all recorded as a failed read), or its count differs from Classroom's own counters.
  Operator is told: through the daily mail below; its own report goes to a chat nobody reads and to
  one ops-log line.
- **Daily mail** — sent by the evening check's last step; if that did not happen, by job
  `lt.school-sync.mail` (every hour at :50, from 19:00). No mail on Sunday.
  Says, per child: the day's plan done and left, what waits for a parent, Classroom work due within a
  week, what is new, old work as a count. Not in it: marks, the Eduka list, inbox messages.
  Wrong when: no mail arrives, or it says Classroom was not checked.
- **Evening plan** — job `lt.school-sync.plan`, 21:20, every day, Sunday too. Writes the plan again,
  nothing else. Data: `plan_lessons`, two `sync_runs` rows (source plan). Wrong when: the rows are
  missing (a sleeping Mac skips it; the morning run covers it). Operator is told: nothing.

### Each Saturday
- **Reading sheets** — scheduled task `saturday-reading-mail`, about 07:00, first send 2027-01-02.
  Mails the day's two sheets for L's parent-timed read. The marked sheets are meant to come back as
  photos. Who checks that they came: nobody. The ledger says none were received.

### Each Sunday
- **Weekly review** — scheduled task `sunday-weekly-review`, Sunday 09:00, first run 2027-01-03 (operator
  2026-12-29). Read-only; one short e-mail to the operator, one ops-log line. It writes no sets and
  archives no mail: those stay with a chat, on his word.
  Looks at: the week's `results` with `task_sets` (right on the first try by task type and topic, time,
  unfinished sets), `school_focus`, Classroom's open work, and from 2026-12-29 Eduka's new marks and
  not-started tasks (`school_topics`, `school_item_results`).
  Wrong when: the week has no `weekly_reviews` row (the newest row is for the week of 2026-11-23), or
  the sets for the coming week are not in `task_sets` by Sunday.
  Operator is told: a short list per child, by e-mail. Follows, by a chat: next week's sets; then the
  routine Classroom mail in both inboxes is archived.
- On Sunday there is no home sync, no evening check and no mail. Only the evening plan runs.

### On an event
- **A new mark in Classroom** — seen by the evening check in the inbox. It reaches only the chat report
  and sometimes the ops log. Not stored: `school_grades` has no row since 2026-10-18.
- **A new mark or a new task in Eduka** — the next home sync stores the status. Nobody is told.
- **A failed read or run** — stored in `sync_runs` with the error; the mail says "not checked" or shows
  a failure line; an ops-log line. Who follows up: not established.
- **A set is loaded** — before: checked by two outside models (#17, #21). After: a plan dry run, read
  for errors (advisor's note). Run by the chat that loads the set.
- **A practice test is done** — the result is on the parents' overview (#19); the next day's set is
  built from its mistakes (#22). Run by a chat, by hand.
- **Sweeps** — read-only reviews in `docs/sweeps/`; the last is of 2026-11-25. Rhythm: not established.
- **Tamo** — looked at by nothing. The home sync's design says a parent looks by hand.

## 2. Rules of judgment
Eduka
- A task with no due date is not late. It is to do. (operator 2026-12-29; the plan page already puts it in its later list)
- Marks and not-started tasks are part of the Sunday review; graded tasks steer H's daily sets by
  what was wrong. (operator 2026-12-29)
- Tasks not done in Eduka must appear in the children's calendars. (operator 2026-12-29)
- Finished = status `atlikta`, `įvertinta` or `peržiūrėta`, by Eduka's own list only; a child or a
  parent cannot mark it. (#14, eleventh amendment; home sync code)
- The calendar task counts only `atlikta` and `peržiūrėta` as done. (#10; differs from the line above)
- Only the rows of the newest Eduka read count. (BRIEF, "Eduka rows")
- Weak topic = a graded exercise under 85% in the last 21 days. It needs a stored score. (home sync code)
- On the focus list, "overdue" = has a due date, not finished, due in the past or within 7 days. (home sync code)

Classroom
- Open = not handed in or missing. Done = handed in: a good read marks everything that is not on
  Classroom's lists as handed in, so a partial list is never recorded as good. (evening task's rule)
- Late = the due date is before today, by the school's date. (#13, amendment of 2026-11-26)
- Old work = more than 7 days overdue, closed for hand-in, or without a deadline and not new. It is
  counted, not listed. (#13, amendment of 2026-12-15)
- New = first seen since the previous mail. Due soon = within 7 days. (#13)
- Not read is never shown as zero: the mail says it was not read. (#13)
- A count that differs from Classroom's own counters is still a good read; it goes to the logs. (#13, 2026-12-15)

Plan and trainer
- A hand-in step is done when Classroom's read finds it handed in; if not found it goes back to
  waiting. A trainer stop is done when its set is finished. (#14, #16)
- The day's amount: H 90 and L 60 minutes; half from 2026-12-21 to 2027-01-03. (#17)
- Mistakes come back after about a day, a week and a month. (#22)
- H's maths test of 2026-12-22 is not counted in any review. (#19)
- L's reading speed comes only from parent-timed reads on paper, never from the tablet. About
  2027-01-30: under +6 right syllables a minute, look for the cause first; +12 or more, go on. (#12)

Telling the operator
- The daily mail is the only notification. Chat reports, the BRIEF and the ops log are records. (#13)
- Before any database write, read the present state. (#5) A plain manual sync run sends the day's mail. (advisor's note)
- In anything public the children are H and L. (#8)

## 3. The shape of a report
```
H — to do
1. <task> · <due date, or "no date"> · <where it is handed in>
Eduka: <n> new marks (<n> low: <topics>), <n> not started
L — to do
1. …
Could not check: <one line, or "nothing">
```
- To-do items only. No done work, praise, tables or method notes unless he asks. (advisor's notes)
- A few sentences around it at most, in English; one question at the end if a decision is needed.
- Work with no due date is listed as to do, never under late.

## 4. The class practice site (a separate product)
From its own brief. A class joins on 2027-01-04 by one link the operator sends.
- **Counts page** (behind the operator's code): how many joined, how often they work, the change
  between tests, how many asked to try, what the set writer has spent. Not yet opened with the real
  code. How often to look: not decided there.
- **Set writer**: runs by itself on a schedule, without the Mac. A child who finished every set gets one new set a day.
- **Letters to parents**: the confirmation letter is live. The later letters (tests not started, first
  results, a daily reminder) are written as a brief, not built, and stay off until the operator says.
- **Due**: the second test forms must exist before a child's fifth practice set, about 2027-01-10 at the earliest.

## 5. Gaps: what these rules need and nothing does
1. Eduka marks: no check reads newly graded tasks and tells the operator.
2. Eduka tasks with no due date: the evening check asks only for open tasks with a due date.
3. H's 13 graded Eduka tasks have a status but no score and no per-task result (another chat is on it).
4. So H's weak-topic list is empty; no step turns Eduka mistakes into his sets; who reads `school_focus`: not established.
5. The Sunday review had no task and no record since the week of 2026-11-23; a task exists from 2026-12-29, its first run is 2027-01-03.
6. Marks, comments, teachers' messages and security alerts from the inboxes reach only a chat report.
7. Tamo is not looked at.
8. Repeated failed reads: no rule says when to raise them. L's Classroom read failed from 2026-12-20 to 12-29.
9. Sunday: no Classroom check, no Eduka read, no mail.
10. Nothing warns when the sets run out. Today none exist from 2027-01-04 on.
11. Nobody checks that L's marked Saturday sheets come back.
12. The calendar task does not count `įvertinta` as done.
13. Everything needs the Mac awake and the browser signed in; a skipped day shows only as a missing or thin mail.
14. Eduka tasks not done are to be in the children's calendars: what puts an undated task there, and on which day, is not established.

## 6. How a later session comes to know these rules (proposal)
- **A pointer in the entry files.** One line in `CLAUDE.md` and in the BRIEF's map: "before any review
  or status answer, read `docs/CHECKS.md`". Every chat that opens this repo then reads it.
- **In the scheduled tasks' own instructions.** Each task starts with no memory, so the evening task and a
  new Sunday task would carry "read `docs/CHECKS.md` first". Copying the rules into each task makes them drift.
- **A packaged skill** (as `/ledger` is): a `/checks` skill with the Sunday checklist. More upkeep. No
  skill seen in this session does this already; `skill-creator` could build one.

Recommended: the pointer now, with this file as the one source; the one-line reference in the evening
task and in a Sunday task once he approves the rules; a skill only if the Sunday review stays by hand.

## 7. Open questions for the operator
1. Answered 2026-12-29: the Sunday review is started by a scheduled task and its result comes by e-mail.
2. Is "under 85%" the line for an Eduka mark that must change H's sets?
3. Marks, teachers' messages and security alerts from the inboxes: into the daily mail, or Sunday only?
4. A read that keeps failing: after how many evenings do you want to be told on its own?
5. Tamo: should something check it, or do the parents keep looking by hand?
