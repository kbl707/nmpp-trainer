# VOICE-4-switch-off — the parents can switch a lesson's recording off

Brief date: 2026-12-10 · decision #15 (third amendment) · Repo:
**nmpp-trainer**, branch `voice-4-switch-off` · Executor: Opus · Size: S ·
Stop at PR-open.

Start by reading `docs/BRIEF.md`, decision #15 with its amendments and
decision #8 in `docs/decisions.md`, `docs/briefs/VOICE-1-listen-button.md`,
`SPEC.md` §14, `supabase/migrations/2026-12-11-plan-7-media.sql`, and in
`planas/plan-core.js` and `planas/plan.js` everything with "media" in its
name. Then this file. This file is the whole task. If the repo contradicts
it, stop and report.

Work in a git worktree of your own, never in the main checkout.

## Why
From step 3 of decision #15 a recording reaches the child without a parent
having looked at it first. The parents' view already shows whether it was
heard, its text and why it was made. What is missing is the switch: a parent
who does not like a recording turns it off, and can turn it on again.

## Rules that do not bend
- Do not apply the migration, do not publish the page, do not touch the live
  database. The advisor tests the migration in a rolled-back transaction.
- No change of `plan_day`, the steps, the stars, the sign-in or the setup.
- No real names, lesson texts or recordings in the repo; mock data made up.
- Never edit `docs/BRIEF.md` or `docs/decisions.md`. Never commit
  `.claude/launch.json`.
- Commit messages plain, no attribution trailers; the PR text too.

## Part 1 — database
File `supabase/migrations/2026-12-11-plan-8-media-off.sql`, and the same in
`supabase/schema.sql`. Safe to run twice. No table change.

- `plan_media_day(p_token, p_learner, p_day)` — replaced: it now returns the
  switched-off recordings too, and every entry gains `"off": true|false`.
  Everything else as it is (expired addresses stay out, same order, same
  other keys, `{"error":"auth"}`).
- New `plan_media_set(p_token text, p_media uuid, p_off boolean)`: security
  definer, same search path and same grants as the two existing calls. Sets
  `off`; returns `{"ok":true,"off":…}`, `{"error":"none"}` for an unknown id
  or a null `p_off`, `{"error":"auth"}`. No parent code: as with giving a
  step back, it moves no stars and anyone on a signed-in device may do it.
  `heard_at` is not touched.

## Part 2 — the child's screen
A recording that is off is not offered: no „▶ Klausyk pamoką“ for it. When a
lesson has two recordings and the first is off, the other is offered. Nothing
else changes.

## Part 3 — the parents' view
On the recording's line, beside „Tekstas“:
- on: a quiet button „Išjungti“;
- off: the line reads „Pamoka su balsu: išjungta“ and the button „Įjungti“.

One press, no confirmation, no code. While the call runs the button is
disabled; on success the line changes at once and the short notice
„Įrašas išjungtas.“ / „Įrašas įjungtas.“ shows the way the page's other
notices do; on failure „Nepavyko. Bandyk dar kartą.“ and nothing changes.
„Tekstas“ and the reason work the same on or off.

## Part 4 — mock and SPEC
- The mock answers `plan_media_set` in memory, and one made-up recording
  starts switched off in a variant of your choice so both states can be seen.
- `SPEC.md` §14: the new call, the `off` key, the two parents' states.

## Tests
`node --test tests/*.test.js` stays green. New tests for the pure parts: the
child's view skips an off recording (and takes the second one), the parents'
view in both states, the mock's answer.

## Acceptance (put the output in the PR)
- The test run's count.
- With mock data in a local preview of the worktree: the parents' line on,
  after „Išjungti“, after „Įjungti“, and the child's task screen with the
  recording off (text of the page or screenshots).

## Out of scope
Making or deleting recordings; a parent code for the switch; any change for
`plan_media_heard`; the readers and the makers in school-sync.
