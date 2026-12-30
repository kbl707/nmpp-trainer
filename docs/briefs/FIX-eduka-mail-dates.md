# FIX-eduka-mail-dates — a „nuo“ date in the mail's Eduka part is never ahead of the mail's own date

Repo: the sibling repo (`school-sync`), one branch
(`fix-eduka-mail-dates`), one PR, from master at 12fdd69 or later.
Found 2026-12-30 by the advisor in a mail preview
(`scripts/run-local.sh --dry-run-mail`), the day `EDUKA-3-told-in-the-mail`
went live.

## What is wrong

The mail's own date is the date on the Mac's own clock (`mailDay` in
`sync/digest.mjs`, from `clockAt(now, clockZone)`). The „nuo“ dates of the
block „Eduka“ (`sync/lib/eduka-mail.mjs`) are Vilnius dates:

- `noMark[].since` is the Vilnius date of `changed_at`;
- `open[].since` is `first_seen`, which the reader stamps as the Vilnius day
  of the read.

The evening read runs after Vilnius midnight, so a task it finds graded, or
finds for the first time, gets the next day's date. Seen in the preview: five
lines „nuo gruodžio 30 d.“ in the mail of December 29.

## What to build

1. `buildEdukaLines` takes two more inputs, both optional:
   - `dayOf`: a function, instant → `YYYY-MM-DD`, the date on the mail's own
     clock. Without it the Vilnius date is used, as today.
   - `today`: the mail's own date, `YYYY-MM-DD`. Without it nothing is capped.
2. `noMark[].since` = `dayOf(changed_at)`.
3. `open[].since` = `first_seen`, but never later than `today`: a `first_seen`
   after `today` is shown as `today`. (`first_seen` is a stored date, not an
   instant, so it can only be capped.)
4. `noMark[].since` is capped at `today` the same way, for safety.
5. `open[].due_on` is NOT changed: a due date is the school's date, the
   Vilnius date of `due_at`, as in the rest of the mail.
6. `sync/digest.mjs` passes `dayOf` = the date of `clockAt(instant,
   clockZone)` and `today` = `mailDay`, the same clock and day the mail's
   own date uses.
7. The order of the lines (oldest `since` first) uses the new values.

Nothing else changes: the marks, the `told` tokens, the seven-day window, the
texts, the limits, `keyOf`.

## Not in this brief

- The dates the reader stores (`first_seen`, `last_seen`, `changed_at`).
- Any other block of the mail.

## Proof for the PR

- `npm test`: all tests pass (427 of 427 on master today, plus the new
  ones); paste the totals.
- New tests by name, at least: a task graded in an evening read (after
  Vilnius midnight, before midnight on the mail's clock) shows the mail's own
  date, not the next day's; a `first_seen` one day after the mail's date is
  shown as the mail's date; an older `first_seen` is unchanged; a due date
  stays the Vilnius date; without `dayOf` and `today` the builder gives the
  same lines as before.
- From the database test: the block of a mail built at such an evening hour,
  with its „nuo“ dates.
