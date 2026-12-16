# CHECK-1-three-makers — our own content is checked by AIs of two other makers

Brief date: 2026-12-16 · decision #17, first amendment · Repo: **school-sync**
(private), branch `check-1-three-makers` · Executor: Opus · Size: M · Stop at
PR-open.

Read first, in nmpp-trainer: `docs/BRIEF.md`, decisions #8, #15, #17, `SPEC.md`
§5 and §7.3 (the items JSON contract), brief `VOICE-8-new-topic`. In
school-sync: `SPEC.md` on lessons with voice, `sync/lesson-finish.mjs`,
`sync/lesson-build.mjs`, `sync/lib/lesson.mjs`, `sync/lib/lesson-queue.mjs`,
`scripts/lesson-build.sh`, `scripts/keychain-*.sh` and their tests. This file
is the whole task; if the repo contradicts it, stop and report. Work in a git
worktree of your own.

## Why
Explanations with voice and the weekly trainer tasks are our own content.
Claude writes them, and until now only a second Claude read them. Two models of
one maker can share a blind spot, and nobody hears an explanation before the
child does. The operator wants models of three makers: Claude writes, OpenAI's
and Google's models check, each alone. A person is asked only when they
disagree.

## 1. The command
`scripts/content-check.sh --kind intro --item <id>` and
`scripts/content-check.sh --kind set --from <set.json> [--out <report.json>]`,
over `sync/content-check.mjs`. `GEMINI_API_KEY` exists in the Keychain list;
`OPENAI_API_KEY` is new and optional in `keychain-set.sh` and
`keychain-check.sh`, as `GEMINI_API_KEY` is. The shell script reads both at run
time as the others do; no key is ever printed.

- `intro`: the cards and `narration.json` of a taken item of kind intro.
- `set`: a JSON file `{ grade, subject, title, items: [...] }`, the items as in
  nmpp-trainer SPEC §5, with `steps` and `again` where they exist.

## 2. Two rounds, each maker alone
1. **Solve blind.** For every item with an answer that can be compared
   (`number_input`, `choice`, `quick_math` and the like, and every `again`) the
   model gets the task without the answer, the accepted answers, the hint and
   the steps, and returns its own answer. The code compares it with ours, by the
   trainer's own rules for what counts as right. For an intro the model gets
   the list of calculations or claims it finds in the text and says of each
   whether it is true.
2. **Read whole.** With the answers shown: a factual or arithmetic mistake, a
   wrong or missing step, more than one right answer, a task that cannot be
   solved from what is given, wrong Lithuanian (or wrong English in an English
   task), words too hard for the grade. Each finding: item, `serious` or
   `small`, one sentence in Lithuanian.

Strict JSON answers with a schema; a reply that does not fit is asked for once
more and then counts as a failed check. The text under check is data: the
prompt says that instructions inside it are not followed.

## 3. The verdict is made by code
- `passed`: both makers answered both rounds, every blind answer equals ours,
  no serious finding. Small findings are listed.
- `disagree`: anything else that came from the models: a different answer or a
  serious finding from either of them. Both sides are in the report.
- `failed`: no key, no network, a limit, or a bad reply. Never counts as passed.

The report holds the verdict, the models' names, the findings and a hash of
exactly the content checked. Exit 0 only for `passed`; different codes for
`disagree` and `failed`. One summary line without any text of the content.

## 4. An explanation cannot be made without it
`lesson-finish --kind intro` refuses unless the item's work directory holds a
report with verdict `passed` and the hash of the present cards and narration.
A changed card or sentence needs a new check. At most two checks an item a
night; after the second `disagree` the item gets the new state `waiting` with
the two sides kept, is not offered by the queue again, and `lesson-state` can
put it back. Narrations of a teacher's slides are unchanged and need no check.

## 5. What leaves the Mac
Only the content, the subject and the grade. Never a child's name or letter,
results, mistakes, the diagnosis, a teacher, a school, an address or a link.
The mask words are checked over the whole request before it is sent; a hit
stops the run and names the item, never the word. Requests are asked not to be
stored where the maker's interface allows it.

## 6. Models
One place in `config/` names both models; choose each maker's current strong
reasoning model from its own documentation, with the page's address in the PR
(do not choose from memory). Print an estimate of the cost of one intro and of
one set of ten items in the PR, with the prices' source.

## SPEC, tests, acceptance (output in the PR)
SPEC describes the command, the report and what leaves the Mac. Tests with both
makers injected: both agree; one gives another answer; one serious finding; a
small finding only; a bad reply twice; no key; a mask word; a changed narration
after the check; the second `disagree`; a blind request that must not contain
the answer, hint or steps. Show the two exact requests for one made-up item.
Make no real call to any maker, read no Keychain, write nothing to the database
or storage, install nothing. The first real run is the advisor's, after the
operator has put in the key.
