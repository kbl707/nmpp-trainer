# TRIAL-1 — a class gets in by one link and takes the first test

> **Withdrawn 2026-12-22, not built.** The trial moved to a repository and a
> database of its own (decision #23, amendment). Do not build from this file.

**For:** an Opus builder. **Repo:** nmpp-trainer. **Branch:** `trial-1-class-link`.
One PR, stop at PR-open. Decision #23. Pages, one migration, tests. Do not touch
the live project: the advisor applies the migration on the operator's yes.

## Why
The test practice (decision #19) has been used by two children of one family.
The operator can give it to one class of 4th-graders to try for free from
2027-01-04 until the national tests of 2027-03-01 and 03-03. They must get in
without registering and start at once. This brief is the thinnest path end to
end: link → child → first test → result → the parent's link → the operator's
counts. Practice written from the result (TRIAL-2), feedback and the fuller
statistics (TRIAL-3) and a screen recording tool come after.

## Rules that hold for every part
1. **Nobody can tell which child is which, the operator included.** The
   database holds no name, e-mail, address, device name or browser name for a
   trial child. Secrets are made in the browser (`crypto.getRandomValues`, 24
   bytes as 48 hex) and the database keeps only their sha256. The nickname is
   picked by the server at random. `plan_caller_hash` is not used and nothing
   it returns is stored for the trial.
2. **A parent sees one child only.** Every read is by a secret; there is no
   list a page can ask for without the operator's codes.
3. **Kept apart from the family.** Nothing here reads or writes `task_sets`,
   `results`, `progress` or any `plan_*` table, except the operator's page,
   which checks the device token and the parent code with the existing
   functions. The family's pages and functions do not change.
4. A secret never sits in an address the server sees: links carry it after
   `#`, and pages send it in the body of a POST (all functions volatile).

## Database (`supabase/migrations/2026-12-22-trial-1.sql`, mirrored in `schema.sql`, safe to run twice)
Tables, row level security on, no policies, no grants to `anon`:
- `trial_classes` (id, link_hash unique, label, max_members int default 40,
  open boolean default true, created_at).
- `trial_members` (id, class_id, nickname, parent_hash unique, created_at,
  last_seen_at; unique (class_id, nickname)).
- `trial_devices` (hash primary key, member_id, created_at, last_seen_at).
- `trial_sets` (id, class_id, kind `test` | `practice`, ord int, subject
  `matematika` | `lietuviu`, title, items jsonb, member_id null = for the whole
  class, created_at). Items have the shape of `task_sets.items` (SPEC §5, §7.5).
- `trial_results` (id, set_id, member_id, answers, correct_count,
  total_autochecked, duration_seconds, interrupted, submitted_at).

Functions, `security definer`, jsonb in and out. For the page (`anon`):
- `trial_join(p_class, p_device, p_parent)`: the three secrets in clear. A
  known device gets its member back. Otherwise: no such class → `{"error":"link"}`;
  class closed → `{"error":"closed"}`; class full → `{"error":"full"}`; else a
  new member with a free nickname, its device and its parent hash. One at a
  time per class, so the cap holds. Returns `{nickname}`.
  Nickname: one of these and a number 1–99, free within the class: Lapė,
  Vilkas, Kiškis, Ežys, Voverė, Pelėda, Gandras, Bebras, Lūšis, Stirna,
  Briedis, Ūdra, Barsukas, Kurmis, Genys, Zylė, Gulbė, Varna, Šernas, Elnias,
  Sakalas, Gervė, Kregždė, Lydeka, Vėžys, Bitė, Drugelis, Boružė, Žiogas,
  Sraigė.
- `trial_home(p_device)`: `{nickname, sets:[{id, kind, subject, title, ord,
  done}]}` of the member's class (class-wide sets and its own), in `ord`.
  Touches `last_seen_at`. Unknown device → `{"error":"auth"}` (so for all below).
- `trial_set(p_device, p_set)`: the set's row, only from the member's class and
  only class-wide or its own.
- `trial_save(p_device, p_set, p_answers, p_duration, p_interrupted)`: the
  checks of `trainer_result_put` (same errors `set`, `size`, `answers`,
  `limit`, same bounds), counts made by the server. Share the checking code
  with `trainer_result_put` if that is clean; do not change what the family's
  function accepts or returns.
- `trial_parent(p_parent)`: `{nickname, joined, days_active, tests:[{set_id,
  subject, title, items, answers, duration_seconds, submitted_at}],
  practice_done}`; a test counts as in `plan_tests` (first finished result).
  Unknown → `{"error":"auth"}`.
- `trial_restore(p_parent, p_device)`: adds the device to that member; at most
  5 devices, the one unseen longest goes. Returns `{nickname}`.

For the operator's page, behind `plan_device_ok(p_token)` and
`plan_code_check('parent', p_parent_code)` (wrong code → `{"error":"code"}`,
locked → `{"error":"locked"}`):
- `trial_stats(p_token, p_parent_code)`: per class `{id, label, open,
  max_members, members, test_started, test_finished:{lietuviu, matematika},
  active_by_day:[{day, members}] (Vilnius days), rows:[{nickname, joined,
  last_seen, tests_done, practice_done}]}`.
- `trial_class_open(p_token, p_parent_code, p_class, p_open)`.

Not for `anon` (the advisor runs them): `trial_class_new(p_label, p_link_hash,
p_max)` and `trial_set_put(p_class, p_kind, p_ord, p_subject, p_title, p_items)`.

Cases in `tests/trial.cases.sql`, in the manner of
`tests/trainer-device.cases.sql` (ends in `ALL PASSED: n cases` or `FAILED:`):
every error above; the 41st join; a closed class refuses a join and keeps its
members working; one member cannot read or write another's set or result; a
parent secret reads one member; restore moves on at the sixth device; no
column of the five tables holds a secret in clear; `anon` can run only the
page functions; the family's functions answer as before.

## Pages (same content policy as the trainer; add every new file to `FILES` in `scripts/build-site.py`)
- **`/k/` the child.** Opened as `/k/#<class secret>` the first time: makes
  the device and parent secrets, joins, keeps both in `localStorage`
  (`trial:device`, `trial:parent`), removes the fragment from the address.
  First screen after joining: „Tu esi **Lapė 7**“, one line „Tai tavo
  slapyvardis. Vardo niekur rašyti nereikia.“ and the button „PRADĖTI TESTĄ“
  (the first unfinished test). Later visits: the list of the class's sets with
  done or not, the next one as the main button. A small „Tėvams“ link opens a
  card with the parent's link, „Kopijuoti nuorodą“ and, where the browser has
  it, „Siųsti“ (`navigator.share`), and one line: „Išsaugokite šią nuorodą.
  Joje matysite rezultatus, o pakeitus įrenginį ji grąžins vaiko darbą.“
  Errors as plain screens: „Nuoroda neteisinga.“, „Bandymas uždarytas.“,
  „Klasė jau pilna.“ Without a class secret and without a stored device:
  „Atsidaryk nuorodą, kurią gavai iš klasės.“
- Tasks and tests run through the trainer's own code (`app.js`, `games.js`,
  `test-mode.js`, `svg.js`), not a copy: make what differs a setting, as
  `l/uzduotys/learner.js` does for L. In the trial there are no star totals,
  chest, streak, badges or week card; a set ends on the trainer's end screen
  without them, a test on today's test end screen. Text sizes: H's.
- **`/k/t/` the parent.** Opened as `/k/t/#<parent secret>`. Shows the
  nickname, the day joined, days active, and each finished test with the card
  the parents' overview uses for practice tests (share its code). One button
  „Tęsti šiame įrenginyje“: makes a device secret, restores, goes to `/k/`.
  An unknown secret: „Nuoroda neteisinga.“
- **`/k/s/` the operator.** Needs the plan page's device token (else the
  trainer's „Prijunk šį įrenginį“ screen) and asks for the parent code each
  visit, never stored. Shows per class the counts of `trial_stats`, a small
  table by nickname, and a switch „Nuoroda atidaryta“.

## Not in this brief
Practice sets from the test's result, the second test, feedback, any recording
or analytics script, e-mail, the invitation text, real content (the advisor
loads the class and its first test after the migration is live).

## Done when
- `node --test tests/*.test.js` and the Python tests pass; new tests cover the
  join flow, the settings that switch the trainer into the trial, and the
  three error screens.
- `tests/trial.cases.sql` passes on a local Postgres after the migration and
  on the full `schema.sql`.
- In the PR: screenshots at phone, tablet and computer width, with made-up
  tasks, of the nickname screen, a test task, the test's end, the parent's
  page with one finished test, the operator's page with three made-up
  members; and the list of what was not checked.
- Stop and report if the repo contradicts this brief.
