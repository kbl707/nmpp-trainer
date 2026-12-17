# DAY-4 — the week goals of the parents' overview follow lighter weeks

**For:** an Opus builder. **Repo:** nmpp-trainer. **Branch:** `day-4-light-weeks`.
One PR, stop at PR-open. Decision #17, second amendment.

The overview's week goals (`WEEK_GOALS` in `planas/plan-core.js`, H 450 and L 300
minutes a week) are too high in the Christmas holidays: in the week of
2026-12-21 there are three study days of half the amount, in the week of
2026-12-28 four.

Add beside it `LIGHT_WEEKS = {"2026-12-21": 0.3, "2026-12-28": 0.4}` (Monday of
the week → share of the normal goal). One function gives the goals of a learner
for the week of the shown day: each subject × share, rounded to 5 minutes; a week
not in the list: the normal goals unchanged. `weekCard` and `subjectRows` both
use it; the week is the overview's own (`week.from`), else the Monday of the
shown day. H then: 45, 45, 20, 25 (135) and 60, 60, 25, 35 (180).

Done when: tests (both weeks, both learners, a normal week, the sums), all tests
and CI green, SPEC line, one screenshot at 375 px for a day in the first holiday
week (mock). No attribution lines, no merge, no deploy.
