# FIX-empty-missing-page — an empty „Trūksta“ page is a good read with nothing missing

Repo: the sibling repo (`school-sync`), one branch
(`fix-empty-missing-page`), one PR. Found 2026-12-29 on the operator's
report: a task L handed in late („Pateikta pavėluotai“) still shows on the
plan as late and waiting.

## What is wrong

The evening check reads two Classroom lists per child: „Priskirta“
(`/a/not-turned-in/all`) and „Trūksta“ (`/a/missing/all`). A task that is
handed in, on time or late, leaves both lists, and
`school_classroom_record` then sets every row that is not in the read to
`atlikta`. The words „Pateikta pavėluotai“ are never read on these pages and
are not mapped to anything: the mapping is right.

The fault is one step earlier. `classroom/reader.js`, `readPage`, line 367:

```js
if (!n) return { error: 'the list has not loaded (no groups on the page)' };
```

When a child has nothing missing, Classroom's „Trūksta“ page shows no group
at all, only one line of text. The reader takes that for a page that has not
loaded, answers `ERROR (missing): …`, and the evening check records a failed
read. A failed read changes no row. So from the evening L handed in her last
missing task, every read of hers has failed for this reason, and the row
stays `trūksta` as the last good read left it (2026-12-20 UTC). The plan and
the mail read that row.

In the database today: L has one such row (status `trūksta`, last seen
2026-12-20); her six `neatlikta` rows equal Classroom's own „Priskirta“ list
of 2026-12-29, so nothing else of hers is wrong. H has no wrong row: his
„Trūksta“ page is not empty and his reads are good. The same fault recorded a
failed read for L on 2026-12-18, 12-23, 12-27 and 12-29 (UTC dates).

## The real empty page (seen 2026-12-29, L's account)

- path `/u/N/a/missing/all`;
- the page's own tab link `a[href*="/a/missing/all"]` with the text
  `Trūksta` carries `aria-label="Trūksta (pasirinkta)"`;
- one visible line of text in the list's place:
  `Atrodo, kad nieko netrūksta. Puiku!`;
- no `button[aria-expanded]` whose label matches `GROUP`, and no
  `a[href*="/details"]`.

The „Priskirta“ page is different: it shows its groups also when they hold
nothing (`Šią savaitę 0`), which the reader already reads as an empty list
(test „nothing open on both pages is a READY with total=0“). Its tab label
is `Priskirta (pasirinkta)`.

## What to build

The tracer bullet is the whole fix: one rule in `readPage`, with its tests.

1. `classroom/reader.js`, `readPage`: when the page has no group, and
   `kind === 'missing'`, the page is an empty list — `{ items: [],
   problems: [], counters: 0 }` — only if all of these hold:
   - a visible `a[href*="/a/missing/all"]` whose `aria-label` ends with
     `(pasirinkta)`;
   - a visible line of the page says nothing is missing: match
     `/nieko netrūksta/i` on the page's text;
   - no visible `a[href*="/details"]`;
   - and the page still has no group after a short second look (the same
     `sleep` the reader uses elsewhere; about 2 s in all is enough, the
     evening check has already waited 10 s).
   In every other case the answer stays an error, as today. Make the two
   errors tell the cases apart: the list has not loaded (no group and no
   empty-page line), as now; and, for a „Trūksta“ page with no group whose
   tab is selected but without the known line, a text that says Classroom's
   empty page was not recognised, so a change of Google's wording is seen in
   the evening report.
2. The „Priskirta“ page is not changed: no group there is still an error.
3. Everything after `readPage` is untouched. An empty „Trūksta“ page then
   gives `OK missing: 0 item(s) …` or `READY /u/N/: total=T (not handed in X,
   missing 0) …` through the code that is there, and the self-check gets
   counters of 0 from it.
4. `test/classroom-reader.test.mjs`: the stand-in page learns the new things
   the rule looks at (the tab link with its label, the page's text). Tests:
   - an empty „Trūksta“ page as described above, after a good „Priskirta“
     read of n items: `READY` with `total=n`, `missing 0`; `cr:7:missing`
     holds no item and counters 0;
   - no group and no empty-page line on „Trūksta“: `ERROR (missing): the
     list has not loaded`;
   - no group, the tab selected, another line of text: the new error;
   - no group on „Priskirta“, even with the line: still the old error;
   - the empty-page line together with a group and items: the groups are
     read as today.
   The existing tests stay as they are and stay green.
5. `classroom/README.md`: two or three sentences where the two list pages
   are described — an empty „Trūksta“ page, how it is recognised, and that an
   unknown wording fails the read on purpose.

## Not in this brief

- No database change and no change of `school_classroom_record`.
- No change to the plan builder, the mail, the page in the public repo.
- The installed copies are not touched: not the app's copy on the Mac, not
  the reader copy the scheduled task pastes into Chrome, not the task's
  text. After the merge the advisor installs and makes the new reader copy
  on the operator's yes; the reader's version (`cr:ver`) changes with this
  code, and the task's step names it.
- L's one wrong row is not corrected by hand here. The first good read
  after the install sets it to `atlikta`.
- A read whose self-check says MISMATCH is still recorded as good (the
  evening check's rule). Not changed here; that is why the rule above asks
  for Classroom's own line and does not accept a bare page without groups.

## Proof for the PR

- `npm test`: all tests pass (397 of 397 on master today, plus the new
  ones); paste the totals.
- The output of the new tests by name.
- `node classroom/make-local.mjs <a temp file outside the repo>` with no
  mask words: paste its one line (characters and version), to show the copy
  still builds. Delete the temp file.

## Rules

Children are H and L only; no names of people, schools, teachers or places
in code, tests, commit or PR text; the tests use made-up titles as the file
already does. Do not open Chrome, do not run `scripts/run-local.sh` or
`sync/run.mjs`, do not read or write the database, do not read the Keychain,
do not touch anything under the Mac's application-support or scheduled-task
folders. No attribution lines in commits or in the PR. Stop at PR-open. Stop
and report if the repo contradicts this brief.
