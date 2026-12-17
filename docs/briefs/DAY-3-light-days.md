# DAY-3 — lighter days between two dates (school holidays)

**For:** an Opus builder. **Repo:** school-sync. **Branch:** `day-3-light-days`.
One PR, stop at PR-open. Decision #17, second amendment.

## Why
The school's Christmas holidays are 2026-12-21 to 2027-01-03. The operator wants
half the study then: H 45 and L 30 minutes a study day instead of 90 and 60. The
builder knows one amount only, and on a short day two lessons of the leading
subjects alone would go far over it.

## What
`config/plan.json` `day.light` (default `[]`): a list of
`{from, to, minutes: {h, l}, over}`, both dates included. Put in:
`[{"from": "2026-12-21", "to": "2027-01-03", "minutes": {"h": 45, "l": 30}, "over": 10}]`.
`checkDay`: dates, `from` ≤ `to`, whole numbers ≥ 0, no two ranges overlapping;
a bad value fails like the others. `free_days` stay as they are and win.

In `sync/lib/plan-build.mjs`, for a study day inside a range:
- the amount and `over` are the range's, in steps 3, 5, 6 and 7 and in the
  outlook's `missing`;
- step 3: the `always` subjects not held go in order of the longest not done
  (`since`; never = first; a tie by the list), so maths and Lithuanian take
  turns. The first goes in as now, whatever the sum, unless another `always`
  subject is held already; every further one only if the sum with it stays at or
  under the amount + `over`;
- step 5: a third subject only if the sum with it stays at or under the amount +
  `over` (the second test, "the sum before it is under the amount − 10", does
  not hold on a light day);
- steps 1, 2, 4, 6, 7 otherwise as now.
A day outside every range behaves exactly as today (prove it: the existing
tests stay untouched and green).

Look for any other place that uses the daily amount (mail, log line, run
detail) and make it follow the day's own amount; report what you found.

## Done when
- Tests: amount per date at both edges; maths and Lithuanian taking turns over
  four light days; a second leading lesson that fits and one that does not; a
  held one; the third subject on a light day; a free day inside the range; a
  dated trainer set counted; `missing`; bad config values.
- All tests green except the known date-dependent `focus.run` one.
- `scripts/run-local.sh --dry-run-plan` (the ONLY allowed run; it writes
  nothing), the `perspektyva` lines (no titles) for 2026-12-18 → 2027-01-05 in
  the PR.
- SPEC updated. No attribution lines. No merge, no install.
