# REVIEW-1-plan-prs — code review and bug fixing of the three plan pull requests

Brief date: 2026-12-04 · decision #14 (third amendment of 2026-12-04) ·
Executor: Opus, effort high · Size: M · Ordered by the operator: "run a
separate Opus session for code review and bug fixing, and after that reports
to you when we decide when to merge."

This brief is an exception to "one brief = one branch = one PR": it opens no
branch and no pull request of its own. It works on three open pull requests,
on their own branches, and stops when each has a verdict.

| PR | Repo | Branch | Work in (existing worktree, do not make another) |
|---|---|---|---|
| 9 | nmpp-trainer (public) | `plan-3-page` | `nmpp-trainer/.claude/worktrees/plan-3-page-5ee91b` |
| 5 | school-sync (private) | `plan-4-builder` | `school-sync/.claude/worktrees/plan-4-builder-e9a73d` |
| 6 | school-sync (private) | `claude/plan-5-links-525564` | `school-sync/.claude/worktrees/plan-5-links-525564` |

Both repos sit side by side under the same parent folder as this one. The
sessions that built the three are finished; nobody else writes to these
branches while you work.

Start by reading, in `nmpp-trainer`: `docs/BRIEF.md`, decision #14 with all its
amendments in `docs/decisions.md`, the briefs `PLAN-3-page.md`,
`PLAN-4-builder.md`, `PLAN-5-links.md`. Then each PR's text and every comment
on it (`gh pr view N --comments`): each already had one review and one round of
fixes; the comments say what was found, what was fixed and what was left as
"can follow later". Then the code. This file is the whole task. If a repo
contradicts it, stop and report.

## What to do
1. **Review** the three as they stand now, each against its brief. Do not
   repeat the earlier reviews; look for what they missed. Look hardest at what
   no one has checked yet:
   - **the three together.** The page, the builder and the links were built
     apart. Check the contract end to end: what the builder sends (`lane`,
     `minutes`, `sort`, steps, a card with no steps, `links` items that now
     carry a key next to `url`, `label`, `kind`) against what `plan_put_day`
     takes and what `plan_day` returns and the page draws. Do it for real in
     **one rolled-back transaction** on project `loccjeqdokzazmjgsyxj`: the
     page's migration, the links SQL, a day as the builder's dry run produces
     it put through `plan_put_day`, `plan_day` read back, ticks, an approval, a
     second identical `plan_put_day`. Made-up texts only;
   - **the first day after the switch.** The live plan was written by the old
     builder. What do the first run of the new builder and the first
     `plan_day` after the migration do to the rows that exist now (read-only
     against the live rows; any write only inside the rolled-back
     transaction)? No mark may be lost, no step doubled, no day turn passed or
     un-passed wrongly;
   - **the page in a real browser**, from the worktree, with `&mock=1`,
     `mock=later`, `mock=free`, for `who=h` at 1280 × 800 and 360 wide and
     `who=l` at 768 × 1024: taps, double taps, a failed save, the parents'
     panel, the code field, sizes;
   - the items each earlier review left as "can follow later": decide for each
     whether it is a bug (below) and say so.
2. **Fix bugs** on the PR's own branch, in its worktree: one commit per fix,
   with a test that fails without it, then push. A bug here is something that
   gives a child or a parent a wrong result, loses or doubles a mark, breaks a
   rule of the briefs (privacy, codes and tokens, grants, the browser tool's
   output filter), or stops a run. Wording, style, refactoring and new features
   are not bugs: list them, change nothing.
3. **Do not redesign.** A fix that changes the contract between the three,
   changes what a child sees beyond the defect, or needs more than about 150
   changed lines: do not make it; describe it and stop on that item.

## Rules that do not bend
- No merge. No migration or SQL applied to the live project: SQL runs only
  inside rolled-back transactions, and no live `plan_*` or `school_*` row
  changes. Nothing installed on the Mac, nothing changed under
  `~/.claude/scheduled-tasks/`, no launchd change, no mail sent.
- Public repo (nmpp-trainer): learners are `h` and `l`; no names of people,
  schools, teachers or places, no time zones, in code, tests, fixtures, commit
  messages or PR comments. Keep the same care in school-sync. Tool output may
  show real names: none of it goes into a file, a commit or a comment.
- Secrets: never print, paste or commit a key, a code, a hash or the reader's
  mask words. The service key is read from the Keychain by the scripts at run
  time only.
- Chrome and Classroom: read-only, never sign in, never submit or change
  anything, **no use of the operator's Chrome between 17:30 and 19:30 on the
  Mac's clock**. An address leaves a page only through the browser tool's own
  page reading; never encode, split or disguise one to pass a script's output.
- Never edit `docs/BRIEF.md`, `docs/decisions.md`, `docs/ops-log.md`, this
  brief, `.claude/launch.json`, or anything outside the three worktrees. Use
  your scratchpad for throwaway files.
- Tests in school-sync run with `TZ=Europe/Vilnius node --test`; two older
  tests (`focus.run` and the digest dry run with October fixtures) are red and
  stay as they are.
- Commits: plain messages, no attribution trailers. PR comments: no
  attribution line.

## Done
For each of the three, one comment on its PR and the same in your final
report:
- verdict: **ready to merge** / **not ready**, with the head commit it is for;
- every finding: what, where, how it was verified (ran / read), and either the
  fixing commit or why it was left;
- test output after your fixes (totals; CI state for PR 9);
- the rolled-back transaction of point 1, once, in the PR 9 comment;
- what you did not check.
Then stop. The advisor and the operator decide when to merge.

## Not in this brief
Merging, applying, installing, the scheduled task, Tamo, payouts, the email,
new features. Do not start them.
